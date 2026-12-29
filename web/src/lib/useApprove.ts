import type { SupabaseClient } from '@supabase/supabase-js'
import { workOut, type Change, type Worked } from '../../../core/src/aiSuggestions.js'
import type { Ledger } from '../../../core/src/types.js'
import { approveSuggestion, declineSuggestion, loadSuggestions, type AiSuggestion, type SuggestionState } from '../../../data/aiSuggestions.js'
import { loadMark } from '../../../data/checkins.js'
import { LoadError, loadLedger } from '../../../data/loadLedger.js'
import { WriteError } from '../../../data/writes.js'
import { useApp } from './app.js'
import type { Look } from './suggestionGroups.js'
import { onScreen } from './suggestionWords.js'
import { useSave, type Save } from './useSave.js'

/**
 * `changed`: the figures are no longer the ones on screen, so nothing was sent. `decided`: someone or something else got
 * there first. `failed`: refused, and `save.error` says why. `unknown`: no answer came, and what became of it couldn't be read.
 */
export type Outcome = 'saved' | 'changed' | 'decided' | 'failed' | 'unknown'
/** `done` are those that went through before it stopped, or all of them. */
export interface Ended {
  outcome: Outcome
  done: number
}

export interface Approving {
  /** `shown` is what the screen said it would do. */
  approve(s: AiSuggestion, changes: Change[], shown: Worked): Promise<Outcome>
  /** One at a time, in this order, up to the first that doesn't go through. */
  approveAll(all: Look[]): Promise<Ended>
  declineAll(all: AiSuggestion[]): Promise<Ended>
  save: Save
}

class Stopped extends Error {
  constructor(
    readonly outcome: Exclude<Outcome, 'saved'>,
    readonly reason: WriteError,
  ) {
    super(outcome)
  }
}

/** What became of one, or null when that can't be read. */
async function stateOf(db: SupabaseClient, id: string): Promise<SuggestionState | null> {
  try {
    return (await loadSuggestions(db, [id]))[0]?.state ?? null
  } catch (error) {
    console.warn('could not read a suggestion again', error instanceof LoadError ? error.code : 'unexpected')
    return null
  }
}

/** Sends one decision. Unless it went through, the suggestion itself says what happened: an earlier press may have arrived late. */
async function decide(db: SupabaseClient, id: string, wanted: SuggestionState[], send: () => Promise<void>): Promise<void> {
  try {
    await send()
  } catch (error) {
    const reason = error instanceof WriteError ? error : new WriteError('failed')
    const isChanged = reason.code === 'figures_changed' || reason.code === 'changed_since'
    if (!isChanged && reason.code !== 'failed' && reason.code !== 'already_decided') throw new Stopped('failed', reason)
    const state = await stateOf(db, id)
    if (isChanged && (state === null || state === 'waiting')) throw new Stopped('changed', reason)
    if (state === null) throw new Stopped('unknown', new WriteError('unconfirmed', reason.dbCode))
    if (state === 'waiting') throw new Stopped('failed', new WriteError('cancelled', reason.dbCode))
    if (!wanted.includes(state)) throw new Stopped('decided', new WriteError('already_decided'))
  }
}

/** Approves and declines suggestions. Each is worked out again from figures loaded just before it is sent. */
export function useApprove(): Approving {
  const { db, data, today } = useApp()
  const save = useSave()
  const hasOpenPromise = data.promises.some((p) => p.result === 'open')

  async function approveOne({ s, changes, worked: shown, on }: Look): Promise<void> {
    let mark: string
    let l: Ledger
    try {
      // The mark first, so that a change during or after the load is refused.
      mark = await loadMark(db)
      l = await loadLedger(db)
    } catch (error) {
      console.warn('could not check a suggestion', error instanceof LoadError || error instanceof WriteError ? error.code : 'unexpected')
      // Nothing has been sent yet, so it is certain that nothing was saved.
      throw new Stopped('failed', new WriteError('cancelled'))
    }
    // One that can be approved waits for no other, so there are no waiting jobs to name.
    const now = workOut(changes, l, { today, suggestionId: s.id, hasOpenPromise, waitingJobs: new Map() })
    const isSame = now.problems.length === 0 && onScreen(changes, now, l, today) === onScreen(changes, shown, on, today)
    await decide(db, s.id, ['approved'], async () => {
      if (!isSame) throw new WriteError('figures_changed')
      await approveSuggestion(db, { id: s.id, fingerprint: s.fingerprint!, mark, writes: now.writes })
    })
  }

  async function runAll<T>(all: T[], one: (item: T) => Promise<void>): Promise<Ended> {
    let done = 0
    let outcome: Outcome = 'failed'
    const steps = all.map((item) => ({
      set: async () => {
        try {
          await one(item)
          done++
        } catch (error) {
          if (!(error instanceof Stopped)) throw error
          outcome = error.outcome
          throw error.reason
        }
      },
    }))
    return (await save.run(...steps)) ? { outcome: 'saved', done } : { outcome, done }
  }

  const approveAll = (all: Look[]) => runAll(all, approveOne)
  return {
    approve: async (s, changes, shown) => (await approveAll([{ s, changes, worked: shown, on: data.ledger }])).outcome,
    approveAll,
    // One that its AI took back meanwhile is gone too, and nothing in it happened.
    declineAll: (all) => runAll(all, (s) => decide(db, s.id, ['declined', 'withdrawn'], () => declineSuggestion(db, s.id))),
    save,
  }
}

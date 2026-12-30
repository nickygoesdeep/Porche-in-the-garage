import type { SupabaseClient } from '@supabase/supabase-js'
import { useRef } from 'react'
import { workOut, type Change, type Worked } from '../../../core/src/aiSuggestions.js'
import type { Ledger } from '../../../core/src/types.js'
import { approveSuggestion, declineSuggestion, loadSuggestions, type AiSuggestion, type SuggestionState } from '../../../data/aiSuggestions.js'
import { loadMark } from '../../../data/checkins.js'
import { LoadError, loadLedger } from '../../../data/loadLedger.js'
import { WriteError } from '../../../data/writes.js'
import { useApp } from './app.js'
import { newJobsOf, type Look } from './suggestionGroups.js'
import { isAllShown, onScreen, suggestionWords } from './suggestionWords.js'
import { useSave } from './useSave.js'

/**
 * `changed`: the figures are no longer the ones on screen, so nothing was sent. `already`: it was approved,
 * perhaps by an earlier press, so what was saved may not be what this screen says. `decided`: declined or taken back before this.
 * `failed`: refused or never sent, and `reason` says why. `unanswered`: no answer came, and it is still waiting. It could
 * still arrive. `unknown`: no answer came, and what became of it couldn't be read.
 */
export type Outcome = 'saved' | 'changed' | 'already' | 'decided' | 'failed' | 'unanswered' | 'unknown'
/** `done` are those that went through before it stopped, or all of them. */
export interface Ended {
  outcome: Outcome
  done: number
  /** Why it stopped. */
  reason?: WriteError
}

export interface Approving {
  /** `shown` is what the screen said it would do. */
  approve(s: AiSuggestion, changes: Change[], shown: Worked): Promise<Ended>
  /** One at a time, in this order, up to the first that doesn't go through. */
  approveAll(all: Look[]): Promise<Ended>
  declineAll(all: AiSuggestion[]): Promise<Ended>
  /** What became of one that got no answer, or null when that can't be read. */
  lookAgain(id: string): Promise<SuggestionState | null>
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

/**
 * Sends one decision. Unless it went through, the suggestion itself says what happened. Only a request that got no answer
 * can have been what approved it, and not even that when an earlier one, perhaps with other amounts, got none either.
 */
async function decide(db: SupabaseClient, id: string, wanted: SuggestionState[], unanswered: Set<string>, send: () => Promise<void>): Promise<void> {
  try {
    await send()
  } catch (error) {
    const reason = error instanceof WriteError ? error : new WriteError('failed')
    const isChanged = reason.code === 'figures_changed' || reason.code === 'changed_since'
    if (!isChanged && reason.code !== 'failed' && reason.code !== 'already_decided') throw new Stopped('failed', reason)
    // With a code the database did answer, and refused it.
    const hasNoAnswer = reason.code === 'failed' && reason.dbCode === null
    const isFirst = reason.code === 'failed' && !unanswered.has(id)
    if (hasNoAnswer) unanswered.add(id)
    const state = await stateOf(db, id)
    if (state === 'approved' && !(isFirst && wanted.includes(state))) throw new Stopped('already', new WriteError('already_decided'))
    if (isChanged && (state === null || state === 'waiting')) throw new Stopped('changed', reason)
    if (state === null) throw new Stopped('unknown', new WriteError('unconfirmed', reason.dbCode))
    if (state === 'waiting') {
      if (unanswered.has(id)) throw new Stopped('unanswered', new WriteError('unconfirmed'))
      throw new Stopped('failed', new WriteError('cancelled', reason.dbCode))
    }
    if (!wanted.includes(state)) throw new Stopped('decided', new WriteError('already_decided'))
  }
}

/** Approves and declines suggestions. Each is worked out again from figures loaded just before it is sent. */
export function useApprove(): Approving {
  const { db, data, today } = useApp()
  const save = useSave()
  const unanswered = useRef(new Set<string>())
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
      // Nothing was sent this time. An earlier press that got no answer could still arrive.
      if (unanswered.current.has(s.id)) throw new Stopped('unanswered', new WriteError('unconfirmed'))
      throw new Stopped('failed', new WriteError('cancelled'))
    }
    // One that can be approved waits for no other, so there are no waiting jobs to name.
    const now = workOut(changes, l, { today, suggestionId: s.id, hasOpenPromise, waitingJobs: new Map() })
    const own = newJobsOf(s.id, changes)
    if (!isAllShown(changes, suggestionWords(changes, shown, on, today, own))) throw new Stopped('failed', new WriteError('invalid'))
    const isSame = now.problems.length === 0 && onScreen(changes, now, l, today, own) === onScreen(changes, shown, on, today, own)
    await decide(db, s.id, ['approved'], unanswered.current, async () => {
      if (!isSame) throw new WriteError('figures_changed')
      await approveSuggestion(db, { id: s.id, fingerprint: s.fingerprint!, mark, writes: now.writes })
    })
  }

  async function runAll<T>(all: T[], one: (item: T) => Promise<void>): Promise<Ended> {
    let done = 0
    let stopped: Omit<Ended, 'done'> = { outcome: 'failed' }
    const steps = all.map((item) => ({
      set: async () => {
        try {
          await one(item)
          done++
        } catch (error) {
          if (!(error instanceof Stopped)) throw error
          stopped = { outcome: error.outcome, reason: error.reason }
          throw error.reason
        }
      },
    }))
    return (await save.run(...steps)) ? { outcome: 'saved', done } : { ...stopped, done }
  }

  const approveAll = (all: Look[]) => runAll(all, approveOne)
  return {
    approve: (s, changes, shown) => approveAll([{ s, changes, worked: shown, on: data.ledger }]),
    approveAll,
    lookAgain: (id) => stateOf(db, id),
    // One that its AI took back meanwhile is gone too, and nothing in it happened.
    declineAll: (all) => runAll(all, (s) => decide(db, s.id, ['declined', 'withdrawn'], unanswered.current, () => declineSuggestion(db, s.id))),
  }
}

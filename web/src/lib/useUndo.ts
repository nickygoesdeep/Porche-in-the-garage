import type { SupabaseClient } from '@supabase/supabase-js'
import { useState } from 'react'
import type { Cents, Ledger } from '../../../core/src/types.js'
import { isUndone, loadAgentCall, type AgentCall } from '../../../data/agentLog.js'
import { LoadError } from '../../../data/loadLedger.js'
import { loadConflicts, undoCall, type Choice, type Conflict } from '../../../data/undo.js'
import { WriteError } from '../../../data/writes.js'
import { useApp } from './app.js'
import { useSave } from './useSave.js'

interface Asks {
  call: AgentCall
  /** They answered already, and then something changed again. */
  isAgain: boolean
}
/** What to do about each thing they have changed since. */
export interface Question extends Asks {
  conflicts: Conflict[]
}
/** Whether to undo it, with those choices, though it leaves the jobs with this much more than there is. */
export interface ShortQuestion extends Asks {
  short: Cents
  choices: Choice[]
}

/** One press of an undo button, and how far it got. */
export interface Undoing {
  /** The call or the group whose button it was. */
  at: string
  of: number
  done: number
  /** Those not undone, in order. The first is the one it stopped at. */
  left: string[]
  /** The figures when it was pressed. */
  before: Ledger
  isRunning: boolean
  asks: Question | ShortQuestion | null
  /** Why it stopped, when that isn't a question. */
  wrong: WriteError | null
  /** No answer came about the one it stopped at, and the database says it isn't undone. It could still arrive. */
  hasNoAnswer: boolean
  /** They kept something of those undone. */
  hasKept: boolean
}

type Stopped = { asks: Question | ShortQuestion } | { wrong: WriteError; hasNoAnswer?: boolean }
type Ended = Stopped | { hasKept: boolean }

/** How often to look again when something changes in between, without having to ask. */
const MOST_TRIES = 3

const record = (what: string, error: unknown) =>
  console.warn(what, error instanceof LoadError || error instanceof WriteError ? error.code : 'unexpected')

async function logged(db: SupabaseClient, id: string): Promise<AgentCall> {
  const call = await loadAgentCall(db, id)
  if (!call) throw new LoadError('no_data')
  return call
}

/**
 * Undoes one call, or gives what the person has to decide first, or why it couldn't be done. `hasKept` comes only once
 * the database says that it is undone, here or on another device. After a lost answer it is asked, and nothing is taken for granted.
 */
async function undoOne(db: SupabaseClient, id: string, chosen: Choice[] | null, agreed: Cents | null): Promise<Ended> {
  let choices = chosen
  const undone = () => ({ hasKept: choices?.some((c) => c.keep) ?? false })
  for (let tries = 0; tries < MOST_TRIES; tries++) {
    if (!choices) {
      try {
        const conflicts = await loadConflicts(db, id)
        if (conflicts.length > 0) return { asks: { call: await logged(db, id), conflicts, isAgain: chosen !== null } }
      } catch (error) {
        record('could not look at what changed since', error)
        // Nothing was sent this time.
        const isRefused = error instanceof WriteError && error.code !== 'failed'
        return { wrong: isRefused ? error : new WriteError('cancelled') }
      }
    }
    if (choices?.some((c) => c.keep)) {
      // Their choices count for nothing if another device undid it while they were choosing.
      try {
        if (await isUndone(db, id)) return { hasKept: false }
      } catch (error) {
        record('could not check whether that is undone already', error)
        return { wrong: new WriteError('cancelled') }
      }
    }
    let short: Cents | null
    try {
      short = await undoCall(db, id, choices ?? [], agreed ?? 0)
    } catch (error) {
      record('not undone', error)
      const reason = error instanceof WriteError ? error : new WriteError('failed')
      if (reason.code === 'changed_since') {
        choices = null
        continue
      }
      if (reason.code !== 'failed') return { wrong: reason }
      try {
        return (await isUndone(db, id)) ? undone() : { wrong: new WriteError('unconfirmed', reason.dbCode), hasNoAnswer: true }
      } catch (unread) {
        record('could not check whether that was undone', unread)
        return { wrong: new WriteError('unconfirmed', reason.dbCode) }
      }
    }
    if (short === null) return undone()
    try {
      return { asks: { call: await logged(db, id), short, choices: choices ?? [], isAgain: agreed !== null } }
    } catch (error) {
      record('could not look at what that would undo', error)
      return { wrong: new WriteError('cancelled') }
    }
  }
  return { wrong: new WriteError('changed_since') }
}

export interface Undo {
  now: Undoing | null
  /** `ids` are calls, in the order to undo them. The answer is how it ended, or null when it couldn't start. */
  start(at: string, ids: string[]): Promise<Undoing | null>
  /**
   * Goes on with what they chose about the one it stopped at, and then with the rest. `agreed` is the amount they said yes
   * to leaving the jobs short by.
   */
  answer(choices: Choice[], agreed?: Cents): Promise<Undoing | null>
  cancel(): void
}

/** Undoes one at a time, up to the first that needs an answer or fails. `recheck` reads what is on the page again. */
export function useUndo(recheck: (at: string) => Promise<void>): Undo {
  const { db, data, unansweredUndos } = useApp()
  const save = useSave()
  const [now, setNow] = useState<Undoing | null>(null)

  /** One that was never sent isn't undone by this press, but an earlier one that got no answer could still arrive. */
  function sinceLost(id: string, ended: Ended): Ended {
    if (!('wrong' in ended)) return ended
    const { code, dbCode } = ended.wrong
    // With a code the database did answer, and refused it.
    if (code === 'unconfirmed' && dbCode === null) unansweredUndos.add(id)
    return code === 'cancelled' && unansweredUndos.has(id) ? { wrong: new WriteError('unconfirmed'), hasNoAnswer: true } : ended
  }

  async function run(from: Undoing, choices: Choice[] | null, agreed: Cents | null): Promise<Undoing | null> {
    let at: Undoing = { ...from, isRunning: true, asks: null, wrong: null, hasNoAnswer: false }
    let stopped: Stopped | null = null
    let hasStarted = false
    const all = async () => {
      hasStarted = true
      setNow(at)
      for (const [i, id] of from.left.entries()) {
        const ended = sinceLost(id, await (i === 0 ? undoOne(db, id, choices, agreed) : undoOne(db, id, null, null)))
        if (!('hasKept' in ended)) {
          stopped = ended
          const reason = 'wrong' in ended ? ended.wrong : new WriteError('short' in ended.asks ? 'leaves_short' : 'changed_since')
          // Said across the app if they have left the page by then.
          throw at.done > 0 ? reason.afterOthers() : reason
        }
        at = { ...at, done: at.done + 1, left: from.left.slice(i + 1), hasKept: at.hasKept || ended.hasKept }
        setNow(at)
      }
    }
    await save.run({ set: all })
    if (!hasStarted) return null
    await recheck(from.at)
    at = { ...at, isRunning: false, ...(stopped as Stopped | null) }
    setNow(at)
    return at
  }

  return {
    now,
    start: (at, ids) =>
      run({ at, of: ids.length, done: 0, left: ids, before: data.ledger, isRunning: true, asks: null, wrong: null, hasNoAnswer: false, hasKept: false }, null, null),
    answer: async (choices, agreed) => (now?.asks ? run(now, choices, agreed ?? null) : null),
    cancel: () => setNow((was) => was && { ...was, asks: null }),
  }
}

/** Why it stopped. Once some of it is undone, the usual words would say that nothing was. */
export function stopWords({ wrong, done, hasNoAnswer }: Undoing): string | null {
  if (!wrong) return null
  const isRest = done > 0
  if (hasNoAnswer) return `We got no answer${isRest ? ' about the next one' : ''}, and it isn't undone so far. Look again before trying again.`
  switch (wrong.code) {
    case 'cancelled': return isRest ? "The next one didn't go through. Try again." : "That didn't go through, so it isn't undone. Try again."
    case 'unconfirmed': return `We couldn't confirm that ${isRest ? 'the next one' : 'it'} was undone. What you see now is up to date, so check it before trying again.`
    case 'cannot_undo': return isRest ? "The next one can't be undone automatically." : wrong.message
    default: return isRest ? "The next one couldn't be undone. Try again." : wrong.message
  }
}

/**
 * How it stands by what the log shows now, for a group: one that got no answer can have arrived since. `approved` are
 * those not undone.
 */
export function asShown(at: Undoing, approved: string[], calls: AgentCall[]): Undoing {
  const left = at.left.filter((id) => approved.includes(id))
  if (at.isRunning || left.length === at.left.length) return at
  const hasKept = at.hasKept || calls.some((c) => c.kept !== 'none' && at.left.includes(c.id) && !left.includes(c.id))
  return { ...at, left, done: at.of - left.length, hasKept, wrong: left[0] === at.left[0] ? at.wrong : null }
}

/** How much of a group is undone. Null while it runs, and before any of it is. */
export function farWords({ isRunning, done, of, hasKept }: Undoing): string | null {
  if (isRunning || done === 0) return null
  return `${done === of ? `All ${of}` : `${done} of ${of}`} undone${hasKept ? ', except what you kept' : ''}.`
}

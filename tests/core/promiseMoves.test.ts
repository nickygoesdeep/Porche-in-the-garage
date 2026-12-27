import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { addDays } from '../../core/src/dates.js'
import { changedSince, howItWent, promiseProgress, settlement, type Promise_ } from '../../core/src/promises.js'
import type { Cents, Ledger, Txn } from '../../core/src/types.js'
import { account, assign, job, jobTxn, ledger, transfer, usd, withAssignments, withTxns } from './build.js'

/**
 * A promise made on Sunday the 4th, looked at on Sunday the 11th. Choosing a timezone where it is still Saturday, once
 * something is entered on Sunday, leaves that dated after today. It was done all the same.
 */
const MADE = '2026-01-04'
const SATURDAY = '2026-01-10'
const SUNDAY = '2026-01-11'
const MONDAY = '2026-01-12'
const FINISHED = `${SUNDAY}T18:00:00Z`

const promise = (over: Partial<Promise_>): Promise_ => ({
  id: 'p', kind: 'save', targetId: 'trip', amount: usd(50), text: '', madeOn: MADE, madeAt: `${MADE}T12:00:00Z`, payTold: null, result: 'open', actual: null, decidedBy: null, ...over,
})
const start = ledger({
  accounts: [account('checking', 'checking', usd(1000)), account('loan', 'loan', usd(-900)), account('visa', 'card', usd(-500), usd(500))],
  jobs: [job('trip', { kind: 'goal' }), job('dining')],
})
const at = (date: string, createdAt = `${SUNDAY}T15:00:00Z`) => ({ date, createdAt })
const put = (l: Ledger, dollars: number, when = at(SUNDAY)) => withAssignments(l, { ...assign(null, 'trip', usd(dollars)), ...when })
const pay = (l: Ledger, to: string, dollars: number, when = at(SUNDAY)) =>
  withTxns(l, ...transfer('checking', to, usd(dollars), { toDebtPortion: to === 'visa' ? usd(dollars) : 0 }).map((t) => ({ ...t, ...when })))
const spend = (l: Ledger, dollars: number, when = at(SUNDAY)) => withTxns(l, jobTxn('checking', 'dining', usd(-dollars), when))

/** Settles it on a day, and says what is recorded and whether the app would then say that something has changed. */
function finish(p: Promise_, l: Ledger, on: string, later = l, next: Promise_ | null = null) {
  const { result, actual } = settlement(p, l, on, null)!
  return { result, actual, changed: changedSince({ ...p, result, actual, decidedBy: 'app' }, later, { on, at: FINISHED }, next) }
}
const nextOne = (over: Partial<Promise_>) => promise({ id: 'next', madeOn: SATURDAY, madeAt: FINISHED, ...over })

describe('a promise looked at after today went back a day', () => {
  it('counts money already put into a job on what is now tomorrow', () => {
    const l = put(start, 50)
    for (const on of [SATURDAY, SUNDAY, MONDAY]) expect(finish(promise({}), l, on), on).toEqual({ result: 'kept', actual: usd(50), changed: null })
    expect(promiseProgress(promise({}), l, SATURDAY)).toEqual({ actual: usd(50), result: 'kept' })
  })

  it('counts a payment already made on what is now tomorrow, on a loan or a card', () => {
    for (const targetId of ['loan', 'visa']) {
      const l = pay(start, targetId, 50)
      const p = promise({ kind: 'pay_debt', targetId, payTold: usd(50) })
      for (const on of [SATURDAY, SUNDAY, MONDAY]) expect(finish(p, l, on), `${targetId} ${on}`).toEqual({ result: 'kept', actual: usd(50), changed: null })
    }
  })

  it('counts spending already entered for what is now tomorrow, up to the last day of a limit', () => {
    const p = promise({ kind: 'limit', targetId: 'dining', amount: usd(80) })
    const friday = addDays(SATURDAY, -1)
    const last = spend(start, 95, at(SATURDAY, `${SATURDAY}T15:00:00Z`))
    for (const on of [friday, SUNDAY, MONDAY]) expect(finish(p, last, on), on).toEqual({ result: 'missed', actual: usd(95), changed: null })
    // Sunday was never one of its days.
    for (const on of [SATURDAY, SUNDAY, MONDAY]) expect(finish(p, spend(start, 95), on), on).toEqual({ result: 'kept', actual: 0, changed: null })
  })

  it('never counts a payment after the last day of a debt promise', () => {
    const p = promise({ kind: 'pay_debt', targetId: 'loan', payTold: usd(50) })
    for (const on of [SUNDAY, MONDAY]) expect(finish(p, pay(start, 'loan', 50, at(addDays(SUNDAY, 1), `${SUNDAY}T15:00:00Z`)), on).actual).toBe(0)
  })

  it('leaves what comes after the check-in to the next promise, and says nothing has changed', () => {
    const later = at(SUNDAY, `${SUNDAY}T20:00:00Z`)
    expect(finish(promise({}), put(start, 50), SATURDAY, put(put(start, 50), 30, later), nextOne({})).changed).toBeNull()
    const debt = { kind: 'pay_debt', targetId: 'loan', payTold: usd(50) } as const
    expect(finish(promise(debt), pay(start, 'loan', 50), SATURDAY, pay(pay(start, 'loan', 50), 'loan', 30, later), nextOne(debt)).changed).toBeNull()
  })

  it('counts nothing twice: what the last promise had is not in the next', () => {
    const debt = { kind: 'pay_debt', targetId: 'loan' } as const
    const limit = { kind: 'limit', targetId: 'dining' } as const
    for (const [over, l] of [[{}, put(start, 50)], [debt, pay(start, 'loan', 50)], [limit, spend(start, 50)]] as const) {
      expect(promiseProgress(nextOne(over), l, '2026-01-18').actual, JSON.stringify(over)).toBe(0)
    }
    expect(promiseProgress(nextOne(debt), pay(start, 'loan', 30, at(SUNDAY, `${SUNDAY}T20:00:00Z`)), '2026-01-18').actual).toBe(usd(30))
  })

  it('still counts for the next promise a row from before it whose date was put right to a later one', () => {
    const l = spend(start, 40, at('2026-01-14', `${SATURDAY}T12:00:00Z`))
    expect(promiseProgress(nextOne({ kind: 'limit', targetId: 'dining' }), l, '2026-01-18').actual).toBe(usd(40))
  })
})

/**
 * What was counted before any of this: by date alone up to the last day, and by when it was entered only on the promise's
 * own day. `next` takes a debt's payments from when it was made.
 */
function countedByDate(p: Promise_, l: Ledger, on: string, next: Promise_ | null): Cents {
  const min = (...days: string[]) => days.toSorted()[0]!
  const isSince = (q: Promise_, t: Txn) => t.date > q.madeOn || (t.date === q.madeOn && Date.parse(t.createdAt) >= Date.parse(q.madeAt))
  const sum = (amounts: Cents[]) => amounts.reduce((a, b) => a + b, 0)
  if (p.kind === 'save') {
    const moves = l.assignments.filter((a) => a.date <= on && Date.parse(a.createdAt) > Date.parse(p.madeAt))
    return sum(moves.map((a) => (a.toJobId === p.targetId ? a.amount : a.fromJobId === p.targetId ? -a.amount : 0)))
  }
  if (p.kind === 'limit') {
    const last = min(addDays(p.madeOn, 6), addDays(on, -1))
    return Math.max(0, 0 - sum(l.txns.filter((t) => t.date <= last && isSince(p, t)).flatMap((t) => t.splits).filter((s) => s.jobId === p.targetId).map((s) => s.amount)))
  }
  const last = min(addDays(p.madeOn, 7), on)
  return sum(l.txns.filter((t) => t.accountId === p.targetId && t.date <= last && isSince(p, t) && !(next && isSince(next, t))).map((t) => t.amount))
}

it('is judged as before for anyone whose timezone never changed', () => {
  // The hour of each thing from the start of the promise's day, and how long after its day it was entered.
  const event = fc.record({ what: fc.constantFrom('put', 'take', 'pay', 'spend'), day: fc.integer({ min: -3, max: 14 }), hour: fc.integer({ min: 0, max: 23 }), late: fc.integer({ min: 0, max: 4 }), dollars: fc.integer({ min: 1, max: 60 }) })
  const time = (day: number, hour: number) => `${addDays(MADE, day)}T${String(hour).padStart(2, '0')}:30:00Z`
  const build = (events: { what: string; day: number; hour: number; late: number; dollars: number }[]) =>
    events.reduce((l, { what, day, hour, late, dollars }) => {
      const when = at(addDays(MADE, day), time(day + late, hour))
      if (what === 'pay') return pay(l, 'loan', dollars, when)
      if (what === 'spend') return spend(l, dollars, when)
      return withAssignments(l, { ...(what === 'put' ? assign(null, 'trip', usd(dollars)) : assign('trip', null, usd(dollars))), ...when })
    }, start)
  fc.assert(
    fc.property(fc.array(event, { maxLength: 12 }), fc.integer({ min: 4, max: 10 }), fc.integer({ min: 0, max: 23 }), fc.boolean(), (events, day, hour, hasNext) => {
      const [on, moment] = [addDays(MADE, day), `${addDays(MADE, day)}T${String(hour).padStart(2, '0')}:45:00Z`]
      const before = build(events.filter((e) => Date.parse(time(e.day + e.late, e.hour)) < Date.parse(moment)))
      const after = build(events)
      for (const p of [promise({}), promise({ kind: 'limit', targetId: 'dining' }), promise({ kind: 'pay_debt', targetId: 'loan' })]) {
        const settled = settlement(p, before, on, null)!
        expect(settled.actual).toBe(countedByDate(p, before, on, null))
        const next = hasNext ? { ...p, id: 'next', madeOn: on, madeAt: moment } : null
        expect(howItWent(p, after, on, next, moment)!.actual).toBe(countedByDate(p, after, on, next))
        // Looked at a week on, when nothing after that has been entered yet.
        const weekOn = build(events.filter((e) => e.day + e.late <= day + 7))
        if (next) expect(promiseProgress(next, weekOn, addDays(on, 7)).actual).toBe(countedByDate(next, weekOn, addDays(on, 7), null))
      }
    }),
    { numRuns: 2000 },
  )
})

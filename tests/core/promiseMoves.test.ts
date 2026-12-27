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
  const { result, actual } = settlement(p, l, on, null, null)!
  return { result, actual, changed: changedSince({ ...p, result, actual, decidedBy: 'app' }, later, { on, at: FINISHED }, { before: null, next }) }
}
const nextOne = (over: Partial<Promise_>, madeOn = SATURDAY) => promise({ id: 'next', madeOn, madeAt: FINISHED, ...over })
/** What the next promise has a week on, after one for the same thing that was settled on `on`. */
const progressOfNext = (over: Partial<Promise_>, l: Ledger, on = SATURDAY) =>
  promiseProgress(nextOne(over, on), l, addDays(on, 7), false, { promise: promise({ ...over, result: 'kept' }), review: { on, at: FINISHED } }).actual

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
    expect(progressOfNext({}, put(start, 50))).toBe(0)
    expect(progressOfNext(debt, pay(start, 'loan', 50))).toBe(0)
    expect(progressOfNext(debt, pay(start, 'loan', 30, at(SUNDAY, `${SUNDAY}T20:00:00Z`)))).toBe(usd(30))
    // Sunday was never one of the last limit's days, so it is one of the next's.
    expect(progressOfNext({ kind: 'limit', targetId: 'dining' }, spend(start, 50))).toBe(usd(50))
  })
})

describe('what is entered before a check-in and dated after it', () => {
  const debt = { kind: 'pay_debt', targetId: 'loan', payTold: usd(50) } as const
  const limit = { kind: 'limit', targetId: 'dining', amount: usd(80) } as const

  it.each([1, 2, 3])('counts in the next promise when it is dated %i days after the check-in day', (days) => {
    const when = at(addDays(SUNDAY, days))
    for (const [over, l, dollars] of [[debt, pay(start, 'loan', 50, when), 50], [limit, spend(start, 90, when), 90]] as const) {
      expect(finish(promise(over), l, SUNDAY, l, nextOne(over, SUNDAY)), over.kind).toMatchObject({ actual: 0, changed: null })
      expect(progressOfNext(over, l, SUNDAY), over.kind).toBe(usd(dollars))
      // With no promise before it, or one about something else.
      expect(promiseProgress(nextOne(over, SUNDAY), l, '2026-01-18').actual, over.kind).toBe(usd(dollars))
      const other = { promise: promise({ result: 'kept' }), review: { on: SUNDAY, at: FINISHED } }
      expect(promiseProgress(nextOne(over, SUNDAY), l, '2026-01-18', false, other).actual, over.kind).toBe(usd(dollars))
    }
  })

  it('stays with the last promise when the check-in was early and the day is still one of its own', () => {
    const early = '2026-01-08'
    const friday = at(addDays(early, 1), `${early}T15:00:00Z`)
    for (const [over, l, dollars] of [[debt, pay(start, 'loan', 50, friday), 50], [limit, spend(start, 90, friday), 90]] as const) {
      expect(finish(promise(over), l, early, l, nextOne(over, early)), over.kind).toMatchObject({ actual: usd(dollars), changed: null })
      expect(progressOfNext(over, l, early), over.kind).toBe(0)
    }
    // Too far ahead for any timezone to have made it today.
    const sunday = at(SUNDAY, `${early}T15:00:00Z`)
    expect(finish(promise(debt), pay(start, 'loan', 50, sunday), early).actual).toBe(0)
    expect(progressOfNext(debt, pay(start, 'loan', 50, sunday), early)).toBe(usd(50))
  })

  it('goes to the next promise when its date is put right to one after the last promise', () => {
    const before = pay(start, 'loan', 50, at(SUNDAY))
    const after = pay(start, 'loan', 50, at(MONDAY))
    expect(finish(promise(debt), before, SUNDAY, after, nextOne(debt, SUNDAY))).toMatchObject({ actual: usd(50), changed: 0 })
    expect(progressOfNext(debt, after, SUNDAY)).toBe(usd(50))
  })

  it('is left out of a settled promise too, when the one before it had it', () => {
    const early = '2026-01-08'
    const l = pay(start, 'loan', 50, at(addDays(early, 1), `${early}T15:00:00Z`))
    const second = nextOne(debt, early)
    const before = { promise: promise({ ...debt, result: 'kept' }), review: { on: early, at: `${early}T18:00:00Z` } }
    const made = { ...second, madeAt: before.review.at }
    const settled = settlement(made, l, '2026-01-15', null, before)!
    expect(settled).toMatchObject({ result: 'missed', actual: 0 })
    expect(changedSince({ ...made, ...settled }, l, { on: '2026-01-15', at: '2026-01-15T18:00:00Z' }, { before, next: null })).toBeNull()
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

it('is judged as before, but for what an early check-in already had for a day or two ahead', () => {
  // `late` is how many days after its day each thing was entered: below zero, it is dated ahead.
  const event = fc.record({ what: fc.constantFrom('put', 'take', 'pay', 'spend'), day: fc.integer({ min: -3, max: 14 }), hour: fc.integer({ min: 0, max: 23 }), late: fc.integer({ min: -3, max: 4 }), dollars: fc.integer({ min: 1, max: 60 }) })
  type Event = { what: string; day: number; hour: number; late: number; dollars: number }
  const time = (day: number, hour: number) => `${addDays(MADE, day)}T${String(hour).padStart(2, '0')}:30:00Z`
  const build = (events: Event[]) =>
    events.reduce((l, { what, day, hour, late, dollars }) => {
      const when = at(addDays(MADE, day), time(day + late, hour))
      if (what === 'pay') return pay(l, 'loan', dollars, when)
      if (what === 'spend') return spend(l, dollars, when)
      return withAssignments(l, { ...(what === 'put' ? assign(null, 'trip', usd(dollars)) : assign('trip', null, usd(dollars))), ...when })
    }, start)
  fc.assert(
    fc.property(fc.array(event, { maxLength: 12 }), fc.integer({ min: 4, max: 10 }), fc.integer({ min: 0, max: 23 }), fc.boolean(), (all, day, hour, hasNext) => {
      // Money is only ever given to a job on the day it is done, whatever that day then becomes.
      const events = all.filter((e) => e.late >= 0 || e.what === 'pay' || e.what === 'spend')
      const [on, moment] = [addDays(MADE, day), `${addDays(MADE, day)}T${String(hour).padStart(2, '0')}:45:00Z`]
      const wasIn = (e: Event) => Date.parse(time(e.day + e.late, e.hour)) < Date.parse(moment)
      const [before, after] = [build(events.filter(wasIn)), build(events)]
      for (const p of [promise({}), promise({ kind: 'limit', targetId: 'dining' }), promise({ kind: 'pay_debt', targetId: 'loan' })]) {
        const next = hasNext ? { ...p, id: 'next', madeOn: on, madeAt: moment } : null
        const what = p.kind === 'limit' ? 'spend' : 'pay'
        const isSinceMade = (e: Event) => e.day > 0 || Date.parse(time(e.day + e.late, e.hour)) >= Date.parse(p.madeAt)
        const accepted = events.filter((e) => e.what === what && p.kind !== 'save' && wasIn(e) && isSinceMade(e) && e.day > day && e.day <= Math.min(day + 2, p.kind === 'limit' ? 6 : 7))
        const extra = usd(accepted.reduce((sum, e) => sum + e.dollars, 0))
        const settled = settlement(p, before, on, null, null)!
        expect(settled.actual).toBe(countedByDate(p, before, on, null) + extra)
        expect(howItWent(p, after, on, { next }, moment)!.actual).toBe(countedByDate(p, after, on, next) + extra)
        // Looked at a week on, when nothing after that has been entered yet.
        const weekOn = build(events.filter((e) => e.day <= day + 7 && e.day + e.late <= day + 7))
        const settledBefore = { promise: { ...p, ...settled }, review: { on, at: moment } }
        if (next) expect(promiseProgress(next, weekOn, addDays(on, 7), false, settledBefore).actual).toBe(countedByDate(next, weekOn, addDays(on, 7), null) - extra)
      }
    }),
    { numRuns: 2000 },
  )
})

it('counts each thing in exactly one of two promises for the same thing, wherever its day is in either', () => {
  const HOUR = 3_600_000
  const days = fc.integer({ min: -3, max: 3 })
  fc.assert(
    fc.property(
      fc.constantFrom('save', 'pay_debt', 'limit'),
      // Early, on its day, or late, then how many hours later the next one is made, and whether today moved back in between.
      fc.integer({ min: 4, max: 10 }), fc.constantFrom(0, 0, 3), fc.boolean(),
      days, days, fc.integer({ min: 0, max: 23 }),
      (kind, day, later, isMovedBack, dated, entered, hour) => {
        const on = addDays(MADE, day)
        const finishedAt = `${on}T18:00:00Z`
        const p = promise({ kind, targetId: { save: 'trip', pay_debt: 'loan', limit: 'dining' }[kind] })
        const madeOn = later > 0 && isMovedBack ? addDays(on, -1) : on
        const next = { ...p, id: 'next', madeOn, madeAt: new Date(Date.parse(finishedAt) + later * HOUR).toISOString() }
        const row = at(addDays(on, dated), `${addDays(on, entered)}T${String(hour).padStart(2, '0')}:30:00Z`)
        const l = kind === 'save' ? put(start, 10, row) : kind === 'limit' ? spend(start, 10, row) : pay(start, 'loan', 10, row)
        const review = { on, at: finishedAt }
        const settled = { ...p, result: 'kept' as const, actual: -1, decidedBy: 'app' as const }
        const had = [changedSince(settled, l, review, { before: null, next })!, promiseProgress(next, l, addDays(madeOn, 14), false, { promise: settled, review }).actual]
        const [created, made, finished] = [row.createdAt, next.madeAt, finishedAt].map((t) => Date.parse(t)) as [number, number, number]
        // In none only for these, and all but the first were left out before any of this too.
        const last = kind === 'limit' ? 6 : 7
        const inEither =
          kind === 'save'
            ? // Money set aside goes by when it was moved. What was moved between the check-in and the next promise is
              // neither week's, and nor is what was moved before it but dated further ahead than any timezone is.
              created > made || (created <= finished && dated <= 2)
            : // A payment or purchase goes by its day: outside both promises' days, or on the next one's first day but
              // entered before that was made, unless the last one's days take that day in.
              row.date > madeOn
                ? row.date <= addDays(madeOn, last) || row.date <= addDays(MADE, last)
                : row.date <= addDays(MADE, last) && (kind === 'pay_debt' ? row.date <= on : row.date < on) || (row.date === madeOn && created >= made)
        expect(had.toSorted((a, b) => a - b), JSON.stringify({ p, next, row, review })).toEqual([0, inEither ? usd(10) : 0])
      },
    ),
    { numRuns: 5000 },
  )
})

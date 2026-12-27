import { describe, expect, it } from 'vitest'
import { canStartEarly, coveredBy, currentDue, isUnderway, reviewDateOf, type Checkin } from '../../core/src/checkin.js'
import { addDays } from '../../core/src/dates.js'
import { accountBalance, balanceDate } from '../../core/src/ledger.js'
import { howItWent, isReadyForReview, promiseProgress, type Promise_ } from '../../core/src/promises.js'
import { nextDue, shortfall } from '../../core/src/shortfall.js'
import { jobStanding } from '../../core/src/standing.js'
import { account, assign, job, jobTxn, ledger, snapshot, usd, withAssignments, withTxns } from './build.js'

/**
 * Choosing another timezone can move today a day back or forward at once. Nothing stored changes, so what was
 * done "tomorrow" is there already, and each rule has to give a sensible answer from either side.
 */
const SUNDAY = 0
// 2026-02-01 is a Sunday.
const DAY = '2026-02-01'
const BACK = addDays(DAY, -1)
const ON = addDays(DAY, 1)

const checkin = (dueDate: string, over: Partial<Checkin> = {}): Checkin => ({
  id: dueDate, dueDate, startedAt: `${dueDate}T12:00:00Z`, finishedAt: `${dueDate}T12:05:00Z`, finishedOn: dueDate, unassignedAtFinish: 0, step: null, said: null, ...over,
})
const promise: Promise_ = {
  id: 'p', kind: 'limit', targetId: 'dining', amount: usd(80), text: 'Dining under $80', madeOn: DAY, madeAt: `${DAY}T12:05:00Z`, payTold: null, result: 'open', actual: null, decidedBy: null,
}
const l = ledger({ accounts: [account('checking', 'checking', usd(1000))], jobs: [job('dining', { target: usd(400) }), job('rent', { kind: 'bill', target: usd(600), dueDate: DAY, repeat: 'monthly' })] })

describe('a check-in finished on what is now tomorrow', () => {
  it('stays done, and the next one is still a week after it', () => {
    const done = [checkin(DAY)]
    for (const today of [BACK, DAY, ON]) expect(currentDue(SUNDAY, done, today)).toEqual({ dueDate: addDays(DAY, 7), isOpen: false })
    expect(canStartEarly(currentDue(SUNDAY, done, BACK), BACK)).toBe(false)
  })

  it('covers the new day too when their day is changed to it', () => {
    expect(coveredBy(BACK, [checkin(DAY)])).not.toBeNull()
  })

  it('keeps the place in one left part way, and lets it be carried on', () => {
    const all = [checkin(addDays(DAY, -7)), checkin(DAY, { finishedAt: null, finishedOn: null, step: 'cover' })]
    const due = currentDue(SUNDAY, all, BACK)
    expect(due).toEqual({ dueDate: DAY, isOpen: false })
    expect(isUnderway(due.dueDate, all)).toBe(true)
    expect(canStartEarly(due, BACK)).toBe(true)
  })
})

describe('an open promise', () => {
  it('made on what is now tomorrow is too young, and is looked at when it always was', () => {
    expect(isReadyForReview(promise, BACK)).toBe(false)
    for (const today of [BACK, DAY, ON]) expect(reviewDateOf(promise, SUNDAY, [checkin(DAY)], today)).toBe(addDays(DAY, 7))
    expect(promiseProgress(promise, l, BACK)).toEqual({ actual: 0, result: 'open' })
  })

  it('counts the same rows whichever day it is now', () => {
    const spent = withTxns(l, jobTxn('checking', 'dining', usd(-79), { date: addDays(DAY, 6) }), jobTxn('checking', 'dining', usd(-50), { date: addDays(DAY, 7) }))
    for (const review of [addDays(DAY, 7), addDays(DAY, 8)]) expect(howItWent(promise, spent, review)).toMatchObject({ actual: usd(79), result: 'kept' })
  })
})

describe('a bill', () => {
  it('that is due is late a day sooner or later, and its due date is the same', () => {
    expect([BACK, DAY, ON].map((today) => nextDue(l.jobs[1]!, l, today))).toEqual([DAY, DAY, DAY])
    expect(jobStanding(l.jobs[1]!, l, DAY).state).not.toBe('overdue')
    expect(jobStanding(l.jobs[1]!, l, BACK).state).not.toBe('overdue')
    expect(jobStanding(l.jobs[1]!, l, ON).state).toBe('overdue')
  })

  it('paid on what is now tomorrow stays paid', () => {
    const paid = withTxns(l, jobTxn('checking', 'rent', usd(-600), { date: DAY }))
    for (const today of [BACK, DAY, ON]) expect(nextDue(paid.jobs[1]!, paid, today)).toBe('2026-03-01')
  })
})

describe('money given to a job on the first of the month', () => {
  it('is not asked for again when today goes back into the month before', () => {
    const given = withAssignments(l, { ...assign(null, 'dining', usd(400)), date: DAY })
    expect(shortfall(given.jobs[0]!, given, DAY)).toBe(0)
    expect(shortfall(given.jobs[0]!, given, BACK)).toBe(0)
  })
})

describe('the date a balance is entered on', () => {
  const start = (kind: 'checking' | 'loan', startDate: string) => ledger({ accounts: [{ ...account('a', kind, usd(-900)), startDate }] })

  it('is today, or the start of an account added on what is now tomorrow', () => {
    expect(balanceDate(start('checking', '2026-01-01'), 'a', BACK)).toBe(BACK)
    expect(balanceDate(start('checking', DAY), 'a', BACK)).toBe(DAY)
    expect(balanceDate(start('loan', DAY), 'a', BACK)).toBe(DAY)
  })

  it('is never before the last one entered, which would go on counting instead', () => {
    const entered = { ...start('loan', '2026-01-01'), snapshots: [snapshot('a', usd(-800), DAY)] }
    const again = (date: string) => ({ ...entered, snapshots: [...entered.snapshots, snapshot('a', usd(-700), date, `${DAY}T13:00:00Z`)] })
    expect(accountBalance(again(BACK), 'a')).toBe(usd(-800))
    expect(accountBalance(again(balanceDate(entered, 'a', BACK)), 'a')).toBe(usd(-700))
  })
})

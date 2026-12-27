import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { canStartEarly, type Checkin, coveredBy, currentDue, neighboursOf, placeIn, reviewDateOf, reviewedIn, steps } from '../../core/src/checkin.js'
import { addDays } from '../../core/src/dates.js'
import type { Promise_ } from '../../core/src/promises.js'
import { account, assign, job, jobTxn, ledger, transfer, txn, usd, withAssignments, withTxns } from './build.js'

const SUNDAY = 0
const MONDAY = 1
const WEDNESDAY = 3
const THURSDAY = 4
const FRIDAY = 5
const SATURDAY = 6

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const

const finished = (dueDate: string, finishedOn = dueDate): Checkin => ({
  id: dueDate,
  dueDate,
  startedAt: `${dueDate}T12:00:00.000Z`,
  finishedAt: `${finishedOn}T12:05:00.000Z`,
  finishedOn,
  unassignedAtFinish: 0,
  step: null,
  said: null,
})

// 2026-01-04 is a Sunday.
describe('currentDue', () => {
  it('opens on the day and stays open until done', () => {
    const last = [finished('2026-01-04')]
    expect(currentDue(SUNDAY, last, '2026-01-10')).toEqual({ dueDate: '2026-01-11', isOpen: false })
    expect(currentDue(SUNDAY, last, '2026-01-11')).toEqual({ dueDate: '2026-01-11', isOpen: true })
    expect(currentDue(SUNDAY, last, '2026-01-17')).toEqual({ dueDate: '2026-01-11', isOpen: true })
  })

  it('leaves one open check-in after two missed Sundays, not two', () => {
    expect(currentDue(SUNDAY, [finished('2026-01-04')], '2026-01-20')).toEqual({ dueDate: '2026-01-18', isOpen: true })
    const done = [finished('2026-01-04'), finished('2026-01-18')]
    expect(currentDue(SUNDAY, done, '2026-01-20')).toEqual({ dueDate: '2026-01-25', isOpen: false })
  })

  it('counts one done early for the day it was due', () => {
    const early = [finished('2026-01-04'), finished('2026-01-11', '2026-01-09')]
    expect(currentDue(SUNDAY, early, '2026-01-09')).toEqual({ dueDate: '2026-01-18', isOpen: false })
    expect(currentDue(SUNDAY, early, '2026-01-11')).toEqual({ dueDate: '2026-01-18', isOpen: false })
  })

  it('is open when nothing was ever finished', () => {
    expect(currentDue(SUNDAY, [], '2026-01-07')).toEqual({ dueDate: '2026-01-04', isOpen: true })
    expect(currentDue(SUNDAY, [{ ...finished('2026-01-04'), finishedAt: null, finishedOn: null }], '2026-01-07').isOpen).toBe(true)
  })

  it('does not reopen within 4 days when the check-in day changes', () => {
    const last = [finished('2026-01-04')]
    expect(currentDue(MONDAY, last, '2026-01-05')).toEqual({ dueDate: '2026-01-12', isOpen: false })
    expect(currentDue(WEDNESDAY, last, '2026-01-07')).toEqual({ dueDate: '2026-01-14', isOpen: false })
    expect(currentDue(THURSDAY, last, '2026-01-07')).toEqual({ dueDate: '2026-01-08', isOpen: false })
    expect(currentDue(THURSDAY, last, '2026-01-08')).toEqual({ dueDate: '2026-01-08', isOpen: true })
    expect(currentDue(SATURDAY, last, '2026-01-04')).toEqual({ dueDate: '2026-01-10', isOpen: false })
  })

  // 2027-01-03 and 2027-01-10 are Sundays.
  it('one finished late covers every day up to then, but not the next Sunday', () => {
    const late = [finished('2027-01-03', '2027-01-09')]
    expect(currentDue(FRIDAY, late, '2027-01-09')).toEqual({ dueDate: '2027-01-15', isOpen: false })
    expect(currentDue(SATURDAY, late, '2027-01-09')).toEqual({ dueDate: '2027-01-16', isOpen: false })
    expect(currentDue(SUNDAY, late, '2027-01-09')).toEqual({ dueDate: '2027-01-10', isOpen: false })
    expect(currentDue(SUNDAY, late, '2027-01-10')).toEqual({ dueDate: '2027-01-10', isOpen: true })
  })

  it('gives a new user at least 4 days before the first check-in', () => {
    const setup = [finished('2027-01-09')]
    expect(currentDue(SUNDAY, setup, '2027-01-09')).toEqual({ dueDate: '2027-01-17', isOpen: false })
    expect(currentDue(SUNDAY, setup, '2027-01-10')).toEqual({ dueDate: '2027-01-17', isOpen: false })
  })

  it('whatever was finished early, on time or late, finishing closes it, even if the day then changes', async () => {
    const day = fc.integer({ min: 0, max: 60 }).map((n) => addDays('2026-01-01', n))
    const past = fc.record({ due: day, late: fc.integer({ min: -6, max: 20 }) })
    const weekday = fc.constantFrom(...WEEKDAYS)
    await fc.assert(
      fc.property(weekday, weekday, fc.array(past, { maxLength: 6 }), day, fc.nat(30), (checkinDay, changed, pasts, today, wait) => {
        const done = pasts.map(({ due, late }) => finished(due, addDays(due, late)))
        const { dueDate, isOpen } = currentDue(checkinDay, done, today)
        expect(new Date(dueDate).getUTCDay()).toBe(checkinDay)
        expect(dueDate <= today).toBe(isOpen)
        if (isOpen) expect(dueDate > addDays(today, -7)).toBe(true)

        const after = [...done, finished(dueDate, today)]
        const next = currentDue(checkinDay, after, today)
        expect(next.isOpen).toBe(false)
        expect(next.dueDate > dueDate).toBe(true)
        expect(currentDue(changed, after, today).isOpen).toBe(false)

        const later = currentDue(changed, after, addDays(today, wait))
        for (const c of after) expect(later.isOpen && later.dueDate <= c.finishedOn!).toBe(false)
      }),
      { seed: 20261226, numRuns: 2000 },
    )
  })
})

const promise = (result: Promise_['result']): Promise_ => ({
  id: 'p',
  kind: 'own_words',
  targetId: null,
  amount: null,
  text: 'Call about the insurance',
  madeOn: '2026-01-04',
  madeAt: '2026-01-04T18:00:00.000Z',
  payTold: null,
  result,
  actual: null,
  decidedBy: null,
})

describe('steps', () => {
  const today = '2026-01-11'
  const start = ledger({ accounts: [account('checking', 'checking', usd(100))], jobs: [job('dining'), job('fun')] })
  const allGiven = withAssignments(start, assign(null, 'dining', usd(100)))

  it('has only catching up and a promise when there is nothing else to do', () => {
    expect(steps(allGiven, null, today)).toEqual([
      { name: 'catch_up', count: 1 },
      { name: 'make_promise', count: 1 },
    ])
  })

  it('counts the accounts whose balance is checked', () => {
    const kinds = ['checking', 'savings', 'cash', 'card', 'loan', 'investment', 'property', 'other'] as const
    const l = ledger({ accounts: kinds.map((kind) => account(kind, kind, 0)) })
    expect(steps(l, null, today)[0]).toEqual({ name: 'catch_up', count: 4 })
  })

  it('leaves out archived accounts', () => {
    const accounts = [account('checking', 'checking', 0), { ...account('old', 'savings', 0), archived: true }]
    expect(steps(ledger({ accounts }), null, today)[0]).toEqual({ name: 'catch_up', count: 1 })
  })

  it('puts every step in order, with what each has to do', () => {
    const l = withTxns(
      start,
      jobTxn('checking', 'dining', usd(-10), { confirmed: false }),
      jobTxn('checking', 'fun', usd(-5), { confirmed: false }),
      jobTxn('checking', 'fun', usd(-1), { confirmed: false, counted: false }),
      ...transfer('checking', 'checking', usd(20)).map((t) => ({ ...t, confirmed: false })),
    )
    expect(steps(l, promise('open'), today)).toEqual([
      { name: 'catch_up', count: 1 },
      { name: 'confirm', count: 2 },
      { name: 'cover', count: 2 },
      { name: 'assign', count: 1 },
      { name: 'review_promise', count: 1 },
      { name: 'make_promise', count: 1 },
    ])
  })

  const assignStep = (l: typeof start) => steps(l, null, today).find((s) => s.name === 'assign')

  it('counts suggestions for free money, leaving out the ones that cover overspending', () => {
    const short = { ...start, jobs: [job('dining', { target: usd(30) }), job('fun', { target: usd(20) })] }
    expect(assignStep(short)).toEqual({ name: 'assign', count: 2 })
    // Dining is $10 over, which the cover step deals with. Both are still short of their targets.
    const over = withTxns(short, jobTxn('checking', 'dining', usd(-10)))
    expect(steps(over, null, today)).toContainEqual({ name: 'cover', count: 1 })
    expect(assignStep(over)).toEqual({ name: 'assign', count: 2 })
  })

  it('still shows money that no suggestion would use', () => {
    expect(assignStep(start)).toEqual({ name: 'assign', count: 1 })
  })

  it('shows when more is assigned than exists', () => {
    const l = withAssignments(start, assign(null, 'dining', usd(80)), assign(null, 'fun', usd(90)))
    expect(assignStep(l)).toEqual({ name: 'assign', count: 1 })
    const spent = withTxns(l, jobTxn('checking', null, usd(-40)))
    expect(assignStep(spent)).toEqual({ name: 'assign', count: 2 })
  })

  it('carries over a promise less than 4 days old, with no review and no new promise', () => {
    // Finished late on Saturday Jan 9; the next check-in opens on Sunday Jan 10.
    const young = { ...promise('open'), madeOn: '2027-01-09', madeAt: '2027-01-09T18:00:00.000Z' }
    const names = (today: string, p = young) => steps(allGiven, p, today).map((s) => s.name)
    expect(names('2027-01-10')).toEqual(['catch_up'])
    expect(names('2027-01-12')).toEqual(['catch_up'])
    expect(names('2027-01-13')).toEqual(['catch_up', 'review_promise', 'make_promise'])
    expect(names('2027-01-17')).toEqual(['catch_up', 'review_promise', 'make_promise'])
    expect(names('2027-01-10', { ...young, result: 'kept' })).toEqual(['catch_up', 'make_promise'])
  })

  it('does not ask about a promise already answered', () => {
    expect(steps(allGiven, promise('kept'), today).map((s) => s.name)).not.toContain('review_promise')
  })
})

describe('steps, for what is there to do', () => {
  const today = '2026-01-11'
  const names = (l: Parameters<typeof steps>[0]) => steps(l, null, today).map((s) => s.name)
  const full = ledger({ accounts: [account('checking', 'checking', usd(100)), account('car', 'loan', usd(-900))], jobs: [job('dining')], assignments: [assign(null, 'dining', usd(100))] })

  it('asks about the rows the person can do something about, and no others', () => {
    // A loan's own side of an undone transfer, and a corrected balance, have no job to give.
    expect(names(withTxns(full, txn('car', usd(50), { confirmed: false })))).not.toContain('confirm')
    expect(names(withTxns(full, txn('checking', usd(-5), { confirmed: true })))).toContain('confirm')
    expect(names(withTxns(full, txn('checking', usd(-5), { adjustment: true })))).not.toContain('confirm')
  })

  it('shows a bill that is soon and short even when no money is free, but not one that is far off or ready', () => {
    const bill = (over: object) => ({ ...full, jobs: [...full.jobs, job('rent', { kind: 'bill', target: usd(60), dueDate: '2026-01-20', repeat: 'monthly', ...over })] })
    expect(steps(bill({}), null, today)).toContainEqual({ name: 'assign', count: 1 })
    expect(names(bill({ dueDate: '2026-03-20' }))).not.toContain('assign')
    expect(names(bill({ archived: true }))).not.toContain('assign')
    expect(names(withAssignments(bill({}), assign('dining', 'rent', usd(60))))).not.toContain('assign')
  })
})

describe('reviewDateOf', () => {
  const made = (madeOn: string) => ({ ...promise('open'), madeOn })
  const done = [finished('2027-01-03')]

  it('is the next check-in, or today once that is open', () => {
    expect(reviewDateOf(made('2027-01-03'), SUNDAY, done, '2027-01-05')).toBe('2027-01-10')
    expect(reviewDateOf(made('2027-01-03'), SUNDAY, done, '2027-01-10')).toBe('2027-01-10')
    expect(reviewDateOf(made('2027-01-03'), SUNDAY, done, '2027-01-13')).toBe('2027-01-13')
  })

  it('is the check-in after the next while the promise is too young for that one', () => {
    // Finished late, on Saturday Jan 9. Sunday's check-in carries the promise over.
    const late = [finished('2027-01-03', '2027-01-09')]
    expect(reviewDateOf(made('2027-01-09'), SUNDAY, late, '2027-01-09')).toBe('2027-01-17')
    expect(reviewDateOf(made('2027-01-09'), SUNDAY, late, '2027-01-10')).toBe('2027-01-17')
    expect(reviewDateOf(made('2027-01-09'), SUNDAY, [...late, finished('2027-01-10')], '2027-01-11')).toBe('2027-01-17')
  })
})

describe('canStartEarly', () => {
  it('is within a week of the day, so that pressing it again never skips weeks', () => {
    expect(canStartEarly({ dueDate: '2027-01-10', isOpen: false }, '2027-01-04')).toBe(true)
    expect(canStartEarly({ dueDate: '2027-01-10', isOpen: false }, '2027-01-03')).toBe(false)
    expect(canStartEarly({ dueDate: '2027-01-10', isOpen: true }, '2027-01-10')).toBe(false)
  })
})

describe('placeIn', () => {
  it('is where they left it, or the next step there still is, or the last', () => {
    expect(placeIn(null, ['catch_up', 'cover'])).toBe('catch_up')
    expect(placeIn('cover', ['catch_up', 'cover', 'make_promise'])).toBe('cover')
    expect(placeIn('confirm', ['catch_up', 'assign', 'make_promise'])).toBe('assign')
    expect(placeIn('make_promise', ['catch_up', 'assign'])).toBe('assign')
  })
})

describe('coveredBy', () => {
  it('is the finished check-in that a due date no longer needs, whichever day it was for', () => {
    const late = finished('2027-01-03', '2027-01-09')
    expect(coveredBy('2027-01-03', [late])).toBe(late)
    expect(coveredBy('2027-01-08', [late])).toBe(late)
    expect(coveredBy('2027-01-10', [late])).toBeNull()
    expect(coveredBy('2027-01-03', [{ ...late, finishedAt: null, finishedOn: null }])).toBeNull()
  })
})

describe('reviewedIn', () => {
  it('is the first check-in a settled promise was old enough for', () => {
    const settled = { ...promise('missed'), madeOn: '2027-01-09' }
    const checkins = [finished('2027-01-17'), finished('2027-01-03', '2027-01-09'), finished('2027-01-10'), finished('2027-01-24')]
    expect(reviewedIn(settled, checkins)?.finishedOn).toBe('2027-01-17')
    expect(reviewedIn({ ...settled, result: 'open' }, checkins)).toBeNull()
  })
})

describe('neighboursOf', () => {
  const one = (id: string, madeOn: string, over: Partial<Promise_> = {}): Promise_ => ({
    id, kind: 'limit', targetId: 'dining', amount: 8000, text: '', madeOn, madeAt: `${madeOn}T18:00:00Z`, payTold: null, result: 'kept', actual: 0, decidedBy: 'app', ...over,
  })
  const done = (on: string): Checkin => ({ id: on, dueDate: on, startedAt: null, finishedAt: `${on}T18:00:00Z`, finishedOn: on, unassignedAtFinish: 0, step: null, said: null })
  const all = [one('c', '2027-01-17', { result: 'open', actual: null }), one('a', '2027-01-03'), one('b', '2027-01-10')]
  const checkins = ['2027-01-17', '2027-01-03', '2027-01-10'].map(done)

  it('has the promise before with the check-in that settled it, and the one after', () => {
    expect(neighboursOf(all[2]!, all, checkins)).toEqual({ before: { promise: all[1], review: { on: '2027-01-10', at: '2027-01-10T18:00:00Z' } }, next: all[0] })
    expect(neighboursOf(all[1]!, all, checkins)).toEqual({ before: null, next: all[2] })
    expect(neighboursOf(all[0]!, all, checkins)).toMatchObject({ before: { promise: { id: 'b' }, review: { on: '2027-01-17' } }, next: null })
  })
})

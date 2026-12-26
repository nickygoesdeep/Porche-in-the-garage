import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { type Checkin, currentDue, steps } from '../../core/src/checkin.js'
import { addDays } from '../../core/src/dates.js'
import type { Promise_ } from '../../core/src/promises.js'
import { account, assign, job, jobTxn, ledger, transfer, usd, withAssignments, withTxns } from './build.js'

const SUNDAY = 0
const MONDAY = 1
const WEDNESDAY = 3
const THURSDAY = 4
const SATURDAY = 6

const finished = (dueDate: string): Checkin => ({
  id: dueDate,
  dueDate,
  startedAt: `${dueDate}T12:00:00.000Z`,
  finishedAt: `${dueDate}T12:05:00.000Z`,
  unassignedAtFinish: 0,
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
    const early = [finished('2026-01-04'), finished('2026-01-11')]
    expect(currentDue(SUNDAY, early, '2026-01-09')).toEqual({ dueDate: '2026-01-18', isOpen: false })
    expect(currentDue(SUNDAY, early, '2026-01-11')).toEqual({ dueDate: '2026-01-18', isOpen: false })
  })

  it('is open when nothing was ever finished', () => {
    expect(currentDue(SUNDAY, [], '2026-01-07')).toEqual({ dueDate: '2026-01-04', isOpen: true })
    expect(currentDue(SUNDAY, [{ ...finished('2026-01-04'), finishedAt: null }], '2026-01-07').isOpen).toBe(true)
  })

  it('does not reopen within 4 days when the check-in day changes', () => {
    const last = [finished('2026-01-04')]
    expect(currentDue(MONDAY, last, '2026-01-05')).toEqual({ dueDate: '2026-01-12', isOpen: false })
    expect(currentDue(WEDNESDAY, last, '2026-01-07')).toEqual({ dueDate: '2026-01-14', isOpen: false })
    expect(currentDue(THURSDAY, last, '2026-01-07')).toEqual({ dueDate: '2026-01-08', isOpen: false })
    expect(currentDue(THURSDAY, last, '2026-01-08')).toEqual({ dueDate: '2026-01-08', isOpen: true })
    expect(currentDue(SATURDAY, last, '2026-01-04')).toEqual({ dueDate: '2026-01-10', isOpen: false })
  })

  it('always names the check-in day, open only once it has come, and finishing it closes it', async () => {
    const day = fc.integer({ min: 0, max: 60 }).map((n) => addDays('2026-01-01', n))
    const weekday = fc.constantFrom(0 as const, 1 as const, 2 as const, 3 as const, 4 as const, 5 as const, 6 as const)
    await fc.assert(
      fc.property(weekday, fc.array(day, { maxLength: 6 }), day, (checkinDay, dates, today) => {
        const done = dates.map(finished)
        const { dueDate, isOpen } = currentDue(checkinDay, done, today)
        expect(new Date(dueDate).getUTCDay()).toBe(checkinDay)
        expect(dueDate <= today).toBe(isOpen)
        if (isOpen) expect(dueDate > addDays(today, -7)).toBe(true)
        const after = currentDue(checkinDay, [...done, finished(dueDate)], today)
        expect(after.isOpen).toBe(false)
        expect(after.dueDate > dueDate).toBe(true)
      }),
      { seed: 20261226, numRuns: 1000 },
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

  it('does not ask about a promise already answered', () => {
    expect(steps(allGiven, promise('kept'), today).map((s) => s.name)).not.toContain('review_promise')
  })
})

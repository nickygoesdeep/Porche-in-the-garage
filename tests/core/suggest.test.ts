import { describe, expect, it } from 'vitest'
import { canAssign, missingMoney, summary } from '../../core/src/ledger.js'
import { suggest } from '../../core/src/suggest.js'
import type { Account, Job, Ledger } from '../../core/src/types.js'
import { account, assign, job, jobTxn, ledger, usd, withAssignments, withTxns } from './build.js'

const TODAY = '2025-12-26'

const spend = (jobId: string | null, dollars: number, date = '2025-12-20') =>
  jobTxn('checking', jobId, usd(-dollars), { date })
/** Assigned before this month, so it counts as carried in. */
const hold = (jobId: string, dollars: number) => ({ ...assign(null, jobId, usd(dollars)), date: '2025-11-15' })
const cash = (dollars: number): Account => account('checking', 'checking', usd(dollars))

const rent = (over: Partial<Job> = {}) =>
  job('rent', { name: 'Rent', kind: 'bill', target: usd(200), dueDate: '2026-01-01', repeat: 'monthly', ...over })
const goal = (id: string, over: Partial<Job> = {}) => job(id, { kind: 'goal', target: usd(400), ...over })
const debt = (id: string, over: Partial<Job> = {}) => job(id, { kind: 'debt', accountId: id, ...over })

const names = (l: Ledger) => suggest(l, TODAY).map((s) => s.toJobId ?? s.fromJobId)
const reasons = (l: Ledger, today = TODAY) => suggest(l, today).map((s) => s.reason)
const withJobs = (dollars: number, ...jobs: Job[]) => ledger({ accounts: [cash(dollars)], jobs })

describe('suggest: free money to give', () => {
  it('covers overspending first, for free, then the bill due soon', () => {
    const l = ledger({
      accounts: [cash(238)],
      jobs: [rent(), job('dining', { name: 'Dining' })],
      assignments: [hold('rent', 100)],
      txns: [spend('dining', 38)],
    })
    expect(summary(l).noJobYet).toBe(usd(100))
    expect(suggest(l, TODAY)).toEqual([
      { fromJobId: null, toJobId: 'dining', amount: usd(38), freeUsed: 0, reason: 'Dining is overspent by $38', why: 'is overspent by $38' },
      { fromJobId: null, toJobId: 'rent', amount: usd(100), freeUsed: usd(100), reason: 'Rent is due Jan 1 and is $100 short', why: 'is due Jan 1 and is $100 short' },
    ])
  })

  it('offers to cover overspending when nothing is free, archived jobs included, largest gap first', () => {
    const l = ledger({
      accounts: [cash(60)],
      jobs: [rent(), job('small'), job('large', { archived: true })],
      txns: [spend('small', 10), spend('large', 50)],
    })
    expect(summary(l).noJobYet).toBe(0)
    expect(suggest(l, TODAY).map((s) => [s.toJobId, s.amount, s.freeUsed])).toEqual([
      ['large', usd(50), 0],
      ['small', usd(10), 0],
    ])
  })

  it('goes through the five groups in order', () => {
    const l = ledger({
      accounts: [
        cash(100000),
        { ...account('low', 'card', usd(-100), usd(100)), apr: 9.5 },
        { ...account('high', 'card', usd(-100), usd(100)), apr: 24.99 },
        account('unknown', 'loan', usd(-100)),
      ],
      jobs: [
        goal('big-goal', { target: usd(900) }),
        goal('small-goal', { target: usd(300) }),
        debt('unknown'),
        debt('low'),
        debt('high'),
        goal('trip', { dueDate: '2026-04-26' }),
        rent({ id: 'later-bill', dueDate: '2026-01-20' }),
        job('food', { target: usd(50) }),
        job('fuel', { target: usd(80) }),
        rent({ id: 'due-soon', dueDate: '2026-01-09' }),
        rent({ id: 'overdue', dueDate: '2025-12-20' }),
        job('dining'),
      ],
      txns: [spend('dining', 5)],
    })
    expect(names(l)).toEqual([
      'dining', 'overdue', 'due-soon', 'fuel', 'food', 'later-bill', 'trip',
      'high', 'low', 'unknown', 'small-goal', 'big-goal',
    ])
  })

  it('breaks ties by name, then id, whatever order jobs are listed in', () => {
    const jobs = [rent({ id: 'b', name: 'Same' }), rent({ id: 'a', name: 'Same' }), rent({ id: 'z', name: 'Early' })]
    expect(names(withJobs(1000, ...jobs))).toEqual(['z', 'a', 'b'])
    expect(names(withJobs(1000, ...jobs.toReversed()))).toEqual(['z', 'a', 'b'])
  })

  it('offers part of what is needed when money runs out, then stops', () => {
    const l = withJobs(250, rent(), goal('fund'), goal('other', { target: usd(500) }))
    expect(suggest(l, TODAY).map((s) => [s.toJobId, s.amount, s.freeUsed])).toEqual([
      ['rent', usd(200), usd(200)],
      ['fund', usd(50), usd(50)],
    ])
    expect(reasons(withJobs(50, rent()))).toEqual(['Rent is due Jan 1 and is $200 short'])
  })

  it('an overspent job that is also short appears in both groups, without counting anything twice', () => {
    const l = ledger({
      accounts: [cash(1000)],
      jobs: [job('food', { name: 'Food', target: usd(400) })],
      txns: [spend('food', 38, '2025-11-20')],
    })
    expect(suggest(l, TODAY).map((s) => [s.amount, s.freeUsed, s.reason])).toEqual([
      [usd(38), 0, 'Food is overspent by $38'],
      [usd(400), usd(400), 'Food is $400 short this month'],
    ])
  })

  it('leaves the 14-day group alone once the bill was paid early', () => {
    const l = ledger({
      accounts: [cash(5000)],
      jobs: [rent({ target: usd(2000) }), job('food', { target: usd(50) })],
      assignments: [hold('rent', 2000)],
      txns: [spend('rent', 2000, '2025-12-29')],
    })
    expect(suggest(l, '2025-12-30').map((s) => [s.toJobId, s.reason])).toEqual([
      ['food', 'food is $50 short this month'],
      ['rent', 'Rent is due Feb 1 and is $2,000 short'],
    ])
  })

  it('looks after next month before later bills, so nothing is over-assigned when it starts', () => {
    const today = '2026-01-30'
    const l = ledger({
      accounts: [cash(2400), account('visa', 'card', usd(-3000), usd(3000))],
      jobs: [
        rent({ target: usd(1500), dueDate: '2026-03-01' }),
        job('groceries', { name: 'Groceries', target: usd(500) }),
        debt('visa'),
      ],
      assignments: [{ ...assign(null, 'groceries', usd(500)), date: '2026-01-02' }],
      txns: [spend('groceries', 480, '2026-01-20')],
    })
    expect(summary(l).noJobYet).toBe(usd(1900))
    const suggestions = suggest(l, today)
    expect(suggestions.map((s) => [s.toJobId, s.amount, s.reason])).toEqual([
      ['groceries', usd(480), 'Groceries needs $480 for February'],
      ['rent', usd(1420), 'Rent is due Mar 1 and is $1,500 short'],
    ])

    const accepted = suggestions.map((s) => ({ ...assign(s.fromJobId, s.toJobId, s.amount), date: today }))
    const shopped = withTxns(withAssignments(l, ...accepted), spend('groceries', 120, '2026-02-06'))
    expect(summary(shopped).noJobYet).toBe(0)
  })

  it('puts bills due early next month before its spending', () => {
    const l = ledger({
      accounts: [cash(1500)],
      jobs: [
        job('groceries', { name: 'Groceries', target: usd(500) }),
        rent({ target: usd(1500), dueDate: '2026-02-03' }),
      ],
      assignments: [{ ...assign(null, 'groceries', usd(500)), date: '2026-01-02' }],
      txns: [spend('groceries', 500, '2026-01-10'), jobTxn('checking', null, usd(500), { date: '2026-01-10' })],
    })
    expect(summary(l).noJobYet).toBe(usd(1500))
    expect(suggest(l, '2026-01-19').map((s) => [s.amount, s.reason])).toEqual([
      [usd(1500), 'Rent is due Feb 3 and is $1,500 short'],
    ])

    const dueOn = (dueDate: string): Ledger => ({ ...l, jobs: [l.jobs[0]!, { ...l.jobs[1]!, dueDate }] })
    expect(suggest(dueOn('2026-02-15'), '2026-01-19').map((s) => s.toJobId)).toEqual(['rent'])
    expect(suggest(dueOn('2026-02-16'), '2026-01-19').map((s) => s.toJobId)).toEqual(['groceries', 'rent'])
  })

  it('keeps dated jobs in date order until next month is 14 days away', () => {
    const l = withJobs(5000, rent({ dueDate: '2026-02-10' }), goal('trip', { dueDate: '2026-02-05' }))
    expect(suggest(l, '2026-01-17').map((s) => s.toJobId)).toEqual(['trip', 'rent'])
    expect(suggest(l, '2026-01-18').map((s) => s.toJobId)).toEqual(['rent', 'trip'])
  })

  it('a job can need money for this month and again for the next, largest first', () => {
    const l = ledger({
      accounts: [cash(5000)],
      jobs: [job('food', { target: usd(400) }), job('fuel', { target: usd(500) })],
      assignments: [
        { ...assign(null, 'food', usd(300)), date: '2025-12-01' },
        { ...assign(null, 'fuel', usd(500)), date: '2025-12-01' },
      ],
      txns: [spend('food', 300), spend('fuel', 480)],
    })
    const suggestions = suggest(l, TODAY)
    expect(suggestions.map((s) => s.reason)).toEqual([
      'food is $100 short this month',
      'fuel needs $480 for January',
      'food needs $300 for January',
    ])
    expect(canAssign(l, suggestions[0]!)).toBe(true)
  })

  it('says why, in plain words', () => {
    expect(reasons(withJobs(1000, rent()), '2026-01-01')).toEqual(['Rent is due Jan 1 and is $200 short'])
    expect(reasons(withJobs(1000, rent()), '2026-01-02')).toEqual(['Rent was due Jan 1 and is $200 short'])
    expect(reasons(withJobs(1000, job('g', { name: 'Groceries', target: usd(340) })))).toEqual([
      'Groceries is $340 short this month',
    ])
    expect(reasons(withJobs(1000, goal('v', { name: 'Vacation', target: usd(1200), dueDate: '2026-04-26' })))).toEqual([
      'Vacation needs $300 this month to be ready by Apr 26',
    ])
    expect(reasons(withJobs(1000, goal('e', { name: 'Emergency fund' })))).toEqual(['Emergency fund is $400 from its target'])

    const insurance = rent({ name: 'Car insurance', target: usd(1200), dueDate: '2026-06-26', repeat: 'yearly' })
    expect(reasons(withJobs(1000, insurance))).toEqual(['Car insurance is due Jun 26. Set aside $200 this month'])
    expect(reasons(withJobs(1500, insurance), '2026-06-20')).toEqual(['Car insurance is due Jun 26 and is $1,200 short'])
    expect(reasons(withJobs(1000, rent({ dueDate: '2026-01-20' })))).toEqual(['Rent is due Jan 20 and is $200 short'])
    expect(reasons(withJobs(1000, goal('h', { name: 'House', target: usd(36000), dueDate: '2028-12-26' })))).toEqual([
      'House needs $1,000 this month to be ready by Dec 26, 2028',
    ])

    const visa = (apr: number | null, dollars: number, dueDate: string | null) =>
      ledger({
        accounts: [cash(1000), { ...account('visa', 'card', usd(-dollars), usd(dollars)), apr }],
        jobs: [debt('visa', { name: 'Visa debt', dueDate })],
      })
    expect(reasons(visa(24.99, 1200, '2026-04-26'))).toEqual([
      'Visa debt needs $300 this month to be paid off by Apr 26',
    ])
    const nearlyThere = (apr: number | null) => withAssignments(visa(apr, 500, null), hold('visa', 459))
    expect(reasons(nearlyThere(24.99))).toEqual(['Visa debt needs $41 more to be paid off, at 24.99% APR'])
    expect(reasons(nearlyThere(null))).toEqual(['Visa debt needs $41 more to be paid off'])
    expect(reasons(visa(24.99, 300, '2026-08-15'), '2026-09-01')).toEqual([
      'Visa debt was due Aug 15 and still needs $300',
    ])
    const vacation = goal('v', { name: 'Vacation', target: usd(480), dueDate: '2026-06-15' })
    expect(reasons(withJobs(1000, vacation), '2026-06-15')).toEqual(['Vacation needs $480 this month to be ready by Jun 15'])
    expect(reasons(withJobs(1000, vacation), '2026-06-16')).toEqual(['Vacation was due Jun 15 and still needs $480'])
  })
})

describe('suggest: more assigned than there is', () => {
  it('takes back only what is missing, from goals first', () => {
    const l = ledger({
      accounts: [cash(350)],
      jobs: [rent(), goal('vacation', { name: 'Vacation' })],
      assignments: [hold('rent', 200), hold('vacation', 200)],
    })
    expect(suggest(l, TODAY)).toEqual([
      {
        fromJobId: 'vacation',
        toJobId: null,
        amount: usd(50),
        freeUsed: 0,
        reason: "You've assigned $50 more than you have. Vacation can give back $50",
        why: 'can give back $50',
      },
    ])
  })

  it('says how much of the gap no job can give back, when it is more than they hold', () => {
    const l = ledger({
      accounts: [cash(1000), account('visa', 'card', usd(-1500))],
      jobs: [goal('vacation', { name: 'Vacation' })],
      assignments: [hold('vacation', 100)],
    })
    expect(missingMoney(l)).toEqual({ total: usd(600), fromJobs: usd(100), short: usd(500) })
    expect(suggest(l, TODAY)).toMatchObject([{ amount: usd(100), reason: "You're $600 short. Vacation can give back $100" }])
  })

  it('has nothing missing while money is free', () => {
    expect(missingMoney(withJobs(10))).toEqual({ total: 0, fromJobs: 0, short: 0 })
  })

  it('goes on to debts, spending, then bills with the latest due date first, skipping empty jobs', () => {
    const jobs = [
      rent({ id: 'bill-soon' }),
      rent({ id: 'bill-later', dueDate: '2026-01-20' }),
      rent({ id: 'bill-undated', dueDate: null }),
      job('food'),
      debt('card-debt', { accountId: null }),
      goal('trip'),
      goal('empty'),
      job('dining'),
    ]
    const held = ['bill-soon', 'bill-later', 'bill-undated', 'food', 'card-debt', 'trip']
    const l = ledger({ accounts: [cash(0)], jobs, assignments: held.map((id) => hold(id, 10)), txns: [spend('dining', 5)] })
    expect(names(l)).toEqual(['trip', 'card-debt', 'food', 'bill-undated', 'bill-later', 'bill-soon'])
    // Each reason states the whole gap, $5 of it overspending that no job holds, and what that one job can give.
    expect(new Set(reasons(l).map((r) => r.split('.')[0]))).toEqual(new Set(["You're $65 short"]))
    expect(reasons(l)[0]).toBe("You're $65 short. trip can give back $10")
  })

  it('takes from the goal furthest away first, and undated goals last', () => {
    const jobs = [
      goal('a-undated'),
      goal('b-soon', { dueDate: '2026-02-01' }),
      goal('z-late', { dueDate: '2027-02-01' }),
      goal('c-late', { dueDate: '2027-02-01' }),
    ]
    const l = ledger({ accounts: [cash(0)], jobs, assignments: jobs.map((j) => hold(j.id, 10)) })
    expect(names(l)).toEqual(['c-late', 'z-late', 'b-soon', 'a-undated'])
  })

  it('has nothing to offer when no job holds money', () => {
    expect(suggest(ledger({ accounts: [cash(-20)], jobs: [rent()] }), TODAY)).toEqual([])
  })
})

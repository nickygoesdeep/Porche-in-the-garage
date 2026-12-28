import { describe, expect, it } from 'vitest'
import { canAssign, mostToMove, summary, withFigures } from '../../core/src/ledger.js'
import { jobStanding } from '../../core/src/standing.js'
import { dueAfterNext } from '../../core/src/shortfall.js'
import { needNow, suggest } from '../../core/src/suggest.js'
import type { Job, Ledger } from '../../core/src/types.js'
import { account, assign, job, jobTxn, ledger, transfer, usd } from './build.js'

const TODAY = '2026-01-20'
const world = (over: Partial<Ledger>): Ledger => ledger({ accounts: [account('checking', 'checking', usd(5000))], ...over })
const standing = (j: Job, over: Partial<Ledger> = {}, today = TODAY) => jobStanding(j, world({ jobs: [j], ...over }), today)
const bill = (over: Partial<Job> = {}) => job('b', { kind: 'bill', target: usd(100), dueDate: '2026-02-01', repeat: 'monthly', ...over })

describe('jobStanding for a bill', () => {
  it('is short, then ready', () => {
    expect(standing(bill())).toMatchObject({ state: 'short', short: usd(100), due: '2026-02-01', level: 0, needed: usd(100) })
    expect(standing(bill(), { assignments: [assign(null, 'b', usd(45))] })).toMatchObject({ state: 'short', short: usd(55), level: 45 })
    expect(standing(bill(), { assignments: [assign(null, 'b', usd(100))] })).toMatchObject({ state: 'ready', short: 0, level: 100 })
  })

  it('is overdue once its date has passed, whether or not the money is there', () => {
    const late = bill({ dueDate: '2026-01-10' })
    expect(standing(late)).toMatchObject({ state: 'overdue', short: usd(100), due: '2026-01-10' })
    expect(standing(late, { assignments: [assign(null, 'b', usd(100))] })).toMatchObject({ state: 'overdue', short: 0 })
    expect(standing(bill({ dueDate: TODAY })).state).toBe('short')
  })

  it('that is far away is saved for a month at a time', () => {
    const yearly = bill({ target: usd(600), dueDate: '2026-07-01', repeat: 'yearly' })
    expect(standing(yearly)).toMatchObject({ state: 'saving', short: usd(100) })
    const done = { ...assign(null, 'b', usd(100)), date: '2026-01-20' }
    expect(standing(yearly, { assignments: [done] })).toMatchObject({ state: 'on_track', short: 0, level: 16 })
    expect(standing(yearly, { assignments: [assign(null, 'b', usd(600))] }).state).toBe('ready')
  })

  it('has nothing to say without an amount or a date, and a one-off is paid once', () => {
    expect(standing(bill({ target: null }))).toMatchObject({ state: 'open', needed: null, level: null })
    expect(standing(bill({ dueDate: null }))).toMatchObject({ state: 'open', due: null })
    expect(standing(bill({ repeat: null, paidThrough: '2026-02-01' })).state).toBe('paid')
    expect(standing(bill({ target: null, dueDate: '2026-01-10' })).state).toBe('overdue')
  })
})

describe('jobStanding for the other kinds', () => {
  it('says when any job is overspent, and still what it is short', () => {
    const l = { txns: [jobTxn('checking', 'b', usd(-138))] }
    expect(standing(job('b', { target: usd(100) }), l)).toMatchObject({ overspent: true, available: usd(-138), level: 0, state: 'open' })
    expect(standing(job('b'))).toMatchObject({ overspent: false, needed: null, level: null })
  })

  it('never shows a level outside 0 to 100, nor 100 before it is reached', () => {
    expect(standing(job('b', { target: usd(100) }), { assignments: [assign(null, 'b', usd(250))] }).level).toBe(100)
    expect(standing(job('b', { target: 100_000 }), { assignments: [assign(null, 'b', 99_999)] }).level).toBe(99)
    expect(standing(job('b', { target: 0 })).level).toBe(100)
  })

  it('follows a goal until it is reached, and then spent', () => {
    const goal = job('b', { kind: 'goal', target: usd(1000), dueDate: '2026-06-01' })
    const saved = [assign(null, 'b', usd(1000))]
    expect(standing(goal).state).toBe('saving')
    expect(standing(goal, { assignments: saved }).state).toBe('reached')
    expect(standing(goal, { assignments: saved, txns: [jobTxn('checking', 'b', usd(-400))] }).state).toBe('reached')
    expect(standing(goal, { assignments: saved, txns: [jobTxn('checking', 'b', usd(-1000))] }).state).toBe('spent')
    expect(standing({ ...goal, dueDate: '2026-01-02' }).state).toBe('overdue')
    // Without a date it asks to be filled again, unless all of it went.
    const fund = { ...goal, dueDate: null }
    expect(standing(fund, { assignments: saved, txns: [jobTxn('checking', 'b', usd(-400))] }).state).toBe('open')
    expect(standing(fund, { assignments: saved, txns: [jobTxn('checking', 'b', usd(-1000))] }).state).toBe('spent')
    expect(standing({ ...goal, target: 0 }).state).toBe('reached')
  })

  it('measures a debt job against what is still owed', () => {
    const debt = job('d', { kind: 'debt', accountId: 'visa' })
    const visa = account('visa', 'card', usd(-800), usd(600))
    const l = (over: Partial<Ledger> = {}) => world({ accounts: [account('checking', 'checking', usd(5000)), visa], jobs: [debt], ...over })
    expect(jobStanding(debt, l({ assignments: [assign(null, 'd', usd(60))] }), TODAY)).toMatchObject({ state: 'open', needed: usd(600), level: 10 })
    expect(jobStanding(debt, l({ assignments: [assign(null, 'd', usd(600))] }), TODAY).state).toBe('ready')
    const paid = transfer('checking', 'visa', usd(800), {
      toDebtPortion: usd(600),
      fromSplits: [{ jobId: 'd', amount: usd(-600) }, { jobId: null, amount: usd(-200) }],
    })
    expect(jobStanding(debt, l({ assignments: [assign(null, 'd', usd(600))], txns: paid }), TODAY)).toMatchObject({ state: 'paid', needed: 0 })
    expect(jobStanding({ ...debt, accountId: null }, l(), TODAY)).toMatchObject({ state: 'open', needed: null })
  })
})

describe('moving money', () => {
  const jobs = [job('rent'), job('dining')]
  const l = world({ jobs, assignments: [assign(null, 'rent', usd(4800))], txns: [jobTxn('checking', 'dining', usd(-38))] })

  it('mostToMove is the largest amount that is allowed', () => {
    for (const [from, to] of [[null, 'rent'], [null, 'dining'], ['rent', 'dining'], ['rent', null], ['dining', 'rent']] as const) {
      const most = mostToMove(l, from, to)
      if (most > 0) expect(canAssign(l, { fromJobId: from, toJobId: to, amount: most }), `${from} ${to}`).toBe(true)
      expect(canAssign(l, { fromJobId: from, toJobId: to, amount: most + 1 }), `${from} ${to}`).toBe(false)
    }
    expect(mostToMove(l, null, 'dining')).toBe(usd(200))
  })

  it('mostToMove covers overspending even when too much is assigned', () => {
    const over = { ...l, assignments: [assign(null, 'rent', usd(5100))] }
    expect(summary(over).noJobYet).toBeLessThan(0)
    expect(mostToMove(over, null, 'dining')).toBe(usd(38))
    expect(mostToMove(over, null, 'rent')).toBe(0)
  })

  it('withFigures gives each move what its ends hold once those before it are made', () => {
    const wanting = world({ jobs: [job('a', { target: usd(100) }), job('b', { target: usd(50) })] })
    const moves = withFigures(wanting, suggest(wanting, '2026-01-05'))
    expect(moves.map((m) => [m.toJobId, m.amount, m.seen])).toEqual([
      ['a', usd(100), { from: usd(5000), to: 0 }],
      ['b', usd(50), { from: usd(4900), to: 0 }],
    ])
  })
})

describe('what a job page says beside the standing', () => {
  it('gives the due date after the next one, counted from the first', () => {
    const at = (over: Partial<Job>) => dueAfterNext(bill(over), world({ jobs: [bill(over)] }))
    expect(at({})).toBe('2026-03-01')
    expect(at({ dueDate: '2026-01-31', repeat: 'monthly' })).toBe('2026-02-28')
    expect(at({ dueDate: '2026-01-31', paidThrough: '2026-01-31' })).toBe('2026-03-31')
    expect(at({ repeat: 'weekly' })).toBe('2026-02-08')
    expect(at({ repeat: null })).toBeNull()
    expect(at({ dueDate: null })).toBeNull()
  })

  it('says what a job needs in the words of its suggestion, and nothing once it has it', () => {
    const l = world({ jobs: [bill()] })
    expect(needNow(bill(), l, TODAY)).toBe(suggest(l, TODAY)[0]!.reason)
    expect(needNow(bill(), { ...l, assignments: [assign(null, 'b', usd(100))] }, TODAY)).toBeNull()
  })
})

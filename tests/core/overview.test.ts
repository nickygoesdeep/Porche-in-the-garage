import { describe, expect, it } from 'vitest'
import type { Checkin } from '../../core/src/checkin.js'
import { missingMoney, summary } from '../../core/src/ledger.js'
import { openPromise, overview } from '../../core/src/overview.js'
import type { Promise_ } from '../../core/src/promises.js'
import { toCheck } from '../../core/src/review.js'
import { debtsWithoutJob } from '../../core/src/shortfall.js'
import { suggest } from '../../core/src/suggest.js'
import { mostToPromise } from '../../core/src/suggestPromise.js'
import { account, assign, job, jobTxn, ledger, txn, usd } from './build.js'

const TODAY = '2026-01-10'
const promise = (over: Partial<Promise_> = {}): Promise_ => ({
  id: 'p', kind: 'limit', targetId: 'dining', amount: usd(80), text: 'Dining under $80', madeOn: '2026-01-05', madeAt: '2026-01-05T12:00:00Z',
  payTold: null, result: 'open', actual: null, decidedBy: null, ...over,
})
const bill = (id: string, dueDate: string) => job(id, { kind: 'bill', target: usd(50), dueDate, repeat: 'monthly' })

const l = ledger({
  accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-500), usd(300)), account('loan', 'loan', usd(-900))],
  jobs: [job('dining'), bill('d', '2026-01-25'), bill('a', '2026-01-08'), bill('c', '2026-01-20'), bill('b', '2026-01-15'), job('empty', { kind: 'bill' })],
  assignments: [assign(null, 'dining', usd(100))],
  txns: [jobTxn('checking', 'dining', usd(-120), { date: '2026-01-06', createdAt: '2026-01-06T12:00:00Z' })],
})

describe('overview', () => {
  it('has the figures of the one equation, what is missing and what is overspent', () => {
    const o = overview(l, null, TODAY)
    expect(o).toMatchObject(summary(l))
    expect(o.missing).toEqual(missingMoney(l))
    expect(o.overspent).toMatchObject([{ job: { id: 'dining' }, by: usd(20) }])
    expect(o.promise).toBeNull()
  })

  it('has the three bills due soonest, late ones first', () => {
    expect(overview(l, null, TODAY).nextBills.map((b) => [b.job.id, b.due, b.standing.state])).toEqual([
      ['a', '2026-01-08', 'overdue'], ['b', '2026-01-15', 'short'], ['c', '2026-01-20', 'short'],
    ])
  })

  it('has how the open promise is going, up to the day it is looked at', () => {
    const open = openPromise([promise({ id: 'old', result: 'kept' }), promise()], 0, [], TODAY)
    expect(open).toMatchObject({ promise: { id: 'p' }, reviewDate: TODAY })
    expect(overview(l, open, TODAY).promise).toMatchObject({
      promise: { id: 'p' }, progress: { actual: usd(120), result: 'missed' }, period: { from: '2026-01-05', to: '2026-01-09' },
    })
    expect(openPromise([promise({ result: 'kept' })], 0, [], TODAY)).toBeNull()
  })
})

it('leaves out of the open promise what the one before it already had', () => {
  // Settled early on the 9th, with a purchase entered that morning and dated the 10th, still one of its own days.
  const checkins: Checkin[] = [{ id: 'c', dueDate: '2026-01-11', startedAt: null, finishedAt: '2026-01-09T18:00:00Z', finishedOn: '2026-01-09', unassignedAtFinish: 0, step: null, said: null }]
  const old = promise({ id: 'old', result: 'kept', actual: usd(30), decidedBy: 'app' })
  const now = promise({ madeOn: '2026-01-09', madeAt: '2026-01-09T18:00:00Z' })
  const spent = { ...l, txns: [jobTxn('checking', 'dining', usd(-30), { date: '2026-01-10', createdAt: '2026-01-09T12:00:00Z' })] }
  const soFar = (promises: Promise_[]) => overview(spent, openPromise(promises, 0, checkins, TODAY), TODAY).promise!.progress.actual
  expect(soFar([now, old])).toBe(0)
  expect(soFar([now])).toBe(usd(30))
  expect(soFar([now, { ...old, targetId: 'empty' }])).toBe(usd(30))
})

it('counts everything to check: rows, possible transfers and possible bills, and no row twice', () => {
  const out = txn('checking', usd(-40), { id: 'out', confirmed: false })
  const back = txn('visa', usd(40), { id: 'in', confirmed: false })
  const other = txn('checking', usd(-7), { id: 'other', confirmed: false })
  const all = { ...l, txns: [out, back, other] }
  const found = toCheck(all, [], [], TODAY)
  expect(found).toMatchObject({ pairs: [{ out: { id: 'out' }, in: { id: 'in' } }], rows: [{ id: 'other' }], bills: [], total: 2 })
  expect(toCheck(all, [], [{ kind: 'transfer', about: 'out in', amount: null }], TODAY)).toMatchObject({ pairs: [], total: 3 })
})

it('says why for each suggestion without the name of the job, for where a name must not be in a sentence', () => {
  const rich = { ...l, txns: [] }
  for (const s of [...suggest(rich, TODAY), ...suggest({ ...rich, accounts: [account('checking', 'checking', usd(40))] }, TODAY)]) {
    const name = (s.toJobId ?? s.fromJobId)!
    expect(s.reason).toContain(`${name} ${s.why}`)
  }
  expect(suggest(rich, TODAY)[0]!.why).toBe('was due Jan 8 and is $50 short')
})

it('knows which debts could have a job and do not, and the most a promise can be about', () => {
  expect(debtsWithoutJob(l).map((a) => a.id)).toEqual(['visa', 'loan'])
  expect(debtsWithoutJob({ ...l, jobs: [job('x', { kind: 'debt', accountId: 'visa' })] }).map((a) => a.id)).toEqual(['loan'])
  expect(mostToPromise(l, 'pay_debt', 'visa')).toBe(usd(300))
  expect(mostToPromise(l, 'limit', 'dining')).toBeNull()
})

import { describe, expect, it } from 'vitest'
import { jobStanding } from '../../core/src/standing.js'
import type { Job, Ledger } from '../../core/src/types.js'
import { changesTo, emptyJobFields, fieldsOfJob, readJobFields } from '../../web/src/lib/jobFields.js'
import { billWords, tileWords } from '../../web/src/lib/jobWords.js'
import { freeMoneyTitle } from '../../web/src/lib/moneyBlocks.js'
import { homeTiles } from '../../web/src/lib/homeTiles.js'
import { failedNews } from '../../web/src/lib/saveNews.js'
import { WriteError } from '../../data/writes.js'
import { account, assign, job, jobTxn, ledger, usd } from '../core/build.js'

const TODAY = '2026-01-20'
const world = (over: Partial<Ledger>) => ledger({ accounts: [account('checking', 'checking', usd(5000))], ...over })
const bill = (over: Partial<Job> = {}) => job('b', { kind: 'bill', target: usd(100), dueDate: '2026-02-01', repeat: 'monthly', ...over })
const say = (j: Job, over: Partial<Ledger> = {}) => tileWords(j, jobStanding(j, world({ jobs: [j], ...over }), TODAY), TODAY)
const sayBill = (j: Job, over: Partial<Ledger> = {}) => billWords(jobStanding(j, world({ jobs: [j], ...over }), TODAY))

describe('what a tile says', () => {
  it('for bills', () => {
    expect(say(bill())).toEqual({ text: '$100 short, Feb 1', tone: 'warning' })
    expect(say(bill(), { assignments: [assign(null, 'b', usd(100))] })).toEqual({ text: 'Ready for Feb 1', tone: 'good' })
    expect(say(bill({ dueDate: '2026-01-10' }))).toEqual({ text: 'Overdue since Jan 10, $100 short', tone: 'warning' })
    expect(say(bill({ target: null })).text).toBe('No amount yet, due Feb 1')
    expect(say(bill({ dueDate: null })).text).toBe('No due date yet')
    expect(sayBill(bill({ dueDate: '2026-01-10' }), { assignments: [assign(null, 'b', usd(100))] })).toEqual({ text: 'Overdue', tone: 'warning' })
    expect(sayBill(bill())).toEqual({ text: '$100 short', tone: 'warning' })
  })

  it('for the others, with overspent before anything else', () => {
    expect(say(job('b', { target: usd(480) })).text).toBe('of $480 a month')
    expect(say(job('b')).text).toBe('to spend')
    expect(say(job('b', { target: usd(480) }), { txns: [jobTxn('checking', 'b', usd(-38))] })).toEqual({ text: 'Overspent', tone: 'warning' })
    expect(say(job('b', { kind: 'goal', target: usd(5000) })).text).toBe('of $5,000')
    expect(say(job('b', { kind: 'goal', target: usd(5000), dueDate: '2026-06-01' })).text).toBe('of $5,000 by Jun 1')
    expect(say(job('b', { kind: 'goal' })).text).toBe('saved so far')
    expect(say(job('b', { kind: 'debt' })).text).toBe('set aside')
  })
})

describe('changing a job', () => {
  const l = world({ jobs: [bill({ dueDate: '2025-11-01', paidThrough: '2026-01-01' })] })
  const start = fieldsOfJob(l.jobs[0]!, l)

  it('starts from the next due date, not the first one', () => {
    expect(start).toMatchObject({ name: 'b', amount: '100', due: '2026-02-01', repeat: 'monthly' })
  })

  it('sends only what was changed, so nothing newer is put back', () => {
    expect(changesTo(start, start)).toEqual({ patch: {} })
    expect(changesTo(start, { ...start, amount: '120.50' })).toEqual({ patch: { target: 12_050 } })
    expect(changesTo(start, { ...start, amount: '' })).toEqual({ patch: { target: null } })
    expect(changesTo(start, { ...start, due: '' })).toEqual({ patch: { dueDate: null } })
    expect(changesTo(start, { ...start, name: ' ' })).toMatchObject({ errors: { name: expect.any(String) } })
  })

  it('counts a new repeat from the next due date on screen', () => {
    expect(changesTo(start, { ...start, repeat: 'weekly' })).toEqual({ patch: { repeat: 'weekly', dueDate: '2026-02-01' } })
    expect(changesTo(start, { ...start, repeat: 'once' })).toEqual({ patch: { repeat: null, dueDate: '2026-02-01' } })
  })

  it('keeps a one-off bill a one-off', () => {
    const once = bill({ repeat: null })
    const fields = fieldsOfJob(once, world({ jobs: [once] }))
    expect(fields.repeat).toBe('once')
    expect(changesTo(fields, { ...fields, name: 'New' })).toEqual({ patch: { name: 'New' } })
  })

  it('reads an interest rate, and refuses what is not one', () => {
    const debt = (rate: string) => readJobFields(emptyJobFields({ name: 'Visa', kind: 'debt', accountId: 'v', rate }))
    expect(debt('22.99')).toMatchObject({ apr: 22.99 })
    expect(debt(' 7% ')).toMatchObject({ apr: 7 })
    expect(debt('')).toMatchObject({ apr: null })
    for (const typed of ['lots', '-3', '1000', '1.2345', '1,5']) expect(debt(typed), typed).toMatchObject({ errors: { rate: expect.any(String) } })
  })
})

it('names what is wrong when more is owed than there is and no job holds money', () => {
  const l = ledger({ accounts: [account('visa', 'card', usd(-500))], jobs: [job('rent')] })
  expect(freeMoneyTitle(l)).toBe("You're $500 short")
})

it('Home shows the jobs that need something, then the smallest, and at most six', () => {
  const jobs = [
    ...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => job(id, { target: usd(10) })),
    bill(),
    job('gone', { archived: true }),
  ].map((j, i) => ({ ...j, id: `${j.id}${i}` }))
  const l = world({ jobs, assignments: jobs.slice(0, 6).map((j, i) => assign(null, j.id, usd(i + 1))) })
  expect(homeTiles(l, TODAY).map((j) => j.id)).toEqual(['b6', 'a0', 'b1', 'c2', 'd3', 'e4'])
})

it('news of a part-saved change says why the rest was not', () => {
  expect(failedNews(new WriteError('partly_changed')).text).toMatch(/^Some of that was saved/)
})

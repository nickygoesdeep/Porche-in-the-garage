import { describe, expect, it } from 'vitest'
import { jobStanding } from '../../core/src/standing.js'
import type { Job, Ledger } from '../../core/src/types.js'
import { changesTo, emptyJobFields, fieldsOfJob, readJobFields } from '../../web/src/lib/jobFields.js'
import { billWords, jobWords } from '../../web/src/lib/jobWords.js'
import { freeMoneyTitle } from '../../web/src/lib/moneyBlocks.js'
import { homeJobs } from '../../web/src/lib/homeJobs.js'
import { latestPurchases } from '../../web/src/lib/latestPurchases.js'
import { failedNews } from '../../web/src/lib/saveNews.js'
import { withKeys } from '../../web/src/lib/suggestionKeys.js'
import { WriteError } from '../../data/writes.js'
import { account, assign, job, jobTxn, ledger, usd } from '../core/build.js'

const TODAY = '2026-01-20'
const world = (over: Partial<Ledger>) => ledger({ accounts: [account('checking', 'checking', usd(5000))], ...over })
const bill = (over: Partial<Job> = {}) => job('b', { kind: 'bill', target: usd(100), dueDate: '2026-02-01', repeat: 'monthly', ...over })
const say = (j: Job, over: Partial<Ledger> = {}) => jobWords(j, jobStanding(j, world({ jobs: [j], ...over }), TODAY), TODAY)
const sayBill = (j: Job, over: Partial<Ledger> = {}) => billWords(jobStanding(j, world({ jobs: [j], ...over }), TODAY))

describe("what a job's status says", () => {
  it('for bills', () => {
    expect(say(bill())).toEqual({ text: '$100 short, due Feb 1', tone: 'soon' })
    expect(say(bill(), { assignments: [assign(null, 'b', usd(100))] })).toEqual({ text: 'Ready for Feb 1', tone: 'good' })
    expect(say(bill({ dueDate: '2026-01-10' }))).toEqual({ text: 'Overdue since Jan 10, $100 short', tone: 'warning' })
    expect(say(bill({ target: null })).text).toBe('No amount yet, due Feb 1')
    expect(say(bill({ dueDate: null })).text).toBe('No due date yet')
    expect(sayBill(bill({ dueDate: '2026-01-10' }), { assignments: [assign(null, 'b', usd(100))] })).toEqual({ text: 'Overdue', tone: 'warning' })
    expect(sayBill(bill())).toEqual({ text: '$100 short', tone: 'soon' })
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

it('does not say jobs hold more than they do', () => {
  const l = ledger({
    accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-1500))],
    jobs: [job('trip', { kind: 'goal' })],
    assignments: [assign(null, 'trip', usd(100))],
  })
  expect(freeMoneyTitle(l)).toBe("You're $600 short")
})

it('two suggestions for one job have keys of their own, and the others keep theirs when one goes', () => {
  const s = (toJobId: string, amount: number) => ({ fromJobId: null, toJobId, amount, freeUsed: amount, reason: '', why: '' })
  const keys = (list: ReturnType<typeof s>[]) => withKeys(list).map(({ key }) => key)
  const all = [s('phone', 1), s('groceries', 2), s('rent', 3), s('groceries', 4)]
  expect(new Set(keys(all)).size).toBe(4)
  expect(keys(all.slice(1))).toEqual(keys(all).slice(1))
})

describe('the jobs on Home', () => {
  const due = (id: string, dueDate: string) => job(id, { kind: 'bill', target: usd(100), dueDate, repeat: 'monthly' })
  const spent = [jobTxn('checking', 'dining', usd(-38)), jobTxn('checking', 'gone', usd(-50))]
  const jobs = [
    job('dining'), job('gone', { archived: true }), due('water', '2026-01-10'), due('rent', '2026-02-01'),
    due('phone', '2026-01-25'), due('power', '2026-02-10'), due('gas', '2026-02-12'),
  ]
  const ids = (list: Job[]) => list.map((j) => j.id)

  it('on a phone are the overspent ones, largest first, then three late or short bills by date', () => {
    const { attention, nextBills } = homeJobs(world({ jobs, txns: spent }), TODAY)
    expect(ids(attention)).toEqual(['gone', 'dining', 'water', 'phone', 'rent'])
    expect(nextBills).toEqual([])
  })

  it('on a phone are the next bills when nothing needs attention, and none without bills', () => {
    const funded = [due('rent', '2026-02-01'), due('phone', '2026-01-25')]
    const l = world({ jobs: [...funded, job('dining')], assignments: funded.map((j) => assign(null, j.id, usd(100))) })
    expect(homeJobs(l, TODAY)).toMatchObject({ attention: [], nextBills: [{ id: 'phone' }, { id: 'rent' }] })
    expect(homeJobs(world({ jobs: [job('dining')] }), TODAY)).toMatchObject({ attention: [], nextBills: [] })
  })

  it('on a desktop are all of up to eight, and an archived one that is overspent', () => {
    const { wide, isPart } = homeJobs(world({ jobs, txns: spent }), TODAY)
    expect([ids(wide), isPart]).toEqual([['gas', 'phone', 'power', 'rent', 'water', 'dining', 'gone'], false])
    const eight = Array.from({ length: 8 }, (_, i) => job(`s${i}`))
    expect(homeJobs(world({ jobs: [...eight, job('old', { archived: true })] }), TODAY).isPart).toBe(false)
    expect(homeJobs(world({ jobs: [...eight, job('s8')] }), TODAY).isPart).toBe(true)
  })

  it('from nine are the overspent, the overdue and the next three bills, short or ready', () => {
    const nine = [...jobs, due('insurance', '2026-01-22'), job('fun'), job('gifts')]
    const l = world({ jobs: nine, txns: spent, assignments: [assign(null, 'insurance', usd(100))] })
    expect(ids(homeJobs(l, TODAY).wide)).toEqual(['gone', 'dining', 'water', 'insurance', 'phone', 'rent'])
  })

  it('from nine are filled up to six with the smallest, which the map hides', () => {
    const many = [...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => job(id, { target: usd(10) })), bill(), job('gone', { archived: true })]
      .map((j, i) => ({ ...j, id: `${j.id}${i}` }))
    const l = world({ jobs: many, assignments: many.slice(0, 8).map((j, i) => assign(null, j.id, usd(i + 1))) })
    expect(ids(homeJobs(l, TODAY).wide)).toEqual(['b8', 'a0', 'b1', 'c2', 'd3', 'e4'])
  })
})

it('the latest purchases are the newest five, without money in, transfers or adjustments', () => {
  const l = world({
    txns: [
      ...Array.from({ length: 6 }, (_, i) => jobTxn('checking', null, usd(-1), { id: `p${i}`, date: `2026-01-0${i + 2}` })),
      jobTxn('checking', null, usd(9), { id: 'pay', date: '2026-01-19' }),
      jobTxn('checking', null, usd(-9), { id: 'moved', date: '2026-01-19', transferId: 't' }),
      jobTxn('checking', null, usd(-9), { id: 'fixed', date: '2026-01-19', adjustment: true }),
    ],
  })
  expect(latestPurchases(l).map((t) => t.id)).toEqual(['p5', 'p4', 'p3', 'p2', 'p1'])
})

it('news of a part-saved change says why the rest was not', () => {
  const missing = new WriteError('not_found', 'P0001')
  const partly = missing.afterOthers()
  expect(partly.message).toBe("Only part of that was saved. Something in the rest couldn't be found. It may have been deleted.")
  expect(failedNews(partly).text).toBe("Only part of your last change was saved. Something in the rest couldn't be found. It may have been deleted. Check what's there now.")
  expect(failedNews(missing).text).toMatch(/^Your last change wasn't saved/)
  // "Nothing was done" would be untrue of the part that was.
  const changed = new WriteError('figures_changed').afterOthers()
  expect(changed.message).toContain('Only part of that was saved')
  expect(changed.message).not.toContain('nothing was done')
  for (const code of ['cancelled', 'failed'] as const) {
    expect(new WriteError(code).afterOthers().message).toContain('Only part of that was saved')
    expect(new WriteError(code).afterOthers().message).not.toContain('Nothing was saved')
  }
  // The rest may have been saved too, so "only part" would be a guess.
  const unsure = new WriteError('unconfirmed').afterOthers()
  for (const text of [unsure.message, failedNews(unsure).text]) {
    expect(text).toMatch(/^The first part .*was saved\. We couldn't confirm the rest\./)
    expect(text).not.toMatch(/only part/i)
  }
})

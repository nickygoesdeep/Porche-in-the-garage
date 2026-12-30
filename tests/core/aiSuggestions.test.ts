import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { inOrder, readChanges, workOut, workOutAll, type Change, type Writes } from '../../core/src/aiSuggestions.js'
import { changeJob, type JobPatch } from '../../core/src/changeJob.js'
import { withEdit, withNew } from '../../core/src/changes.js'
import { addDays } from '../../core/src/dates.js'
import { editBill } from '../../core/src/editBill.js'
import { accountBalance, afterMove, jobAvailable, summary } from '../../core/src/ledger.js'
import { MOST_CENTS } from '../../core/src/limits.js'
import type { Job, Ledger, Repeat, Txn } from '../../core/src/types.js'
import { account, assign, job, jobTxn, ledger, transfer, txn, usd } from './build.js'

const TODAY = '2026-03-10'
const NEW = 'suggestion-1'
const context = { today: TODAY, suggestionId: NEW, hasOpenPromise: false, waitingJobs: new Map<string, string>() }
const TIRES = new Map([['tires', 'Tires']])

/** Checking at $1,000, less what is given here to jobs. */
const books = (over: Partial<Ledger> = {}) =>
  ledger({ accounts: [account('checking', 'checking', usd(1000))], jobs: [job('Rent', { kind: 'bill' }), job('Dining')], ...over })

type Of<T extends Change['type']> = Extract<Change, { type: T }>
const buy = (over: Partial<Of<'add_transaction'>> = {}): Change =>
  ({ type: 'add_transaction', accountId: 'checking', date: '2026-03-01', amount: -1250, description: 'CORNER CAFE', jobId: 'Dining', inStart: false, ...over })
const move = (fromJobId: string | null, toJobId: string | null, amount: number): Change => ({ type: 'move', fromJobId, toJobId, amount })
const add = (over: Partial<Of<'add_job'>> = {}): Change =>
  ({ type: 'add_job', name: 'Tires', kind: 'goal', target: usd(600), dueDate: '2027-06-01', repeat: null, accountId: null, ...over })
const promise = (over: Partial<Of<'promise'>> = {}): Change => ({ type: 'promise', kind: 'limit', targetId: 'Dining', amount: usd(40), text: null, ...over })

const run = (l: Ledger, changes: Change[], over: Partial<typeof context> = {}) => workOut(changes, l, { ...context, ...over })
const problem = (l: Ledger, change: Change, over: Partial<typeof context> = {}) => {
  const { problems } = run(l, [change], over)
  expect(problems.map((p) => p.index)).toEqual(problems.length ? [0] : [])
  return problems[0]?.text ?? null
}

/** A change as the database keeps it: every field it knows, null when it wasn't sent. */
const EMPTY = Object.fromEntries(
  ['account_id', 'transaction_id', 'job_id', 'from_job_id', 'to_job_id', 'date', 'due_date', 'amount', 'target', 'in_start', 'kind', 'repeat', 'name', 'description', 'text', 'fields', 'splits'].map((f) => [f, null]),
)
const stored = (type: string, over: object) => ({ ...EMPTY, type, ...over })
const PURCHASE = { account_id: 'a', date: '2026-02-28', amount: -1250, description: 'Cafe' }

describe('reading what is stored', () => {
  it.each<[object, Change]>([
    [
      stored('add_transaction', { ...PURCHASE, job_id: 'j', in_start: true }),
      { type: 'add_transaction', accountId: 'a', date: '2026-02-28', amount: -1250, description: 'Cafe', jobId: 'j', inStart: true },
    ],
    [stored('add_transaction', PURCHASE), { type: 'add_transaction', accountId: 'a', date: '2026-02-28', amount: -1250, description: 'Cafe', jobId: null, inStart: null }],
    [
      stored('give_jobs', { transaction_id: 't', splits: [{ job_id: 'j', amount: -1000 }, { job_id: null, amount: -250 }] }),
      { type: 'give_jobs', txnId: 't', splits: [{ jobId: 'j', amount: -1000 }, { jobId: null, amount: -250 }] },
    ],
    [
      stored('add_job', { name: 'Tires', kind: 'goal', target: 60000, due_date: '2027-06-01' }),
      { type: 'add_job', name: 'Tires', kind: 'goal', target: 60000, dueDate: '2027-06-01', repeat: null, accountId: null },
    ],
    [stored('add_job', { name: 'Visa', kind: 'debt', account_id: 'a' }), { type: 'add_job', name: 'Visa', kind: 'debt', target: null, dueDate: null, repeat: null, accountId: 'a' }],
    // Only what `fields` names is changed: a target that is null there is taken away, and one that isn't named stays.
    [stored('change_job', { job_id: 'j', fields: ['target', 'repeat'], repeat: 'weekly' }), { type: 'change_job', jobId: 'j', patch: { target: null, repeat: 'weekly' } }],
    [stored('change_job', { job_id: 'j', fields: ['name', 'due_date'], name: 'Gym', due_date: '2026-04-01' }), { type: 'change_job', jobId: 'j', patch: { name: 'Gym', dueDate: '2026-04-01' } }],
    [stored('move', { to_job_id: 'j', amount: 5000 }), { type: 'move', fromJobId: null, toJobId: 'j', amount: 5000 }],
    [stored('promise', { kind: 'pay_debt', account_id: 'a', amount: 5000 }), { type: 'promise', kind: 'pay_debt', targetId: 'a', amount: 5000, text: null }],
    [stored('promise', { kind: 'save', job_id: 'j', amount: 5000 }), { type: 'promise', kind: 'save', targetId: 'j', amount: 5000, text: null }],
    [stored('promise', { kind: 'own_words', text: 'Cook at home' }), { type: 'promise', kind: 'own_words', targetId: null, amount: null, text: 'Cook at home' }],
  ])('%j', (row, change) => {
    expect(readChanges([row])).toEqual([change])
  })

  it.each<[string, unknown]>([
    ['nothing', null],
    ['no value', undefined],
    ['an empty list', []],
    ['words', 'move'],
    ['an object', {}],
    ['a list of odd things', [null]],
    ['a list of no value', [undefined]],
    ['a list in a list', [[]]],
    ['a type from a later version', [stored('statement', {})]],
    ['a date that does not exist', [stored('add_transaction', { ...PURCHASE, date: '2026-02-30' })]],
    ['a date with a time', [stored('add_transaction', { ...PURCHASE, date: '2026-02-28T10:00:00Z' })]],
    ['a date too far off', [stored('add_transaction', { ...PURCHASE, date: '2200-01-02' })]],
    ['an amount of 0', [stored('add_transaction', { ...PURCHASE, amount: 0 })]],
    ['part of a cent', [stored('add_transaction', { ...PURCHASE, amount: 1.5 })]],
    ['an amount in words', [stored('add_transaction', { ...PURCHASE, amount: '-1250' })]],
    ['too much', [stored('add_transaction', { ...PURCHASE, amount: MOST_CENTS + 1 })]],
    ['no account', [stored('add_transaction', { ...PURCHASE, account_id: null })]],
    ['a blank description', [stored('add_transaction', { ...PURCHASE, description: ' ' })]],
    ['no purchase', [stored('give_jobs', { splits: [{ job_id: 'j', amount: -1 }] })]],
    ['no parts', [stored('give_jobs', { transaction_id: 't' })]],
    ['an empty list of parts', [stored('give_jobs', { transaction_id: 't', splits: [] })]],
    ['a part with no amount', [stored('give_jobs', { transaction_id: 't', splits: [{ job_id: 'j', amount: null }] })]],
    ['a part of 0', [stored('give_jobs', { transaction_id: 't', splits: [{ job_id: 'j', amount: 0 }] })]],
    ['a part that is nothing', [stored('give_jobs', { transaction_id: 't', splits: [null] })]],
    ['a job with no name', [stored('add_job', { kind: 'goal' })]],
    ['a kind from a later version', [stored('add_job', { name: 'Tires', kind: 'wish' })]],
    ['a repeat from a later version', [stored('add_job', { name: 'Gym', kind: 'bill', repeat: 'daily' })]],
    ['a target below zero', [stored('add_job', { name: 'Tires', kind: 'goal', target: -1 })]],
    ['a debt with no account', [stored('add_job', { name: 'Visa', kind: 'debt' })]],
    ['a change to nothing', [stored('change_job', { job_id: 'j' })]],
    ['a change to a field of no field', [stored('change_job', { job_id: 'j', fields: [] })]],
    ['a change to what is for people only', [stored('change_job', { job_id: 'j', fields: ['archived'], archived: true })]],
    ['a name taken away', [stored('change_job', { job_id: 'j', fields: ['name'] })]],
    ['a move of less than nothing', [stored('move', { to_job_id: 'j', amount: -5000 })]],
    ['a promise about nothing', [stored('promise', { kind: 'save', amount: 5000 })]],
    ['a promise of no amount', [stored('promise', { kind: 'save', job_id: 'j' })]],
    ['a promise with no words', [stored('promise', { kind: 'own_words' })]],
    ['two new jobs', [stored('add_job', { name: 'Tires', kind: 'goal' }), stored('add_job', { name: 'Trip', kind: 'goal' })]],
    ['two changes to one job', [stored('change_job', { job_id: 'j', fields: ['target'], target: 500 }), stored('change_job', { job_id: 'j', fields: ['name'], name: 'Gym' })]],
    ['jobs for one purchase twice', ['j', 'k'].map((job_id) => stored('give_jobs', { transaction_id: 't', splits: [{ job_id, amount: -1 }] }))],
    ['one good and one bad', [stored('move', { to_job_id: 'j', amount: 5000 }), stored('move', { to_job_id: 'j' })]],
  ])('gives null for %s', (_, content) => {
    expect(readChanges(content)).toBeNull()
  })

  it('takes changes to several jobs, and jobs for several purchases', () => {
    expect(readChanges(['j', 'k'].map((job_id) => stored('change_job', { job_id, fields: ['target'], target: 500 })))).toHaveLength(2)
    expect(readChanges(['t', 'u'].map((transaction_id) => stored('give_jobs', { transaction_id, splits: [{ job_id: 'j', amount: -1 }] })))).toHaveLength(2)
  })

  it("tidies an AI's words, and keeps the gaps a shop is told by", () => {
    const [bought, added, changed, promised] = [
      stored('add_transaction', { ...PURCHASE, description: ' OAK\u200B SHOP\u202E  AUSTIN TX\n' }),
      stored('add_job', { name: `Ti\u200Bres\n\u202E  now${'\u0301'.repeat(9)}`, kind: 'goal' }),
      stored('change_job', { job_id: 'j', fields: ['name'], name: 'Gym\u0000\tclub ' }),
      stored('promise', { kind: 'own_words', text: 'Cook\r\n  at\u2028home' }),
    ].map((row) => readChanges([row])?.[0])
    expect(bought).toMatchObject({ description: 'OAK SHOP   AUSTIN TX' })
    expect(added).toMatchObject({ name: 'Tires now\u0301\u0301'.normalize('NFC') })
    expect(changed).toMatchObject({ patch: { name: 'Gym club' } })
    expect(promised).toMatchObject({ text: 'Cook at home' })
    expect(run(books({ accounts: [account('a', 'checking', usd(1000))] }), [bought!]).writes.transactions).toMatchObject([{ description: 'OAK SHOP AUSTIN TX', merchant: 'Oak Shop' }])
  })

  it.each([
    ['a description', stored('add_transaction', { ...PURCHASE, description: '\u200B\u202E\n' })],
    ['the name of a new job', stored('add_job', { name: '\u200B', kind: 'goal' })],
    ['a new name', stored('change_job', { job_id: 'j', fields: ['name'], name: ' \u2060\u0007' })],
    ['a promise', stored('promise', { kind: 'own_words', text: '\uFEFF' })],
    ['a name that the database lets through', stored('add_job', { name: '\u{1D173}', kind: 'goal' })],
  ])('gives null when nothing is left of %s', (_, row) => {
    expect(readChanges([row])).toBeNull()
  })

  it('measures a text as it is shown, which can be longer than what was sent', () => {
    // One character that is two once it is tidied.
    const sent = (most: number, twice: number) => '\u0958'.repeat(twice) + 'a'.repeat(most - 2 * twice)
    const rows: [number, (text: string) => object][] = [
      [100, (name) => stored('add_job', { name, kind: 'goal' })],
      [100, (name) => stored('change_job', { job_id: 'j', fields: ['name'], name })],
      [1_000, (description) => stored('add_transaction', { ...PURCHASE, description })],
      [500, (text) => stored('promise', { kind: 'own_words', text })],
    ]
    for (const [most, row] of rows) {
      expect(readChanges([row(sent(most, 10))]), String(most)).not.toBeNull()
      expect(readChanges([row(`${sent(most, 10)}a`)]), String(most)).toBeNull()
    }
  })

  it('never throws, whatever it is given', () => {
    const types = fc.constantFrom('add_transaction', 'give_jobs', 'add_job', 'change_job', 'move', 'promise')
    const value = fc.oneof(fc.jsonValue(), fc.constantFrom('goal', 'own_words', '2026-13-45', ['name'], [null]))
    const row = fc.tuple(types, fc.dictionary(fc.constantFrom(...Object.keys(EMPTY)), value)).map(([type, over]) => stored(type, over))
    fc.assert(fc.property(fc.oneof(fc.jsonValue(), fc.array(row)), (content) => void readChanges(content)), { seed: 20261229, numRuns: 2000 })
  })
})

describe('what approving does to the figures', () => {
  it('a purchase from a job with nothing in it comes out of the free money', () => {
    const w = run(books(), [buy()])
    expect(w).toMatchObject({
      problems: [],
      freeMoney: { from: 100000, to: 98750 },
      balances: [{ accountId: 'checking', from: 100000, to: 98750 }],
      jobs: [{ jobId: 'Dining', from: 0, to: -1250 }],
      payTold: null,
    })
  })

  it('a purchase from a job with enough in it leaves the free money alone', () => {
    const w = run(books({ assignments: [assign(null, 'Dining', usd(20))] }), [buy()])
    expect(w.freeMoney).toEqual({ from: 98000, to: 98000 })
    expect(w.jobs).toEqual([{ jobId: 'Dining', from: 2000, to: 750 }])
  })

  it.each([['2026-01-01', true], ['2025-12-31', false]])('one that the starting balance had already changes nothing: %s', (date, inStart) => {
    const w = run(books(), [buy({ date, inStart, jobId: null })])
    expect(w).toMatchObject({ problems: [], freeMoney: { from: 100000, to: 100000 }, balances: [], jobs: [] })
    expect(w.writes.transactions).toMatchObject([{ counted: false }])
  })

  it('one on the first day that the starting balance did not have counts', () => {
    const w = run(books(), [buy({ date: '2026-01-01' })])
    expect(w.balances).toEqual([{ accountId: 'checking', from: 100000, to: 98750 }])
    expect(w.writes.transactions).toMatchObject([{ counted: true }])
  })

  it('a move takes from the free money', () => {
    const w = run(books(), [move(null, 'Rent', 5000)])
    expect(w).toMatchObject({ freeMoney: { from: 100000, to: 95000 }, balances: [], jobs: [{ jobId: 'Rent', from: 0, to: 5000 }] })
  })

  it('a purchase that doesn’t say whether the starting balance had it is judged by its date, where that is enough', () => {
    expect(run(books(), [buy({ inStart: null })])).toMatchObject({ problems: [], freeMoney: { to: 98750 }, writes: { transactions: [{ counted: true }] } })
    expect(run(books(), [buy({ inStart: null, jobId: null, date: '2025-12-31' })])).toMatchObject({ problems: [], balances: [], writes: { transactions: [{ counted: false }] } })
  })

  it('money can be taken back out of a closed job', () => {
    const l = books({ jobs: [job('Rent', { archived: true })], assignments: [assign(null, 'Rent', 5000)] })
    expect(run(l, [move('Rent', null, 5000)])).toMatchObject({ problems: [], freeMoney: { from: 95000, to: 100000 } })
  })

  it('a new job can have money from the same suggestion, even when the money is listed first', () => {
    const w = run(books(), [move(null, NEW, 15000), add()], { waitingJobs: new Map([[NEW, 'Tires']]) })
    expect(w).toMatchObject({ problems: [], freeMoney: { from: 100000, to: 85000 }, jobs: [{ jobId: NEW, from: 0, to: 15000 }] })
    expect(w.after.jobs.at(-1)).toEqual(job(NEW, { name: 'Tires', kind: 'goal', target: usd(600), dueDate: '2027-06-01' }))
  })

  it('a promise to pay a card says all that must be paid, new charges first', () => {
    const card = account('visa', 'card', usd(-500), usd(500))
    const l = books({ accounts: [account('checking', 'checking', usd(1000)), card], txns: [jobTxn('visa', 'Dining', usd(-35))] })
    const w = run(l, [promise({ kind: 'pay_debt', targetId: 'visa', amount: usd(200) })])
    expect(w).toMatchObject({ problems: [], payTold: 23500 })
    expect(w.writes.promise).toEqual({
      kind: 'pay_debt', account_id: 'visa', job_id: null, amount: 20000, text: '$200 to visa', pay_told: 23500, made_on: TODAY,
    })
    expect(run(l, [promise()]).payTold).toBeNull()
  })
})

describe('what is wrong', () => {
  const visa = (over = {}) => ({ ...account('visa', 'card', usd(-500), usd(500)), ...over })
  const withCard = (over: Partial<Ledger> = {}, card = visa()) => books({ accounts: [account('checking', 'checking', usd(1000)), card], ...over })
  const closed = books({ jobs: [job('Dining', { archived: true })] })
  const debt = add({ name: 'Visa', kind: 'debt', target: null, dueDate: null, accountId: 'visa' })
  const give = (txnId: string, ...splits: [string | null, number][]): Change => ({ type: 'give_jobs', txnId, splits: splits.map(([jobId, amount]) => ({ jobId, amount })) })
  const spent = (over: Partial<Txn> = {}) => txn('checking', -1250, { id: 't', ...over })

  it('nothing, for each of those that the tests below break', () => {
    for (const change of [buy(), debt, move(null, 'Rent', 1), promise(), give('t', ['Dining', -1250])]) {
      expect(problem(withCard({ txns: [spent()] }), change)).toBeNull()
    }
  })

  it('an account that is closed or gone', () => {
    const l = books({ accounts: [{ ...account('checking', 'checking', 0), archived: true }] })
    expect(problem(l, buy())).toBe('That account is closed.')
    expect(problem(books(), buy({ accountId: 'gone' }))).toBe('That account is gone.')
    expect(problem(withCard({}, visa({ archived: true })), debt)).toBe('That account is closed.')
    expect(problem(books(), debt)).toBe('That account is gone.')
  })

  it.each<[string, Change]>([
    ['a purchase', buy()],
    ['a purchase already there', give('t', ['Dining', -1250])],
    ['a move', move(null, 'Dining', 100)],
    ['a change to it', { type: 'change_job', jobId: 'Dining', patch: { target: 5000 } }],
  ])('a job that is closed, gone or still waiting, for %s', (_, change) => {
    const txns = [spent()]
    expect(problem({ ...closed, txns }, change)).toBe('That job is closed. Choose another.')
    expect(problem(books({ jobs: [], txns }), change)).toBe('That job is gone. Choose another.')
    expect(problem(books({ jobs: [], txns }), change, { waitingJobs: new Map([['Dining', 'Dining out']]) })).toBe('Approve the new job "Dining out" first.')
  })

  it('a purchase can keep a closed job that it has already', () => {
    const l = { ...closed, txns: [spent({ splits: [{ jobId: 'Dining', amount: -1250 }] })] }
    expect(problem(l, give('t', ['Dining', -1000], [null, -250]))).toBeNull()
  })

  it('money from a job that is gone', () => {
    expect(problem(books(), move('gone', 'Rent', 100))).toBe('That job is gone. Choose another.')
  })

  it('money for a job that is still waiting is worked out as if it were there and empty', () => {
    const l = books({ assignments: [assign(null, 'Rent', 5000)] })
    const w = run(l, [move(null, 'tires', 15000), move(null, 'tires', 5000)], { waitingJobs: TIRES })
    expect(w.problems).toEqual([0, 1].map((index) => ({ index, text: 'Approve the new job "Tires" first.' })))
    expect(w.jobs).toEqual([{ jobId: 'tires', from: 0, to: 20000 }])
    expect(run(l, [move(null, 'tires', 15000)], { waitingJobs: TIRES }).freeMoney).toEqual({ from: 95000, to: 80000 })
    // There is nothing in it to take out.
    expect(run(l, [move('tires', null, 15000)], { waitingJobs: TIRES })).toMatchObject({
      problems: [{ text: 'Approve the new job "Tires" first.' }], freeMoney: { from: 95000, to: 95000 },
    })
  })

  it('a job that was added since the list of waiting ones was loaded is there', () => {
    expect(problem(books({ jobs: [job('tires')] }), move(null, 'tires', 100), { waitingJobs: TIRES })).toBeNull()
  })

  it('more than there is to move', () => {
    const l = books({ assignments: [assign(null, 'Rent', 5000)] })
    expect(problem(l, move(null, 'Dining', 95001))).toBe('There is only $950 to move.')
    expect(problem(l, move(null, 'Dining', 95000))).toBeNull()
    expect(problem(l, move('Rent', 'Dining', 5001))).toBe('There is only $50 to move.')
    // Each on what the last one left.
    expect(run(l, [move(null, 'Dining', 60000), move(null, 'Dining', 60000)]).problems).toEqual([{ index: 1, text: 'There is only $350 to move.' }])
  })

  it('more than there is, for a job that is still waiting too', () => {
    const w = run(books(), [move(null, 'tires', 100001)], { waitingJobs: TIRES })
    expect(w.problems).toEqual([{ index: 0, text: 'Approve the new job "Tires" first.' }, { index: 0, text: 'There is only $1,000 to move.' }])
    expect(w.freeMoney.to).toBe(100000)
  })

  it('money for its own new job says nothing more when that job is what is wrong', () => {
    const w = run(books(), [move(null, NEW, 100), add({ repeat: 'weekly' }), move(null, 'gone', 100)])
    expect(w.problems).toEqual([{ index: 1, text: "That doesn't fit this kind of job." }, { index: 2, text: 'That job is gone. Choose another.' }])
    expect(w.writes).toMatchObject({ jobs: [], moves: [] })
    // Without the job in the list, the money has nowhere to go.
    expect(problem(books(), move(null, NEW, 100))).toBe('That job is gone. Choose another.')
  })

  it('a move to where the money is', () => {
    for (const end of [null, 'Rent']) {
      const l = books({ assignments: [assign(null, 'Rent', 5000)] })
      expect(problem(l, move(end, end, 100))).toBe('Choose two different places for the money.')
    }
  })

  it('a purchase that is gone, or parts that do not add up to it', () => {
    const l = books({ txns: [spent()] })
    expect(problem(books(), give('t', ['Dining', -1250]))).toBe('That purchase is gone.')
    const parts = 'The parts no longer add up to that purchase.'
    expect(problem(l, give('t', ['Dining', -1000], [null, -200]))).toBe(parts)
    // It adds up, but one part runs the other way.
    expect(problem(l, give('t', ['Dining', -1350], [null, 100]))).toBe(parts)
  })

  it('a second promise', () => {
    const text = 'You already have a promise for this week.'
    expect(problem(books(), promise(), { hasOpenPromise: true })).toBe(text)
    const both = run(books(), [promise(), promise({ kind: 'own_words', targetId: null, amount: null, text: 'Cook' })])
    expect(both.problems).toEqual([{ index: 1, text }])
    expect(both.writes.promise).toMatchObject({ kind: 'limit' })
  })

  it('a card that has a job already', () => {
    for (const archived of [false, true]) {
      expect(problem(withCard({ jobs: [job('old', { kind: 'debt', accountId: 'visa', archived })] }), debt)).toBe('That card or loan has a job already.')
    }
  })

  it('a card that is paid off', () => {
    expect(problem(withCard({}, visa({ startCarriedDebt: 0 })), debt)).toBe('There is nothing left to pay on that.')
  })

  it('a date in the future', () => {
    expect(problem(books(), buy({ date: '2026-03-11' }))).toBe('That date is in the future.')
    expect(problem(books(), buy({ date: TODAY }))).toBeNull()
  })

  it('a purchase on the first day that does not say whether the starting balance had it', () => {
    expect(problem(books(), buy({ date: '2026-01-01', inStart: null }))).toBe('Say whether the starting balance already includes this.')
  })

  it('a bill moved so early that what was paid falls before every date there is', () => {
    const paid = books({ jobs: [job('Rent', { kind: 'bill', target: 5000, dueDate: '2026-02-05', repeat: 'monthly', paidThrough: '2026-02-05' })] })
    const due = (dueDate: string): Change => ({ type: 'change_job', jobId: 'Rent', patch: { dueDate } })
    expect(problem(paid, due('1900-01-01'))).toBe("That doesn't fit this kind of job.")
    expect(problem(paid, due('1900-01-02'))).toBeNull()
  })

  it("a purchase that can't have a job", () => {
    const text = "That purchase can't have a job."
    const l = withCard({}, account('visa', 'loan', usd(-500)))
    expect(problem(l, buy({ date: '2025-12-31' }))).toBe(text)
    expect(problem(l, buy({ accountId: 'visa' }))).toBe(text)
    expect(problem(l, buy({ accountId: 'visa', jobId: null }))).toBeNull()
    const [out] = transfer('checking', 'visa', 1250)
    for (const t of [spent({ counted: false }), { ...out!, id: 't' }, spent({ accountId: 'visa' }), spent({ adjustment: true })]) {
      expect(problem({ ...l, txns: [t] }, give('t', ['Dining', -1250]))).toBe(text)
    }
  })

  it('money in with a job', () => {
    const text = "Money in can't have a job."
    expect(problem(books(), buy({ amount: 1250 }))).toBe(text)
    expect(problem(books(), buy({ amount: 1250, jobId: null }))).toBeNull()
    expect(problem(books({ txns: [txn('checking', 1250, { id: 't' })] }), give('t', ['Dining', 1250]))).toBe(text)
  })

  it.each<[string, Change]>([
    ['a goal that repeats', add({ repeat: 'monthly' })],
    ['spending with a date', add({ kind: 'spending' })],
    ['a debt with an amount', { ...debt, target: 100 } as Change],
    ['a goal for an account', add({ accountId: 'visa' })],
    ['a debt for checking', { ...debt, accountId: 'checking' } as Change],
    ['a date for a spending job', { type: 'change_job', jobId: 'Dining', patch: { dueDate: '2026-04-01' } }],
    ['a repeat for a spending job', { type: 'change_job', jobId: 'Dining', patch: { repeat: 'weekly' } }],
    ['an amount for a debt job', { type: 'change_job', jobId: 'Owed', patch: { target: 100 } }],
  ])("what doesn't fit the kind of job: %s", (_, change) => {
    expect(problem(withCard({ jobs: [job('Dining'), job('Owed', { kind: 'debt' })] }), change)).toBe("That doesn't fit this kind of job.")
  })

  it("a promise that can't be made any more", () => {
    const text = "You can't make that promise any more."
    for (const change of [promise({ targetId: 'gone' }), promise({ kind: 'save' }), promise({ kind: 'pay_debt', targetId: 'checking' })]) {
      expect(problem(withCard(), change)).toBe(text)
    }
    expect(problem(closed, promise())).toBe(text)
    expect(problem(books(), promise({ targetId: 'tires' }), { waitingJobs: TIRES })).toBe('Approve the new job "Tires" first.')
  })

  it('a promise to pay more than is owed', () => {
    const pay = (amount: number) => promise({ kind: 'pay_debt', targetId: 'visa', amount })
    expect(problem(withCard(), pay(50001))).toBe('That is more than is owed.')
    expect(problem(withCard(), pay(50000))).toBeNull()
  })

  it("a part that was edited into something that can't be saved", () => {
    for (const change of [move(null, 'Rent', 0), move(null, 'Rent', -100), move(null, 'Rent', Number.NaN), add({ name: ' ' }), buy({ date: '' })]) {
      const w = run(books(), [change])
      expect(w.problems).toEqual([{ index: 0, text: "Some of those details aren't valid." }])
      expect(w.after).toEqual(books())
    }
  })

  it('leaves the others in place, and is found by its place in the list', () => {
    const w = run(books(), [move(null, 'Rent', 5000), move(null, 'gone', 1), buy({ accountId: 'gone' }), buy()])
    expect(w.problems).toEqual([{ index: 1, text: 'That job is gone. Choose another.' }, { index: 2, text: 'That account is gone.' }])
    expect(w.freeMoney.to).toBe(93750)
    expect(w.writes).toMatchObject({ transactions: [{ account_id: 'checking' }], moves: [{ amount: 5000 }] })
  })
})

describe('what is sent to be saved', () => {
  const l = books({ txns: [txn('checking', usd(-30), { id: 't', confirmed: false })], assignments: [assign(null, 'Rent', 5000)] })

  it('a purchase added by approval is not checked, and one given its job is', () => {
    const w = run(l, [
      buy({ description: ' SQ *CORNER   CAFE #12 ' }),
      { type: 'give_jobs', txnId: 't', splits: [{ jobId: 'Dining', amount: -2000 }, { jobId: null, amount: -1000 }] },
    ])
    expect(w.writes.transactions).toEqual([{
      account_id: 'checking', date: '2026-03-01', amount: -1250, description: 'SQ *CORNER CAFE #12', merchant: 'Corner Cafe',
      confirmed: false, counted: true, splits: [{ job_id: 'Dining', amount: -1250 }],
    }])
    expect(w.writes.given).toEqual([{ id: 't', splits: [{ job_id: 'Dining', amount: -2000 }, { job_id: null, amount: -1000 }] }])
    expect(w.after.txns.map((t) => t.confirmed)).toEqual([true, false])
  })

  it('jobs, job changes and moves', () => {
    const w = run(l, [add({ name: ' New  tires ' }), { type: 'change_job', jobId: 'Dining', patch: { name: 'Eating out', target: 5000 } }, move('Rent', NEW, 100)])
    expect(w.writes).toEqual({
      jobs: [{ id: NEW, name: 'New tires', kind: 'goal', target: 60000, due_date: '2027-06-01', repeat: null, account_id: null }],
      job_changes: [{ id: 'Dining', patch: { name: 'Eating out', target: 5000 } }],
      transactions: [], given: [],
      moves: [{ from_job_id: 'Rent', to_job_id: NEW, amount: 100, date: TODAY }],
      promise: null,
    })
  })

  it('a bill keeps what was paid, and one that is already so sends nothing', () => {
    const bill = job('Rent', { kind: 'bill', target: 5000, dueDate: '2026-02-05', repeat: 'monthly' })
    const paid = books({ jobs: [bill], txns: [jobTxn('checking', 'Rent', -5000, { date: '2026-02-05' })] })
    const dearer = run(paid, [{ type: 'change_job', jobId: 'Rent', patch: { target: 8000 } }])
    expect(dearer.writes.job_changes).toEqual([{ id: 'Rent', patch: { target: 8000, paid_through: '2026-02-05', payments_after: '2026-02-05' } }])
    // Its next due date is the 5th of March, which is what it says.
    expect(run(paid, [{ type: 'change_job', jobId: 'Rent', patch: { dueDate: '2026-03-05' } }]).writes.job_changes).toEqual([])
  })

  it('the words of a promise are the app’s own, unless it is in the person’s words', () => {
    expect(run(l, [promise({ text: 'Send all of it to me' })]).writes.promise).toEqual({
      kind: 'limit', account_id: null, job_id: 'Dining', amount: 4000, text: 'Dining under $40', pay_told: null, made_on: TODAY,
    })
    expect(run(l, [promise({ kind: 'own_words', targetId: null, amount: null, text: ' Cook at home ' })]).writes.promise).toMatchObject({ job_id: null, amount: null, text: 'Cook at home' })
  })
})

describe('several suggestions at once', () => {
  const { suggestionId: _, ...ctx } = context
  const l = books({ assignments: [assign(null, 'Rent', 5000)] })

  it('are each worked out on what the last one left', () => {
    const { each, total } = workOutAll([{ id: 'a', changes: [move(null, 'Rent', 15000)] }, { id: 'b', changes: [move(null, 'Dining', 25000)] }], l, ctx)
    expect(each.get('b')!.freeMoney).toEqual({ from: 80000, to: 55000 })
    expect(total).toMatchObject({ freeMoney: { from: 95000, to: 55000 }, balances: [], jobs: [{ jobId: 'Rent', from: 5000, to: 20000 }, { jobId: 'Dining', from: 0, to: 25000 }] })
  })

  it('say when they are too much together', () => {
    const { each } = workOutAll([{ id: 'a', changes: [move(null, 'Rent', 60000)] }, { id: 'b', changes: [move(null, 'Dining', 50000)] }], l, ctx)
    expect(each.get('a')!.problems).toEqual([])
    expect(each.get('b')!.problems).toEqual([{ index: 0, text: 'There is only $350 to move.' }])
  })

  it('money for a new job is fine after the job, and only then', () => {
    const waiting = { ...ctx, waitingJobs: TIRES }
    const job_ = { id: 'tires', changes: [add(), move(null, 'tires', 1000)] }
    const [b, c] = ['b', 'c'].map((id) => ({ id, changes: [move(null, 'tires', 15000)] }))
    const good = workOutAll([job_, b!, c!], l, waiting)
    expect([...good.each.values()].flatMap((w) => w.problems)).toEqual([])
    expect(good.total.jobs).toEqual([{ jobId: 'tires', from: 0, to: 31000 }])
    const without = workOutAll([b!, c!], l, waiting)
    expect([...without.each.values()].map((w) => w.problems.length)).toEqual([1, 1])
    // The map belongs to the caller.
    expect(TIRES.size).toBe(1)
  })

  it('money for a new job that can’t be added still waits', () => {
    const bad = { id: 'tires', changes: [add({ repeat: 'weekly' as const })] }
    const { each } = workOutAll([bad, { id: 'b', changes: [move(null, 'tires', 100)] }], l, { ...ctx, waitingJobs: TIRES })
    expect(each.get('b')!.problems).toEqual([{ index: 0, text: 'Approve the new job "Tires" first.' }])
  })

  it('money for a new job still waits when something else is wrong with the job’s suggestion', () => {
    const tires = { id: 'tires', changes: [add(), move(null, 'gone', 100)] }
    const { each } = workOutAll([tires, { id: 'b', changes: [move(null, 'tires', 100)] }], l, { ...ctx, waitingJobs: TIRES })
    expect(each.get('b')!.problems).toEqual([{ index: 0, text: 'Approve the new job "Tires" first.' }])
  })

  it('leave out one that can’t be approved, in the ones after it and in the total', () => {
    const blocked = { id: 'a', changes: [move(null, 'Rent', 60000), move(null, 'gone', 100)] }
    const { each, total } = workOutAll([blocked, { id: 'b', changes: [move(null, 'Dining', 50000)] }], l, ctx)
    expect(each.get('a')!.freeMoney).toEqual({ from: 95000, to: 35000 })
    expect(each.get('b')).toMatchObject({ problems: [], freeMoney: { from: 95000, to: 45000 } })
    expect(total).toMatchObject({ freeMoney: { from: 95000, to: 45000 }, jobs: [{ jobId: 'Dining' }] })
    // Nor does its promise stand in the way of another.
    const promises = workOutAll([{ id: 'a', changes: [promise(), buy({ accountId: 'gone' })] }, { id: 'b', changes: [promise()] }], l, ctx)
    expect(promises.each.get('b')!.problems).toEqual([])
  })

  it('make one promise at most', () => {
    const { each } = workOutAll([{ id: 'a', changes: [promise()] }, { id: 'b', changes: [promise()] }], l, ctx)
    expect([...each.values()].map((w) => w.problems.length)).toEqual([0, 1])
  })
})

describe('the order to approve them in', () => {
  const one = (id: string, day: number, type: string, over: object) => ({ id, createdAt: `2026-03-0${day}T10:00:00Z`, content: [stored(type, over)] })

  it('puts a new job before the move that needs it, even when the move is older', () => {
    const older = one('move', 1, 'move', { to_job_id: 'tires', amount: 100 })
    const newer = one('tires', 2, 'add_job', { name: 'Tires', kind: 'goal' })
    expect(inOrder([older, newer]).map((s) => s.id)).toEqual(['tires', 'move'])
  })

  it('goes by kind, then oldest first, and leaves what it can’t read for last', () => {
    const all = [
      { id: 'odd', createdAt: '2026-03-01T09:00:00Z', content: null },
      one('promise', 1, 'promise', { kind: 'own_words', text: 'Cook' }),
      one('move', 2, 'move', { to_job_id: 'j', amount: 1 }),
      one('given', 3, 'give_jobs', { transaction_id: 't', splits: [{ job_id: null, amount: -1 }] }),
      one('bought later', 5, 'add_transaction', PURCHASE),
      one('bought', 4, 'add_transaction', PURCHASE),
      one('change', 6, 'change_job', { job_id: 'j', fields: ['target'] }),
      one('job', 7, 'add_job', { name: 'Tires', kind: 'goal' }),
    ]
    expect(inOrder(all).map((s) => s.id)).toEqual(['job', 'change', 'bought', 'bought later', 'given', 'move', 'promise', 'odd'])
  })
})

const RUNS = { seed: 20261229, numRuns: 200 }
const dayArb = fc.integer({ min: -20, max: 68 }).map((days) => addDays('2026-01-01', days))
const repeatArb = fc.option(fc.constantFrom<Repeat>('weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'))

it('a bill change is worked out just as by hand', () => {
  const pays = fc.array(fc.record({ date: dayArb, amount: fc.constantFrom(1000, 2500, 5000) }), { maxLength: 6 })
  const patch = fc.record({ name: fc.constantFrom('Gym', 'Rent'), target: fc.constantFrom(2500, 5000, null), dueDate: fc.option(dayArb), repeat: repeatArb }, { requiredKeys: [] })
  fc.assert(
    fc.property(fc.option(dayArb), repeatArb, fc.option(dayArb), pays, patch, (dueDate, repeat, paidThrough, paid, wanted: JobPatch) => {
      const bill: Job = job('b', { kind: 'bill', target: 5000, dueDate, repeat, paidThrough })
      const l = ledger({ jobs: [bill], txns: paid.map((p) => jobTxn('checking', 'b', -p.amount, { date: p.date })) })
      const { name, ...schedule } = wanted
      expect(changeJob(bill, l, wanted, TODAY)).toEqual({ ...editBill(bill, l, schedule, TODAY), ...(name !== undefined && { name }) })
    }),
    RUNS,
  )
})

/** Does what the database will be asked to do, in its order. */
function save(w: Writes, l: Ledger): Ledger {
  const rows = (list: object[]) => list as Record<string, any>[]
  const parts = (r: Record<string, any>) => r.splits.map((s: Record<string, any>) => ({ jobId: s.job_id, amount: s.amount }))
  let now = l
  for (const r of rows(w.jobs)) {
    now = { ...now, jobs: [...now.jobs, job(r.id, { name: r.name, kind: r.kind, target: r.target, dueDate: r.due_date, repeat: r.repeat, accountId: r.account_id })] }
  }
  const field = { due_date: 'dueDate', paid_through: 'paidThrough', payments_after: 'paymentsAfter' } as Record<string, string>
  for (const r of rows(w.job_changes)) {
    const patch = Object.fromEntries(Object.entries(r.patch).map(([key, value]) => [field[key] ?? key, value]))
    now = { ...now, jobs: now.jobs.map((j) => (j.id === r.id ? { ...j, ...patch } : j)) }
  }
  for (const r of rows(w.transactions)) {
    const { account_id: accountId, splits: _, ...rest } = r
    now = withNew(now, { ...rest, accountId, splits: parts(r) } as Parameters<typeof withNew>[1])
  }
  for (const r of rows(w.given)) now = withEdit(now, r.id, { splits: parts(r), confirmed: true })
  for (const r of rows(w.moves)) now = afterMove(now, { fromJobId: r.from_job_id, toJobId: r.to_job_id, amount: r.amount }, r.date)
  return now
}
/** Without the ids that the database makes. */
const plain = (l: Ledger) => ({ ...l, txns: l.txns.map(({ id: _, ...t }) => t), assignments: l.assignments.map(({ id: _, ...a }) => a) })

it('what is saved gives the ledger and the figures that were shown', () => {
  const accountArb = fc.constantFrom('checking', 'visa', 'loan')
  const jobArb = fc.constantFrom('Rent', 'Dining', NEW)
  const cents = fc.integer({ min: 1, max: 40000 })
  const target = fc.option(cents)
  const changeArb: fc.Arbitrary<Change> = fc.oneof(
    fc.record({
      type: fc.constant('add_transaction' as const), accountId: accountArb, date: dayArb, amount: fc.oneof(cents, cents.map((c) => -c)),
      description: fc.constantFrom('CAFE', 'Shop 12'), jobId: fc.option(jobArb), inStart: fc.option(fc.boolean()),
    }),
    fc.record({ type: fc.constant('give_jobs' as const), txnId: fc.constantFrom('t1', 't2', 't3'), splits: fc.tuple(jobArb, fc.option(jobArb), fc.integer({ min: 1, max: 999 })).map(([a, b, part]) => [{ jobId: a, amount: -part }, { jobId: b, amount: part - 1000 }]) }),
    fc.record({ type: fc.constant('change_job' as const), jobId: jobArb, patch: fc.record({ name: fc.constantFrom('A', 'B'), target }) }),
    fc.record({ type: fc.constant('change_job' as const), jobId: fc.constant('Rent'), patch: fc.record({ dueDate: fc.option(dayArb), repeat: repeatArb }) }),
    fc.record({ type: fc.constant('move' as const), fromJobId: fc.option(jobArb), toJobId: fc.option(jobArb), amount: cents }),
  )
  const newJob = fc.constantFrom(add({ dueDate: null }), add({ kind: 'debt', target: null, dueDate: null, accountId: 'visa' }))
  const start = fc.array(fc.record({ accountId: accountArb, jobId: fc.option(fc.constantFrom('Rent', 'Dining')), amount: cents, date: dayArb }), { maxLength: 8 })
  const seen = { good: 0, bad: 0 }

  fc.assert(
    fc.property(start, fc.array(changeArb, { maxLength: 8 }), newJob, (rows, some, added) => {
      const l = books({
        accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-300), usd(200)), account('loan', 'loan', usd(-900))],
        jobs: [job('Rent', { kind: 'bill', target: 5000, dueDate: '2026-01-05', repeat: 'monthly' }), job('Dining')],
        txns: [
          ...['t1', 't2', 't3'].map((id) => txn('checking', -1000, { id, confirmed: false })),
          ...rows.map((r) => jobTxn(r.accountId, r.accountId === 'loan' ? null : r.jobId, -r.amount, { date: r.date, counted: r.date > '2026-01-01' })),
        ],
        assignments: [assign(null, 'Rent', 6000), assign(null, 'Dining', 3000)],
      })
      const changes = [...some, added]
      const w = run(l, changes)
      const bad = new Set(w.problems.map((p) => p.index))
      seen.bad += bad.size
      seen.good += changes.length - bad.size

      expect(plain(save(w.writes, l))).toEqual(plain(w.after))
      expect(summary(w.after).noJobYet).toBe(w.freeMoney.to)
      expect(summary(l).noJobYet).toBe(w.freeMoney.from)
      for (const { id } of l.accounts) {
        const [from, to] = [accountBalance(l, id), accountBalance(w.after, id)]
        expect(w.balances.find((b) => b.accountId === id)).toEqual(from === to ? undefined : { accountId: id, from, to })
      }
      for (const { id } of w.after.jobs) {
        const [from, to] = [jobAvailable(l, id), jobAvailable(w.after, id)]
        expect(w.jobs.find((j) => j.jobId === id)).toEqual(from === to ? undefined : { jobId: id, from, to })
      }
      // The ones with a problem did nothing: the rest come to the same without them.
      const isLost = (c: Change) => bad.has(some.length) && JSON.stringify(c).includes(NEW)
      const rest = run(l, changes.filter((c, i) => !bad.has(i) && !isLost(c)))
      expect(rest.problems).toEqual([])
      expect(rest.writes).toEqual(w.writes)
    }),
    RUNS,
  )
  expect(Math.min(seen.good, seen.bad)).toBeGreaterThan(200)
})

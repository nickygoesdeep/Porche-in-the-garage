import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CsvMap, DraftTxn } from '../../core/src/csv.js'
import { loadMark } from '../../data/checkins.js'
import { parseCsv } from '../../core/src/csv.js'
import { accountBalance, canAssign, jobAvailable, summary } from '../../core/src/ledger.js'
import { billStatus } from '../../core/src/shortfall.js'
import type { Cents, Ledger, Txn } from '../../core/src/types.js'
import { loadLedger } from '../../data/loadLedger.js'
import { loadConflicts, undoCall } from '../../data/undo.js'
import {
  addTxns, assignMoney, finishCheckin, importTxns, markBillPaid, markBillUnpaid, removeTransfer, saveSplits, saveTransfer,
  undoImport, updateJob, updateTxn, WriteError, type FinishCheckin, type NewTxn, type WriteErrorCode,
} from '../../data/writes.js'
import { addJob, addTxn, assign, DAY, daysAgo, insert, refused, seed, TODAY, type World } from './fixtures.js'
import { removeJob } from '../../data/jobs.js'
import { createDb, type Caller, type Row, type Sql, type TestDb } from './harness.js'

let db: TestDb
let w: World
let me: SupabaseClient
let editor: Caller
let ai: SupabaseClient
const mine = <T>(run: (sql: Sql) => Promise<T>) => db.as(w.me, run)
const load = (): Promise<Ledger> => loadLedger(me)
const find = async (id: string): Promise<Txn | undefined> => (await load()).txns.find((t) => t.id === id)
const free = async (): Promise<Cents> => summary(await load()).noJobYet

const fails = async (call: Promise<unknown>, code: WriteErrorCode) => {
  const error = await call.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(WriteError)
  expect((error as WriteError).code).toBe(code)
}
const row = (over: Partial<NewTxn> = {}): NewTxn => ({
  accountId: w.checking,
  date: DAY,
  amount: -1_000,
  description: 'SQ *CORNER CAFE',
  merchant: 'Corner Cafe',
  ...over,
})
const addOne = async (over: Partial<NewTxn> = {}): Promise<string> => (await addTxns(me, [row(over)], randomUUID()))[0]!
/** The call id of the last thing an AI did. */
const lastCall = async (): Promise<string> =>
  (await mine((sql) => sql('select call_id from agent_actions order by id desc limit 1')))[0]!.call_id

beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  w = await seed(db)
  me = db.client(w.me)
  editor = await db.connect(w.me, 'edit')
  ai = db.client(editor)
})

describe('assignMoney', () => {
  it('makes one assignment for one key, and refuses the key with other details', async () => {
    const a = { fromJobId: null, toJobId: w.rent, amount: 5_000, date: DAY, key: 'k1' }
    const first = await assignMoney(me, a)
    expect(first).toMatchObject({ fromJobId: null, toJobId: w.rent, amount: 5_000, date: DAY })
    expect(await assignMoney(me, a)).toEqual(first)
    expect((await load()).assignments).toHaveLength(1)
    for (const change of [{ amount: 5_001 }, { toJobId: w.dining }, { fromJobId: w.dining }, { date: TODAY }]) {
      await fails(assignMoney(me, { ...a, ...change }), 'key_reused')
    }
    // Another user's key is their own.
    const other = await seed(db)
    await assignMoney(db.client(other.me), { ...a, toJobId: other.rent })
  })

  it('refuses more than is free, and amounts that are not whole cents above zero', async () => {
    const give = (amount: Cents) => assignMoney(me, { fromJobId: null, toJobId: w.rent, amount, date: DAY, key: randomUUID() })
    await fails(give(100_001), 'not_enough_money')
    for (const amount of [0, -1, 1.5, NaN]) await fails(give(amount), 'invalid')
    await give(100_000)
    await fails(give(1), 'not_enough_money')
  })
})

describe('addTxns', () => {
  it('adds rows with their splits, once per key', async () => {
    const rows = [
      row({ splits: [{ jobId: w.dining, amount: -600 }, { jobId: null, amount: -400 }], confirmed: true }),
      row({ accountId: w.visa, amount: 500, debtPortion: 200, splits: [{ jobId: w.dining, amount: 300 }, { jobId: null, amount: 200 }] }),
      row({ date: '2026-01-01', counted: true }),
    ]
    const ids = await addTxns(me, rows, 'k')
    expect(await addTxns(me, rows, 'k')).toEqual(ids)
    const l = await load()
    expect(l.txns).toHaveLength(3)
    expect(l.txns.find((t) => t.id === ids[0])).toMatchObject({ confirmed: true, merchant: 'Corner Cafe', description: 'SQ *CORNER CAFE' })
    expect(l.txns.find((t) => t.id === ids[1])).toMatchObject({ debtPortion: 200, confirmed: false })
    expect(l.txns.find((t) => t.id === ids[2])).toMatchObject({ counted: true, splits: [{ jobId: null, amount: -1_000 }] })
    expect(jobAvailable(l, w.dining)).toBe(-300)
    await fails(addTxns(me, [row({ amount: -999 })], 'k'), 'key_reused')
    // An edit made since doesn't stop a late retry from finding the first result.
    await updateTxn(me, ids[0]!, { merchant: 'Cafe' })
    expect(await addTxns(me, rows, 'k')).toEqual(ids)
  })

  it('adds none when one is wrong', async () => {
    await fails(addTxns(me, [row(), row({ splits: [{ jobId: null, amount: -1 }] })], 'k'), 'splits_do_not_match')
    await fails(addTxns(me, [row(), row({ amount: 10.5 })], 'k'), 'invalid')
    await fails(addTxns(me, [], 'k'), 'invalid')
    expect((await load()).txns).toEqual([])
  })
})

describe('updateTxn', () => {
  it('changes an amount and its splits together', async () => {
    const id = await addOne()
    await fails(updateTxn(me, id, { amount: -1_500 }), 'splits_do_not_match')
    await updateTxn(me, id, { amount: -1_500, date: '2026-01-07', splits: [{ jobId: w.dining, amount: -1_500 }], confirmed: true })
    expect(await find(id)).toMatchObject({
      amount: -1_500, date: '2026-01-07', splits: [{ jobId: w.dining, amount: -1_500 }], confirmed: true, merchant: 'Corner Cafe',
    })
    await updateTxn(me, id, { date: '2026-01-01', counted: true })
    expect(await find(id)).toMatchObject({ counted: true })
  })

  it('is for people, their own rows and known fields', async () => {
    const id = await addOne()
    await fails(updateTxn(ai, id, { merchant: 'x' }), 'not_allowed')
    await fails(updateTxn(me, randomUUID(), { merchant: 'x' }), 'not_found')
    await fails(updateTxn(me, id, { accountId: w.savings } as never), 'invalid')
  })
})

describe('saveSplits', () => {
  it('replaces the splits, and leaves them alone when nothing changes', async () => {
    const id = await addOne()
    const splits = [{ jobId: w.dining, amount: -400 }, { jobId: w.rent, amount: -600 }]
    await saveSplits(me, { txnId: id, splits, confirmed: true })
    const ids = () => mine((sql) => sql('select id from transaction_splits order by id'))
    const before = await ids()
    await saveSplits(me, { txnId: id, splits: splits.toReversed() })
    expect(await ids()).toEqual(before)
    expect((await find(id))!.confirmed).toBe(true)
    await fails(saveSplits(me, { txnId: id, splits: [] }), 'splits_do_not_match')
    await fails(saveSplits(me, { txnId: randomUUID(), splits }), 'not_found')
  })
})

describe('saveTransfer', () => {
  const payment = (over = {}) => ({
    fromAccountId: w.checking, toAccountId: w.visa, amount: 10_000, date: DAY, description: 'Card payment', key: 'k', ...over,
  })

  it('records a card payment, once per key, spending only the debt part from the debt job', async () => {
    await assignMoney(me, { fromJobId: null, toJobId: w.visaDebt, amount: 10_000, date: DAY, key: 'a' })
    const before = await free()
    const t = payment({ inDebtPortion: 10_000, splits: [{ jobId: w.visaDebt, amount: -10_000 }] })
    const id = await saveTransfer(me, t)
    expect(await saveTransfer(me, t)).toBe(id)
    const l = await load()
    expect(l.txns.map((r) => r.transferId)).toEqual([id, id])
    expect(summary(l).noJobYet).toBe(before)
    expect(jobAvailable(l, w.visaDebt)).toBe(0)
    await fails(saveTransfer(me, { ...t, amount: 9_000 }), 'key_reused')
    await fails(addTxns(me, [row()], 'k'), 'key_reused')
  })

  it('refuses one account, an amount of zero or less, and a job where nothing is spent', async () => {
    await fails(saveTransfer(me, payment({ toAccountId: w.checking })), 'invalid_transfer')
    for (const amount of [0, -5]) await fails(saveTransfer(me, payment({ amount })), 'invalid_transfer')
    await fails(saveTransfer(me, payment({ splits: [{ jobId: w.rent, amount: -10_000 }] })), 'job_not_allowed')
    expect((await load()).txns).toEqual([])
  })

  it('links two rows already there, and again without harm', async () => {
    const [outTxnId, inTxnId] = [await addOne({ amount: -5_000 }), await addOne({ accountId: w.savings, amount: 5_000 })]
    const id = await saveTransfer(me, { outTxnId, inTxnId })
    expect(await saveTransfer(me, { outTxnId, inTxnId })).toBe(id)
    expect(await find(inTxnId)).toMatchObject({ transferId: id, splits: [], confirmed: true })
    expect(await find(outTxnId)).toMatchObject({ transferId: id, splits: [{ jobId: null, amount: -5_000 }] })
    const third = await addOne({ accountId: w.amex, amount: 5_000 })
    await fails(saveTransfer(me, { outTxnId, inTxnId: third }), 'invalid_transfer')
    await fails(saveTransfer(me, { outTxnId: await addOne({ amount: -4_999 }), inTxnId: third }), 'invalid_transfer')
    await fails(saveTransfer(ai, { outTxnId: await addOne({ amount: -5_000 }), inTxnId: third }), 'not_allowed')
  })

  it('removes both rows, or keeps them as ordinary ones to confirm', async () => {
    const debt = { inDebtPortion: 10_000, splits: [{ jobId: w.visaDebt, amount: -10_000 }] }
    await removeTransfer(me, await saveTransfer(me, payment(debt)), { keepRows: false })
    expect((await load()).txns).toEqual([])
    const again = payment({ ...debt, key: 'k2' })
    const id = await saveTransfer(me, again)
    await removeTransfer(me, id, { keepRows: true })
    for (const t of (await load()).txns) {
      expect(t).toMatchObject({ transferId: null, debtPortion: 0, confirmed: false, splits: [{ jobId: null, amount: t.amount }] })
    }
    await fails(saveTransfer(me, again), 'changed_since')
    await fails(removeTransfer(me, id, { keepRows: true }), 'not_found')
  })
})

describe('importTxns', () => {
  const map: CsvMap = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: false }
  const file = (...lines: string[]): DraftTxn[] =>
    parseCsv(['Date,Description,Amount', ...lines].join('\n'), map, w.checking).rows
  const COFFEE = '01/05/2026,CORNER CAFE,-4.50'

  it('adds only what is new, with the merchant’s job, unconfirmed, and remembers the columns', async () => {
    await mine((sql) => insert(sql, 'merchant_rules', { merchant: 'Corner Cafe', job_id: w.dining }))
    await mine((sql) => insert(sql, 'merchant_rules', { merchant: 'Old Gym', job_id: w.rent }))
    await mine((sql) => sql('update jobs set archived = true where id = $1', [w.rent]))
    const first = file(COFFEE, COFFEE, '01/06/2026,OLD GYM,-30.00', '12/20/2025,PAYROLL,900.00')
    expect(first).toHaveLength(4)
    expect(await importTxns(me, w.checking, first, map, randomUUID())).toMatchObject({ added: 4 })
    const l = await load()
    const jobOf = (merchant: string) => l.txns.filter((t) => t.merchant === merchant).map((t) => t.splits)
    expect(jobOf('Corner Cafe')).toEqual([[{ jobId: w.dining, amount: -450 }], [{ jobId: w.dining, amount: -450 }]])
    expect(jobOf('Old Gym')).toEqual([[{ jobId: null, amount: -3_000 }]])
    expect(l.txns.every((t) => !t.confirmed)).toBe(true)
    expect(l.txns.find((t) => t.amount === 90_000)!.counted).toBe(false)

    expect(await importTxns(me, w.checking, first, map, randomUUID())).toMatchObject({ added: 0 })
    expect(await importTxns(me, w.checking, file(COFFEE, COFFEE, COFFEE), map, randomUUID())).toMatchObject({ added: 1 })
    const saved = await mine((sql) => sql('select csv_map from accounts where id = $1', [w.checking]))
    expect(saved[0]!.csv_map).toEqual(map)
  })

  it('takes a row of zero from a merchant with a rule', async () => {
    await mine((sql) => insert(sql, 'merchant_rules', { merchant: 'Corner Cafe', job_id: w.dining }))
    const zero = { ...file(COFFEE)[0]!, amount: 0 }
    expect(await importTxns(me, w.checking, [zero], map, randomUUID())).toMatchObject({ added: 1 })
  })

  it('adds nothing when it fails midway', async () => {
    const rows = file(COFFEE, '01/06/2026,BOOKS,-9.00')
    await fails(importTxns(me, w.checking, [...rows, { ...rows[0]!, fingerprint: 'x', date: '2026-02-30' }], map, randomUUID()), 'invalid')
    await fails(importTxns(me, w.checking, [...rows, { ...rows[0]!, fingerprint: null as never }], map, randomUUID()), 'invalid')
    await mine((sql) => sql('update accounts set archived = true where id = $1', [w.savings]))
    await fails(importTxns(me, w.savings, rows, map, randomUUID()), 'archived')
    await fails(importTxns(ai, w.checking, rows, map, randomUUID()), 'not_allowed')
    expect((await load()).txns).toEqual([])
    expect(await mine((sql) => sql('select 1 from import_batches'))).toEqual([])
    expect(await mine((sql) => sql('select 1 from accounts where csv_map is not null'))).toEqual([])
  })

  it('is undone whole, and gives a linked partner back as an ordinary row', async () => {
    const { batchId } = await importTxns(me, w.checking, file(COFFEE, '01/06/2026,TO SAVINGS,-50.00'), map, randomUUID())
    const kept = await addOne()
    const partner = await addOne({ accountId: w.savings, amount: 5_000 })
    const outTxnId = (await load()).txns.find((t) => t.amount === -5_000)!.id
    await saveTransfer(me, { outTxnId, inTxnId: partner })
    await undoImport(me, batchId)
    const l = await load()
    expect(l.txns.map((t) => t.id).toSorted()).toEqual([kept, partner].toSorted())
    expect(l.txns.find((t) => t.id === partner)).toMatchObject({
      transferId: null, confirmed: false, splits: [{ jobId: null, amount: 5_000 }],
    })
    await fails(undoImport(me, batchId), 'not_found')
    expect(await importTxns(me, w.checking, file(COFFEE), map, randomUUID())).toMatchObject({ added: 1 })
  })
})

describe('finishCheckin', () => {
  const finish = (over: Partial<FinishCheckin> = {}): FinishCheckin => ({
    dueDate: TODAY, finishedOn: TODAY, settled: null, next: null, key: 'k', ...over,
  })
  const next = () => ({ kind: 'save' as const, targetId: w.rent, amount: 500, text: '$5 to Rent', payTold: null })
  const promises = () => mine((sql) => sql('select * from promises order by made_at'))
  const openPromise = async (days: number): Promise<string> => {
    const made = await mine((sql) => insert(sql, 'promises', { kind: 'limit', job_id: w.dining, amount: 100, text: 'x', made_on: TODAY }))
    await db.owner(`update promises set made_on = made_on - $2::int, made_at = made_at - make_interval(days => $2::int) where id = $1`, [made.id, days])
    return made.id
  }

  it('records the unassigned money, settles the promise and saves the next, once', async () => {
    const promiseId = await openPromise(7)
    await mine((sql) => insert(sql, 'checkins', { due_date: TODAY, started_at: new Date().toISOString() }))
    const c = finish({ settled: { promiseId, result: 'missed', actual: 900, decidedBy: 'app', mark: await loadMark(me) }, next: next() })
    const done = await finishCheckin(me, c)
    expect(done).toMatchObject({ dueDate: TODAY, finishedOn: TODAY, unassignedAtFinish: 100_000 })
    expect(done.startedAt).not.toBeNull()
    expect(Date.parse(done.finishedAt!)).toBeGreaterThan(Date.now() - 60_000)
    expect(await finishCheckin(me, c)).toEqual(done)
    expect(await promises()).toMatchObject([
      { result: 'missed', actual: 900, decided_by: 'app' },
      { result: 'open', kind: 'save', job_id: w.rent, made_on: expect.anything() },
    ])
    await fails(finishCheckin(me, { ...c, next: null }), 'key_reused')
    await fails(finishCheckin(me, finish({ key: 'k2' })), 'already_finished')
  })

  it('lets the user overrule a miss, keeping the app’s number', async () => {
    const promiseId = await openPromise(7)
    await finishCheckin(me, finish({ settled: { promiseId, result: 'kept', actual: 900, decidedBy: 'user', mark: await loadMark(me) } }))
    expect(await promises()).toMatchObject([{ result: 'kept', actual: 900, decided_by: 'user' }])
  })

  it('leaves a promise under four days old open, and adds no other', async () => {
    const promiseId = await openPromise(3)
    const settled = { promiseId, result: 'kept' as const, actual: 0, decidedBy: 'app' as const, mark: '' }
    await fails(finishCheckin(me, finish({ settled })), 'too_soon')
    await fails(finishCheckin(me, finish({ next: next() })), 'promise_open')
    expect(await mine((sql) => sql('select 1 from checkins'))).toEqual([])
    await finishCheckin(me, finish())
    expect(await promises()).toMatchObject([{ id: promiseId, result: 'open' }])
  })

  it('saves nothing when any part fails, and is never for an AI', async () => {
    await fails(finishCheckin(me, finish({ next: { ...next(), targetId: randomUUID() } })), 'in_use')
    await fails(finishCheckin(me, finish({ settled: { promiseId: randomUUID(), result: 'kept', actual: 0, decidedBy: 'app', mark: '' } })), 'changed_since')
    await fails(finishCheckin(me, finish({ finishedOn: daysAgo(5) })), 'invalid')
    await fails(finishCheckin(ai, finish()), 'not_allowed')
    expect(await mine((sql) => sql('select 1 from checkins'))).toEqual([])
  })
})

describe('the AI log and undo', () => {
  /** Every row of the tables an AI can write. */
  const everything = () =>
    mine(async (sql) => {
      const rows: Record<string, Row[]> = {}
      for (const table of ['jobs', 'assignments', 'transactions', 'transaction_splits', 'promises']) {
        rows[table] = await sql(`select to_jsonb(t) as row from ${table} t order by id`)
      }
      return rows
    })

  it('records every write with before and after, under one call id', async () => {
    const [id] = await addTxns(ai, [row()], 'k')
    await updateTxn(me, id!, { confirmed: true })
    await saveSplits(ai, { txnId: id!, splits: [{ jobId: w.dining, amount: -1_000 }] })
    const log = await mine((sql) => sql('select * from agent_actions order by id'))
    expect(log.map((a) => [a.table_name, a.before === null, a.after === null])).toEqual([
      ['transactions', true, false],
      ['transaction_splits', true, false],
      ['transaction_splits', false, true],
      ['transactions', false, false],
      ['transaction_splits', true, false],
    ])
    expect(new Set(log.map((a) => a.call_id)).size).toBe(2)
    expect(new Set(log.slice(0, 2).map((a) => a.call_id)).size).toBe(1)
    expect(log[3]).toMatchObject({
      client_id: editor.client_id, client_name: 'Test AI', row_id: id, before: { confirmed: true }, after: { confirmed: false, amount: -1_000 },
    })
    await addOne()
    expect(await mine((sql) => sql('select 1 from agent_actions'))).toHaveLength(5)
  })

  it('puts everything back the way it was, for each kind of write', async () => {
    const id = await addOne({ splits: [{ jobId: w.rent, amount: -600 }, { jobId: null, amount: -400 }], confirmed: true })
    const writes: [string, () => Promise<unknown>][] = [
      ['transactions', () => addTxns(ai, [row(), row({ amount: 500 })], 'k')],
      ['splits', () => saveSplits(ai, { txnId: id, splits: [{ jobId: w.dining, amount: -1_000 }] })],
      ['money', () => assignMoney(ai, { fromJobId: null, toJobId: w.rent, amount: 700, date: DAY, key: 'a' })],
      ['a job', () => db.as(editor, (sql) => sql("update jobs set name = 'Renamed', target = 5 where id = $1", [w.rent]))],
      ['a promise', () => db.as(editor, (sql) => insert(sql, 'promises', { kind: 'own_words', text: 'x', made_on: TODAY }))],
      [
        'several tables at once',
        () =>
          db.as(editor, async (sql) => {
            const job = await addJob(sql, 'New')
            await assign(sql, null, job.id, 300)
            await addTxn(sql, w.checking, -200, {}, [[job.id, -200]])
            await sql('update jobs set name = $2 where id = $1', [job.id, 'Newer'])
          }),
      ],
    ]
    for (const [name, write] of writes) {
      const before = await everything()
      await write()
      expect(await everything(), name).not.toEqual(before)
      const call = await lastCall()
      await fails(undoCall(ai, call, []), 'not_allowed')
      await undoCall(me, call, [])
      expect(await everything(), name).toEqual(before)
      await undoCall(me, call, []) // A retry finds it done.
      expect(await everything(), name).toEqual(before)
    }
  })

  it('undoes covering an overspent job, back to the real figures', async () => {
    await assignMoney(me, { fromJobId: null, toJobId: w.rent, amount: 100_000, date: DAY, key: 'a' })
    await addOne({ amount: -3_800, splits: [{ jobId: w.dining, amount: -3_800 }] })
    await assignMoney(ai, { fromJobId: w.rent, toJobId: w.dining, amount: 3_800, date: DAY, key: 'b' })
    await undoCall(me, await lastCall(), [])
    expect(await free()).toBe(-3_800)
  })

  it('refuses when a row has changed since, and then changes nothing, but skips one that is gone', async () => {
    const [first] = await addTxns(ai, [row(), row()], 'k')
    const call = await lastCall()
    await updateTxn(me, first!, { merchant: 'Mine now' })
    const before = await everything()
    await fails(undoCall(me, call, []), 'changed_since')
    expect(await everything()).toEqual(before)

    await addTxns(ai, [row()], 'k2')
    const second = await lastCall()
    const { row_id } = (await mine((sql) => sql("select row_id from agent_actions where call_id = $1 and table_name = 'transactions'", [second])))[0]!
    await saveSplits(me, { txnId: row_id, splits: [{ jobId: w.rent, amount: -1_000 }] })
    await fails(undoCall(me, second, []), 'changed_since')
    // With the row deleted there is nothing left to ask about.
    await mine((sql) => sql('delete from transactions where id = $1', [row_id]))
    await undoCall(me, second, [])
    expect(await isUndone(second)).toBe(true)
    expect(await find(row_id)).toBeUndefined()
  })

  it('refuses while something else uses what it made, until the person says to keep it', async () => {
    const job = await db.as(editor, (sql) => addJob(sql, 'New'))
    const call = await lastCall()
    await assignMoney(me, { fromJobId: null, toJobId: job.id, amount: 5, date: DAY, key: 'a' })
    await fails(undoCall(me, call, []), 'changed_since')
    expect(await loadConflicts(me, call)).toMatchObject([{ table: 'jobs', id: job.id, canPutBack: false }])
    expect((await load()).jobs.some((j) => j.id === job.id)).toBe(true)
  })

  it('undoes the latest change first', async () => {
    const id = await addOne()
    const calls: string[] = []
    for (const jobId of [w.rent, w.dining]) {
      await saveSplits(ai, { txnId: id, splits: [{ jobId, amount: -1_000 }] })
      calls.push(await lastCall())
    }
    await fails(undoCall(me, calls[0]!, []), 'changed_since')
    await undoCall(me, calls[1]!, [])
    await undoCall(me, calls[0]!, [])
    expect((await find(id))!.splits).toEqual([{ jobId: null, amount: -1_000 }])
  })

  it('works whatever time zone and formats either side asked for', async () => {
    // A client picks its own time zone with a request header, so an AI could have made its log unreadable.
    const settings = [['timezone', 'Asia/Tokyo'], ['datestyle', 'German, DMY'], ['intervalstyle', 'iso_8601'], ['extra_float_digits', '-3'], ['bytea_output', 'escape']]
    const strange = async (sql: Sql) => {
      for (const [name, value] of settings) await sql('select set_config($1, $2, true)', [name, value])
    }
    const id = await addOne({ confirmed: true })
    const writes: [string, (sql: Sql) => Promise<unknown>][] = [
      ['transactions', (sql) => sql("select add_transactions($1, 'k')", [JSON.stringify([{ account_id: w.checking, date: DAY, amount: 500_000 }])])],
      ['an assignment', (sql) => sql(`select assign_money(null, $1, 700, '${DAY}', 'a')`, [w.rent])],
      ['a new job', (sql) => addJob(sql, 'New', { kind: 'bill', due_date: DAY })],
      ['a changed job', (sql) => sql("update jobs set name = 'Renamed' where id = $1", [w.rent])],
      ['a changed transaction', (sql) => sql("select save_splits($1, $2, null)", [id, JSON.stringify([{ job_id: w.rent, amount: -1_000 }])])],
      ['a promise', (sql) => insert(sql, 'promises', { kind: 'own_words', text: 'x', made_on: TODAY })],
    ]
    for (const [name, write] of writes) {
      for (const [aiStrange, meStrange] of [[true, false], [false, true]]) {
        const before = await everything()
        await db.as(editor, async (sql) => {
          if (aiStrange) await strange(sql)
          await write(sql)
        })
        const call = await lastCall()
        await mine(async (sql) => {
          if (meStrange) await strange(sql)
          await sql('select undo_agent_action($1)', [call])
        })
        expect(await everything(), name).toEqual(before)
      }
    }
  })

  it('gives an AI’s splits new ids, so a swapped split can be told apart and undone', async () => {
    const id = await addOne({ splits: [{ jobId: w.dining, amount: -1_000 }] })
    const before = await everything()
    await db.as(editor, async (sql) => {
      const [split] = await sql('delete from transaction_splits where transaction_id = $1 returning *', [id])
      await insert(sql, 'transaction_splits', { id: split!.id, transaction_id: id, job_id: w.rent, amount: -1_000 })
    })
    const ids = await mine((sql) => sql('select row_id from agent_actions'))
    expect(new Set(ids.map((r) => r.row_id)).size).toBe(2)
    await undoCall(me, await lastCall(), [])
    expect(await everything()).toEqual(before)
  })

  /** Writes a log entry only the owner could, to try what no caller can reach today. */
  const forge = (entry: Row) =>
    insert(db.owner, 'agent_actions', { user_id: w.me.sub, client_id: 'x', client_name: 'x', call_id: randomUUID(), ...entry })
  const isUndone = async (call: string) =>
    (await mine((sql) => sql('select bool_or(undone_at is not null) as undone from agent_actions where call_id = $1', [call])))[0]!.undone

  it('puts back a split that was replaced under the same id', async () => {
    const id = await addOne({ splits: [{ jobId: w.rent, amount: -1_000 }] })
    const [now] = await mine((sql) => sql('select to_jsonb(s) as row from transaction_splits s where transaction_id = $1', [id]))
    const was = { ...now!.row, job_id: w.dining }
    const first = await forge({ table_name: 'transaction_splits', row_id: was.id, before: was })
    await forge({ call_id: first.call_id, table_name: 'transaction_splits', row_id: was.id, after: now!.row })
    await undoCall(me, first.call_id, [])
    expect((await find(id))!.splits).toEqual([{ jobId: w.dining, amount: -1_000 }])
    expect(await isUndone(first.call_id)).toBe(true)
  })

  it('stops, and marks nothing, at anything it has no steps for', async () => {
    const row = async (table: string) => (await mine((sql) => sql(`select to_jsonb(t) as row from ${table} t limit 1`)))[0]!.row
    await mine((sql) => assign(sql, null, w.rent, 5))
    const account = await row('accounts')
    const money = await row('assignments')
    const entries: Row[] = [
      { table_name: 'accounts', row_id: account.id, after: account },
      { table_name: 'accounts', row_id: account.id, before: { ...account, name: 'x' }, after: account },
      { table_name: 'assignments', row_id: money.id, before: { ...money, amount: 1 }, after: money },
      { table_name: 'jobs', row_id: randomUUID(), before: await row('jobs') },
    ]
    for (const entry of entries) {
      const { call_id } = await forge(entry)
      const before = await everything()
      await fails(undoCall(me, call_id, []), 'cannot_undo')
      expect(await everything()).toEqual(before)
      expect(await isUndone(call_id)).toBe(false)
    }
  })

  it('stops when a step changes nothing', async () => {
    await db.as(editor, (sql) => assign(sql, null, w.rent, 700))
    const call = await lastCall()
    await db.owner("create function private.keep() returns trigger language plpgsql as 'begin return null; end'")
    await db.owner('create trigger z_keep before delete on assignments for each row execute function private.keep()')
    try {
      await fails(undoCall(me, call, []), 'cannot_undo')
      expect(await isUndone(call)).toBe(false)
    } finally {
      await db.owner('drop trigger z_keep on assignments')
      await db.owner('drop function private.keep()')
    }
  })

  it('refuses when the person has added a split since, even one of zero', async () => {
    const [id] = await addTxns(ai, [row()], 'k')
    const call = await lastCall()
    await mine((sql) => insert(sql, 'transaction_splits', { transaction_id: id, job_id: w.rent, amount: 0 }))
    const before = await everything()
    await fails(undoCall(me, call, []), 'changed_since')
    expect(await everything()).toEqual(before)
  })

  it('is only for the person whose log it is', async () => {
    await addTxns(ai, [row()], 'k')
    const other = await seed(db)
    await fails(undoCall(db.client(other.me), await lastCall(), []), 'not_found')
  })
})

describe('jobs', () => {
  const AT = { today: TODAY }
  const bill = (over: Row = {}) => mine((sql) => addJob(sql, 'Internet', { kind: 'bill', target: 5_000, due_date: '2026-01-10', repeat: 'monthly', ...over }))
  const pay = (jobId: string, date: string) => addOne({ date, amount: -5_000, splits: [{ jobId, amount: -5_000 }] })

  it('keeps paid due dates paid when a bill’s amount changes', async () => {
    const { id } = await bill()
    await pay(id, '2026-01-10')
    await pay(id, '2026-02-10')
    expect(await updateJob(me, id, { name: 'Fiber' }, AT)).toMatchObject({ paidThrough: null, paymentsAfter: null })
    const after = { target: 9_000, name: 'Fiber', dueDate: '2026-01-10', paidThrough: '2026-02-10', paymentsAfter: '2026-02-10' }
    expect(await updateJob(me, id, { target: 9_000 }, AT)).toMatchObject(after)
    expect(await updateJob(me, id, { target: 9_000 }, AT)).toMatchObject(after)
  })

  const nextDue = async (id: string) => {
    const l = await loadLedger(me)
    return billStatus(l.jobs.find((j) => j.id === id)!, l).nextDue
  }

  it('leaves the due date on screen unpaid when a bill’s schedule changes', async () => {
    for (const patch of [{ dueDate: '2026-02-20' }, { repeat: 'quarterly' as const }, { dueDate: '2026-02-10' }]) {
      const { id } = await bill()
      await pay(id, '2026-01-10')
      await pay(id, '2026-02-24')
      const due = 'dueDate' in patch ? patch.dueDate! : '2026-03-10'
      expect(await updateJob(me, id, patch, { ...AT, nextDue: '2026-03-10' })).toMatchObject({ dueDate: due, paymentsAfter: '2026-02-24' })
      expect(await nextDue(id)).toBe(due)
    }
  })

  it('refuses a new schedule decided from a next due date that has changed', async () => {
    const { id } = await bill()
    await pay(id, '2026-01-10')
    await fails(updateJob(me, id, { repeat: 'weekly', dueDate: '2026-01-10' }, { ...AT, nextDue: '2026-01-10' }), 'figures_changed')
    expect(await nextDue(id)).toBe('2026-02-10')
    // Nothing else depends on that date.
    expect(await updateJob(me, id, { name: 'Fiber', target: 6_000 }, { ...AT, nextDue: '2026-01-10' })).toMatchObject({ name: 'Fiber', target: 6_000 })
    await updateJob(me, id, { repeat: 'weekly', dueDate: '2026-02-10' }, { ...AT, nextDue: '2026-02-10' })
    expect(await nextDue(id)).toBe('2026-02-10')
  })

  /** Someone whose changes to jobs wait until `first` is done. Everything they read is from before it. */
  const heldBack = (first: () => Promise<unknown>) =>
    db.client(w.me, async (request) => {
      if (request.url.includes('/rpc/update_job')) await first()
    })

  it('refuses a bill change worked out from figures another one has since changed', async () => {
    const paid = async () => {
      const { id } = await bill({ target: null, repeat: null, due_date: null })
      await updateJob(me, id, { target: 5_000, dueDate: '2026-01-10', repeat: 'monthly' }, AT)
      await pay(id, '2026-01-10')
      return id
    }
    // Each is worked out from the bill as it was, and both arrive. Alone, either leaves February unpaid.
    const other = await paid()
    const slow = heldBack(() => updateJob(me, other, { dueDate: '2026-02-20' }, AT))
    await fails(updateJob(slow, other, { repeat: 'weekly' }, AT), 'figures_changed')
    expect(await nextDue(other)).toBe('2026-02-20')

    const marked = await paid()
    await fails(markBillPaid(heldBack(() => updateJob(me, marked, { dueDate: '2026-02-20' }, AT)), marked, '2026-02-10'), 'figures_changed')
    expect(await nextDue(marked)).toBe('2026-02-20')

    const unmarked = await paid()
    await markBillPaid(me, unmarked, '2026-02-10')
    await fails(markBillUnpaid(heldBack(() => markBillPaid(me, unmarked, '2026-03-10')), unmarked, '2026-02-10'), 'figures_changed')
    expect(await nextDue(unmarked)).toBe('2026-04-10')
  })

  it('goes on changing a name, whatever else has changed, and says when the job has gone', async () => {
    const { id } = await bill()
    const slow = heldBack(() => updateJob(me, id, { target: 7_000 }, AT))
    expect(await updateJob(slow, id, { name: 'Fiber' }, AT)).toMatchObject({ name: 'Fiber', target: 7_000 })
    await fails(updateJob(heldBack(() => removeJob(me, id)), id, { target: 1 }, AT), 'not_found')
  })

  it('undoes an AI’s change of schedule whole', async () => {
    const { id } = await bill()
    await pay(id, '2026-01-10')
    const before = await loadLedger(me)
    expect(await updateJob(ai, id, { repeat: 'weekly' }, AT)).toMatchObject({ repeat: 'weekly', paymentsAfter: '2026-01-10' })
    await undoCall(me, await lastCall(), [])
    expect(await loadLedger(me)).toEqual(before)
  })

  it('keeps the date payments are used up to for bills only', async () => {
    await refused(mine((sql) => addJob(sql, 'x', { kind: 'goal', payments_after: '2026-01-10' })), 'payments_after_only_on_bills')
    await refused(mine((sql) => addJob(sql, 'x', { kind: 'bill', payments_after: '1800-01-10' })), 'payments_after_check')
  })

  it('never moves paid through backwards', async () => {
    const { id } = await bill({ paid_through: '2026-05-10' })
    expect((await updateJob(me, id, { target: 1 }, AT)).paidThrough).toBe('2026-05-10')
  })

  it('marks a bill paid and unpaid by due date, so a retry changes nothing more', async () => {
    const { id } = await bill()
    await markBillPaid(me, id, '2026-01-10')
    expect((await markBillPaid(me, id, '2026-02-10')).paidThrough).toBe('2026-02-10')
    expect((await markBillPaid(me, id, '2026-01-10')).paidThrough).toBe('2026-02-10')
    expect((await markBillUnpaid(me, id, '2026-02-10')).paidThrough).toBe('2026-01-10')
    expect((await markBillUnpaid(me, id, '2026-02-10')).paidThrough).toBe('2026-01-10')
    expect((await markBillUnpaid(me, id, '2026-01-10')).paidThrough).toBeNull()
    await fails(markBillPaid(me, w.rent, '2026-01-10'), 'invalid')
  })

  it('lets an edit AI change a job, not a reader, and says so', async () => {
    const { id } = await bill()
    expect(await updateJob(ai, id, { target: 100 }, AT)).toMatchObject({ target: 100 })
    await fails(updateJob(db.client(await db.connect(w.me, 'read')), id, { target: 200 }, AT), 'not_allowed')
    await fails(updateJob(me, randomUUID(), { target: 1 }, AT), 'not_found')
    await fails(updateJob(me, id, { target: -1 }, AT), 'invalid')
  })
})

describe('write errors', () => {
  it('never carry amounts, descriptions or the database’s own words', async () => {
    // The database's message for this one quotes the whole row.
    const text = 'SECRET SHOP '.repeat(100)
    const direct = db.as(w.me, (sql) => addTxn(sql, w.checking, -123_456, { description: text }))
    await refused(direct, 'description_check')
    const error = (await addTxns(me, [row({ amount: -123_456, description: text })], 'k').catch((e: unknown) => e)) as WriteError
    expect(error).toMatchObject({ code: 'invalid', dbCode: '23514', message: "Some of those details aren't valid." })
    expect(error.cause).toBeUndefined()
    expect(JSON.stringify({ ...error, stack: error.stack })).not.toMatch(/SECRET|123.?456/)
  })

  it('are made for a lost connection too', async () => {
    const offline = { rpc: async () => ({ data: null, error: { code: '', message: 'TypeError: fetch failed' } }) }
    await fails(undoImport(offline as never, randomUUID()), 'failed')
  })
})

it('worked example: the database lets through what core allows', async () => {
  const l = await load()
  expect(canAssign(l, { fromJobId: null, toJobId: w.rent, amount: 100_000 })).toBe(true)
  await assignMoney(me, { fromJobId: null, toJobId: w.rent, amount: 100_000, date: DAY, key: 'k' })
  expect(accountBalance(await load(), w.checking)).toBe(100_000)
  expect(await free()).toBe(0)
})

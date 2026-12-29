import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { billStatus } from '../../core/src/shortfall.js'
import type { Split } from '../../core/src/types.js'
import { loadLedger } from '../../data/loadLedger.js'
import { addJob } from '../../data/jobs.js'
import { addPromise } from '../../data/promises.js'
import { settleWrite } from '../../data/settle.js'
import { undoCall } from '../../data/undo.js'
import {
  addTxns, assignMoney, correctBalance, deleteTxn, markBillPaid, proposeJobs, saveSplits, saveTransfer, updateJob, updateTxn, WriteError, type WriteErrorCode,
} from '../../data/writes.js'
import { addTxn, DAY, insert, seed, TODAY, type World } from './fixtures.js'
import { createDb, type Caller, type Row, type Sql, type TestDb } from './harness.js'

// What a connected AI's tools need from the database beyond what the app itself uses.

let db: TestDb
let w: World
let me: SupabaseClient
let editor: Caller
let ai: SupabaseClient
const mine = <T>(run: (sql: Sql) => Promise<T>) => db.as(w.me, run)
const fails = (call: Promise<unknown>, code: WriteErrorCode) =>
  expect(call).rejects.toSatisfy((e) => e instanceof WriteError && e.code === code)
const find = async (id: string) => (await loadLedger(me)).txns.find((t) => t.id === id)!
const lastCall = async (): Promise<string> => (await mine((sql) => sql('select call_id from agent_actions order by id desc limit 1')))[0]!.call_id

beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  w = await seed(db)
  me = db.client(w.me)
  editor = await db.connect(w.me, 'edit')
  ai = db.client(editor)
})

/** Two purchases with no job yet, already checked by the person. */
const twoRows = () =>
  mine(async (sql) => [
    (await addTxn(sql, w.checking, -1_000, { confirmed: true })).id as string,
    (await addTxn(sql, w.checking, -2_000, { confirmed: true })).id as string,
  ])
/** A key as the server makes them. */
const aiKey = (n: number) => `ai-${String(n).repeat(64)}`
const all = (jobId: string | null, amount: number): Split[] => [{ jobId, amount }]

describe('proposing jobs', () => {
  it('gives every row its job and puts it back to not checked, as one call the person can undo', async () => {
    const [a, b] = await twoRows()
    const before = [await find(a!), await find(b!)]
    await proposeJobs(ai, [
      { txn: before[0]!, splits: all(w.dining, -1_000) },
      { txn: before[1]!, splits: [...all(w.dining, -500), ...all(w.rent, -1_500)] },
    ])
    expect(await find(a!)).toMatchObject({ confirmed: false, splits: all(w.dining, -1_000) })
    expect(await find(b!)).toMatchObject({ confirmed: false })
    expect((await find(b!)).splits).toHaveLength(2)
    await undoCall(me, await lastCall(), [])
    expect([await find(a!), await find(b!)]).toEqual(before)
  })

  it('does all or none, and nothing when a row is no longer as it was seen', async () => {
    const [a, b] = await twoRows()
    const seen = [await find(a!), await find(b!)]
    await updateTxn(me, b!, { merchant: 'Renamed' })
    await fails(proposeJobs(ai, seen.map((txn) => ({ txn, splits: all(w.dining, txn.amount) }))), 'changed_since')
    await fails(proposeJobs(ai, [{ txn: seen[0]!, splits: all(w.dining, -999) }]), 'splits_do_not_match')
    expect(await find(a!)).toEqual(seen[0])
  })

  it('refuses rows it was not told the state of, an empty list and a list that is too long', async () => {
    const [a] = await twoRows()
    const row = `[{"id": "${a}", "splits": [{"job_id": "${w.dining}", "amount": -1000}]}]`
    const run = (rows: string, seen: string | null) => db.as(editor, (sql) => sql('select propose_jobs($1, $2)', [rows, seen]))
    for (const [rows, seen] of [[row, '[]'], [row, null], ['[]', '[]'], ['{}', '[]'], [`[${Array(101).fill('{}').join()}]`, '[]']] as const) {
      await expect(run(rows, seen), `${rows.slice(0, 20)} ${seen}`).rejects.toThrow('invalid')
    }
  })

  it('leaves another person’s rows alone', async () => {
    const [a] = await twoRows()
    const txn = await find(a!)
    const other = await seed(db)
    await fails(proposeJobs(db.client(await db.connect(other.me, 'edit')), [{ txn, splits: all(other.dining, -1_000) }]), 'not_found')
  })
})

describe('when an AI is cut down to looking in the middle of a call', () => {
  afterEach(() => db.owner('drop trigger if exists z_cut on transaction_splits'))

  it.each(['save_splits', 'propose_jobs'])('%s never reports success', async (fn) => {
    const [a] = await twoRows()
    const txn = await find(a!)
    await db.owner(`create or replace function private.test_cut() returns trigger language plpgsql security definer as $$
      begin update public.agent_grants set access = 'read' where client_id = tg_argv[0]; return null; end $$`)
    await db.owner(`create trigger z_cut after insert on transaction_splits for each statement execute function private.test_cut('${editor.client_id}')`)
    const splits = all(w.dining, -1_000)
    await fails(fn === 'save_splits' ? saveSplits(ai, { txnId: a!, splits, confirmed: false }) : proposeJobs(ai, [{ txn, splits }]), 'not_allowed')
    expect(await find(a!)).toEqual(txn)
  })
})

describe('a key an AI used', () => {
  const row = (amount = -500) => ({ accountId: w.checking, date: DAY, amount, description: 'Sample', merchant: 'Sample' })
  const writes: [string, (key: string) => Promise<unknown>][] = [
    ['transactions', (key) => addTxns(ai, [row(), row(-600)], key)],
    ['a job', (key) => addJob(ai, { name: 'New', kind: 'goal', target: null, dueDate: null, repeat: null, accountId: null }, key)],
    ['money', (key) => assignMoney(ai, { fromJobId: null, toJobId: w.rent, amount: 5, date: DAY, key })],
    ['a promise', (key) => addPromise(ai, { kind: 'own_words', targetId: null, amount: null, text: 'Cook at home', madeOn: TODAY }, key)],
  ]
  it.each(writes)('adds nothing again once the person has undone %s', async (_what, write) => {
    await write(aiKey(1))
    await undoCall(me, await lastCall(), [])
    const before = await loadLedger(me)
    await fails(write(aiKey(1)), 'cancelled')
    expect(await loadLedger(me)).toEqual(before)
    expect(await mine((sql) => sql('select 1 from promises'))).toEqual([])
    await write(aiKey(2))
  })

  it('adds nothing again once the person has deleted some or all of the rows', async () => {
    const ids = await addTxns(ai, [row(), row(-600)], aiKey(1))
    await deleteTxn(me, await find(ids[0]!))
    expect(await addTxns(ai, [row(), row(-600)], aiKey(1))).toEqual([ids[1]])
    await deleteTxn(me, await find(ids[1]!))
    await fails(addTxns(ai, [row(), row(-600)], aiKey(1)), 'key_reused')
    expect((await loadLedger(me)).txns).toEqual([])
  })

  it('leaves the keys of the app itself as they were', async () => {
    const [id] = await addTxns(me, [row()], 'mine')
    await deleteTxn(me, await find(id!))
    expect(await mine((sql) => sql('select key from settled_keys'))).toEqual([])
    expect(await settleWrite(me, 'mine')).toBe('cancelled')
  })

  /** Written straight to a table, where an AI can choose any key up to 250 characters. */
  const direct: [string, (sql: Sql, key: string) => Promise<Row>][] = [
    ['transactions', (sql, key) => addTxn(sql, w.checking, -5, { key })],
    ['jobs', (sql, key) => insert(sql, 'jobs', { name: 'New', kind: 'goal', key })],
    ['assignments', (sql, key) => insert(sql, 'assignments', { to_job_id: w.rent, amount: 5, date: DAY, key })],
    ['promises', (sql, key) => insert(sql, 'promises', { kind: 'own_words', text: 'Cook at home', made_on: TODAY, key })],
  ]
  const LONG = { 'of its own': `ai-${'x'.repeat(240)}`, 'that starts like the server’s': `${aiKey(1)}#${'1'.repeat(180)}` }
  it.each(direct.flatMap(([table, add]) => Object.entries(LONG).map(([what, key]) => [table, what, key, add] as const)))(
    'never stops a row in %s with a long key %s from being undone or deleted', async (table, _what, key, add) => {
      const count = async () => (await mine((sql) => sql(`select 1 from ${table} where key = $1`, [key]))).length
      await db.as(editor, (sql) => add(sql, key))
      expect(await count()).toBe(1)
      await undoCall(me, await lastCall(), [])
      expect(await count()).toBe(0)
      const { id } = await db.as(editor, (sql) => add(sql, key))
      await mine((sql) => sql(`delete from ${table} where id = $1`, [id]))
      expect(await count()).toBe(0)
    },
  )

  it('goes with the person when their account is deleted', async () => {
    await addTxns(ai, [row()], aiKey(1))
    await assignMoney(ai, { fromJobId: null, toJobId: w.rent, amount: 5, date: DAY, key: aiKey(2) })
    await db.deleteUser(w.me.sub)
    expect(await db.owner('select 1 from settled_keys where user_id = $1', [w.me.sub])).toEqual([])
  })
})

describe('an AI never confirms a row', () => {
  const row = (confirmed: boolean) => ({ accountId: w.checking, date: DAY, amount: -500, description: 'Sample', merchant: 'Sample', confirmed })
  const set = (id: string, change: string) => db.as(editor, (sql) => sql(`update transactions set ${change} where id = $1 returning *`, [id]))

  it('when adding one, whichever way', async () => {
    await fails(addTxns(ai, [row(true)], 'k'), 'not_allowed')
    await expect(db.as(editor, (sql) => addTxn(sql, w.checking, -5, { confirmed: true }))).rejects.toThrow('not_allowed')
    // Both of these add rows that need no look, so they are the person's.
    await fails(saveTransfer(ai, { fromAccountId: w.checking, toAccountId: w.savings, amount: 5, date: DAY, description: '', key: 't' }), 'not_allowed')
    await fails(correctBalance(ai, { accountId: w.checking, balance: 5, date: DAY, key: 'b' }), 'not_allowed')
    expect((await loadLedger(me)).txns).toEqual([])
    await addTxns(ai, [row(false)], 'k')
    await addTxns(me, [row(true)], 'mine')
  })

  it('when changing one, whichever way', async () => {
    const [id] = await addTxns(ai, [row(false)], 'k')
    const before = await find(id!)
    await expect(set(id!, 'confirmed = true')).rejects.toThrow('not_allowed')
    await fails(saveSplits(ai, { txnId: id!, splits: all(w.dining, -500), confirmed: true }), 'not_allowed')
    await fails(saveSplits(ai, { txnId: id!, splits: all(null, -500), confirmed: true }), 'not_allowed')
    expect(await find(id!)).toEqual(before)
  })

  it('but may rename a confirmed one, or put it back to not confirmed', async () => {
    const [id] = await twoRows()
    expect(await set(id!, "merchant = 'Cafe'")).toMatchObject([{ merchant: 'Cafe', confirmed: true }])
    expect(await set(id!, 'confirmed = false')).toMatchObject([{ confirmed: false }])
    await undoCall(me, await lastCall(), [])
    expect(await find(id!)).toMatchObject({ confirmed: true, merchant: 'Cafe' })
  })

  it('and a confirmed one whose jobs it changes is no longer confirmed, until the person undoes that', async () => {
    const [a, b] = await twoRows()
    const before = [await find(a!), await find(b!)]
    await saveSplits(ai, { txnId: a!, splits: all(null, -1_000) })
    expect(await find(a!)).toEqual(before[0])

    await fails(saveSplits(ai, { txnId: a!, splits: all(w.dining, -1_000), confirmed: true }), 'not_allowed')
    await saveSplits(ai, { txnId: a!, splits: all(w.dining, -1_000) })
    expect(await find(a!)).toMatchObject({ confirmed: false, splits: all(w.dining, -1_000) })
    await undoCall(me, await lastCall(), [])

    await db.as(editor, async (sql) => {
      await sql('delete from transaction_splits where transaction_id = $1', [b])
      await insert(sql, 'transaction_splits', { transaction_id: b, job_id: w.rent, amount: -2_000 })
    })
    expect(await find(b!)).toMatchObject({ confirmed: false, splits: all(w.rent, -2_000) })
    await undoCall(me, await lastCall(), [])
    expect([await find(a!), await find(b!)]).toEqual(before)
  })

  it('while the person changes jobs without losing that it is confirmed', async () => {
    const [a] = await twoRows()
    await saveSplits(me, { txnId: a!, splits: all(w.dining, -1_000) })
    expect(await find(a!)).toMatchObject({ confirmed: true })
  })
})

describe('an AI never archives a job or marks a bill paid', () => {
  const bill = (over: Row = {}) =>
    mine(async (sql) => (await insert(sql, 'jobs', { name: 'Electric', kind: 'bill', target: 6_000, due_date: '2026-01-10', repeat: 'monthly', ...over })).id as string)
  const job = async (id: string) => (await loadLedger(me)).jobs.find((j) => j.id === id)!
  const set = (id: string, what: string) => db.as(editor, (sql) => sql(`update jobs set ${what} where id = $1`, [id]))
  const denied = (call: Promise<unknown>) => expect(call).rejects.toThrow('not_allowed')

  it('whichever way it tries', async () => {
    const id = await bill()
    const before = await job(id)
    await fails(updateJob(ai, id, { archived: true }, { today: TODAY }), 'not_allowed')
    await fails(markBillPaid(ai, id, '2026-01-10'), 'not_allowed')
    for (const what of [
      'archived = true', "paid_through = '2026-01-10'", "payments_after = '2026-01-10'", "name = 'Power', paid_through = '2026-01-10'",
      // A new schedule never leaves its own due date paid.
      "due_date = '2026-01-12', paid_through = '2026-01-12'", "repeat = 'weekly', paid_through = '2026-01-10'",
    ]) await denied(set(id, what))
    expect(await job(id)).toEqual(before)
    for (const over of [{ archived: true }, { paid_through: '2026-01-10' }, { payments_after: '2026-01-10' }]) {
      await denied(db.as(editor, (sql) => insert(sql, 'jobs', { name: 'New', kind: 'bill', target: 1, due_date: '2026-01-10', ...over })))
    }
  })

  it('nor takes either back', async () => {
    const [paid, archived] = [await bill({ paid_through: '2026-01-10' }), await bill({ archived: true })]
    await denied(set(paid, 'paid_through = null'))
    await denied(set(archived, 'archived = false'))
    // A date for the bill that is already said to be paid.
    await denied(set(paid, "due_date = '2026-01-05'"))
  })

  it('but may change a bill that has been paid from, which keeps what was paid', async () => {
    const id = await bill()
    await mine((sql) => addTxn(sql, w.checking, -6_000, { date: '2026-01-10' }, [[id, -6_000]]))
    await updateJob(ai, id, { target: 9_000 }, { today: TODAY })
    expect(await job(id)).toMatchObject({ target: 9_000, paidThrough: '2026-01-10', paymentsAfter: '2026-01-10' })
    await updateJob(ai, id, { dueDate: '2026-02-05' }, { today: TODAY })
    expect(await job(id)).toMatchObject({ dueDate: '2026-02-05', paidThrough: '2026-01-10' })
    await updateJob(ai, id, { dueDate: '2026-01-08', repeat: 'weekly' }, { today: TODAY })
    expect(await job(id)).toMatchObject({ dueDate: '2026-01-08', repeat: 'weekly', paidThrough: '2026-01-07' })
    await updateJob(ai, id, { dueDate: null, repeat: null }, { today: TODAY })
    await undoCall(me, await lastCall(), [])
    expect(await job(id)).toMatchObject({ dueDate: '2026-01-08' })
  })

  it('and may make its first due date the next one again, which only leaves it less paid', async () => {
    const id = await bill()
    const next = async () => billStatus(await job(id), await loadLedger(me)).nextDue
    await mine((sql) => addTxn(sql, w.checking, -6_000, { date: '2026-01-10' }, [[id, -6_000]]))
    expect(await next()).toBe('2026-02-10')
    await updateJob(ai, id, { dueDate: '2026-01-10' }, { today: TODAY })
    expect(await job(id)).toMatchObject({ dueDate: '2026-01-10', paidThrough: '2026-01-09', paymentsAfter: '2026-01-10' })
    expect(await next()).toBe('2026-01-10')
    // The payment that is used up never counts again, by itself or along with anything else that may change.
    for (const what of [
      'payments_after = null', "payments_after = '2026-01-09'", "paid_through = '2026-01-09', payments_after = null",
      "target = 5999, payments_after = null", "due_date = '2026-01-12', payments_after = '2026-01-09'", "paid_through = '2026-01-10'", "paid_through = '2026-01-08'",
    ]) await denied(set(id, what))
    // Using up more is what the same edit does after another payment. It leaves nothing paid either.
    await set(id, "payments_after = '2026-01-20'")
    expect(await next()).toBe('2026-01-10')
  })

  it('but not of a bill that comes once', async () => {
    const id = await bill({ repeat: null, paid_through: '2026-01-10' })
    await denied(set(id, "paid_through = '2026-01-09'"))
  })
})

describe('changing a job that was seen', () => {
  it('is refused if anything about it differs by then, whatever its kind', async () => {
    const job = async (id: string) => (await loadLedger(me)).jobs.find((j) => j.id === id)!
    const seen = await job(w.dining)
    await updateJob(me, w.dining, { name: 'Eating out' }, { today: TODAY })
    await fails(updateJob(ai, w.dining, { target: 5_000 }, { today: TODAY, seen }), 'figures_changed')
    await updateJob(ai, w.dining, { target: 5_000 }, { today: TODAY, seen: await job(w.dining) })
    expect(await job(w.dining)).toMatchObject({ name: 'Eating out', target: 5_000 })
  })

  it('is refused even when the change arrives between looking and saving', async () => {
    const seen = (await loadLedger(me)).jobs.find((j) => j.id === w.dining)!
    const late = db.client(editor, async (request) => {
      if (request.url.includes('/rpc/update_job')) await mine((sql) => sql("update jobs set name = 'Eating out' where id = $1", [w.dining]))
    })
    await fails(updateJob(late, w.dining, { target: 5_000 }, { today: TODAY, seen }), 'figures_changed')
  })
})

it('changing a job puts nothing about it in the address, which ends up in logs', async () => {
  const job = await addJob(me, { name: 'Private Gym', kind: 'bill', target: 123_456, dueDate: '2026-02-10', repeat: 'monthly', accountId: null }, 'gym')
  const sent: string[] = []
  const watched = db.client(w.me, async (request) => void sent.push(decodeURIComponent(request.url)))
  const now = await updateJob(watched, job.id, { target: 654_321 }, { today: TODAY, seen: job })
  await updateJob(watched, job.id, { target: 123_456 }, { today: TODAY })
  await updateJob(watched, job.id, { name: 'Private Pool' }, { today: TODAY })
  await markBillPaid(watched, now.id, '2026-02-10')
  expect(sent.join(' ')).not.toMatch(/Private|123456|654321|2026-02-10/)
})

it('a job can be given only what may change about it', async () => {
  const run = (patch: string, seen = '{}') => mine((sql) => sql('select update_job($1, $2, $3)', [w.dining, patch, seen]))
  for (const patch of ['{"kind": "goal"}', '{"user_id": null}', '[]', '{"name": null}', '{"target": -1}']) await expect(run(patch), patch).rejects.toThrow()
  await expect(run('{"name": "x"}', '[]')).rejects.toThrow('invalid')
  await fails(updateJob(db.client(await db.connect(w.me, 'read')), w.dining, { name: 'x' }, { today: TODAY }), 'not_allowed')
})

it('a promise is added once for a key, with what must be paid worked out by the database', async () => {
  const promise = { kind: 'pay_debt', targetId: w.visa, amount: 5_000, text: '$50 to card', madeOn: TODAY } as const
  await mine((sql) => insert(sql, 'transactions', { account_id: w.visa, date: DAY, amount: -700 }).then((t) => insert(sql, 'transaction_splits', { transaction_id: t.id, amount: -700 })))
  const made = await addPromise(ai, promise, aiKey(1))
  expect(made).toMatchObject({ ...promise, payTold: 5_700, result: 'open' })
  await fails(addPromise(ai, promise, aiKey(2)), 'duplicate')
})

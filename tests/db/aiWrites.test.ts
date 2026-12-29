import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { sendSuggestion } from '../../data/aiSuggestions.js'
import { addJob } from '../../data/jobs.js'
import { loadLedger } from '../../data/loadLedger.js'
import { loadPromises } from '../../data/promises.js'
import { settleWrite } from '../../data/settle.js'
import { undoCall } from '../../data/undo.js'
import { addTxns, deleteTxn, markBillPaid, saveSplits, updateJob, WriteError, type WriteErrorCode } from '../../data/writes.js'
import { addTxn, DAY, insert, oldChange, refused, seed, TODAY, type World } from './fixtures.js'
import { createDb, type Row, type Sql, type TestDb } from './harness.js'

// What is left from when a connected AI could write the ledger itself, and rules of the functions its tools used.

let db: TestDb
let w: World
let me: SupabaseClient
let ai: SupabaseClient
const mine = <T>(run: (sql: Sql) => Promise<T>) => db.as(w.me, run)
const fails = (call: Promise<unknown>, code: WriteErrorCode) =>
  expect(call).rejects.toSatisfy((e) => e instanceof WriteError && e.code === code)
const find = async (id: string) => (await loadLedger(me)).txns.find((t) => t.id === id)!

beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  w = await seed(db)
  me = db.client(w.me)
  ai = db.client(await db.connect(w.me, 'suggest'))
})

/** A key as the server makes them. */
const aiKey = (n: number) => `ai-${String(n).repeat(64)}`
const send = (key: string) => sendSuggestion(ai, { kind: 'plan', group: null, reason: null, changes: [{ type: 'move', to_job_id: w.rent, amount: 5 }] }, key)

describe('a key that an AI wrote something with, before it could only suggest', () => {
  const add = (sql: Sql, key: string) =>
    sql('select add_transactions($1, $2)', [JSON.stringify([-500, -600].map((amount) => ({ account_id: w.checking, date: DAY, amount }))), key])
  const writes: [string, (sql: Sql, key: string) => Promise<unknown>][] = [
    ['transactions', add],
    ['a job', (sql, key) => insert(sql, 'jobs', { name: 'New', kind: 'goal', key })],
    ['money', (sql, key) => sql(`select assign_money(null, $1, 5, '${DAY}', $2)`, [w.rent, key])],
    ['a promise', (sql, key) => insert(sql, 'promises', { kind: 'own_words', text: 'Cook at home', made_on: TODAY, key })],
  ]
  it.each(writes)('is not taken again for %s, there or undone', async (_what, write) => {
    const { call } = await oldChange(db, w, (sql) => write(sql, aiKey(1)))
    await fails(send(aiKey(1)), 'key_reused')
    await undoCall(me, call, [])
    await fails(send(aiKey(1)), 'cancelled')
    expect((await send(aiKey(2))).isNew).toBe(true)
  })

  it('is not taken again once the person has deleted some or all of the rows', async () => {
    await oldChange(db, w, (sql) => add(sql, aiKey(1)))
    for (const { id } of (await loadLedger(me)).txns) {
      await deleteTxn(me, await find(id))
      await fails(send(aiKey(1)), 'cancelled')
    }
    expect((await loadLedger(me)).txns).toEqual([])
  })

  it('leaves the keys of the app itself as they were', async () => {
    const [id] = await addTxns(me, [{ accountId: w.checking, date: DAY, amount: -500, description: 'Sample', merchant: 'Sample' }], 'mine')
    await deleteTxn(me, await find(id!))
    expect(await mine((sql) => sql('select key from settled_keys'))).toEqual([])
    expect(await settleWrite(me, 'mine')).toBe('cancelled')
  })

  /** Written straight to a table, where an AI could choose any key up to 250 characters. */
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
      const { call } = await oldChange(db, w, (sql) => add(sql, key))
      expect(await count()).toBe(1)
      await undoCall(me, call, [])
      expect(await count()).toBe(0)
      const { made } = await oldChange(db, w, (sql) => add(sql, key))
      await mine((sql) => sql(`delete from ${table} where id = $1`, [made.id]))
      expect(await count()).toBe(0)
    },
  )

  it('goes with the person when their account is deleted', async () => {
    const { call } = await oldChange(db, w, (sql) => add(sql, aiKey(1)))
    await undoCall(me, call, [])
    const left = () => db.owner('select 1 from settled_keys where user_id = $1', [w.me.sub])
    expect(await left()).not.toEqual([])
    await db.deleteUser(w.me.sub)
    expect(await left()).toEqual([])
  })
})

it('the person changes jobs without losing that a row is confirmed', async () => {
  const id = (await mine((sql) => addTxn(sql, w.checking, -1_000, { confirmed: true }))).id as string
  await saveSplits(me, { txnId: id, splits: [{ jobId: w.dining, amount: -1_000 }] })
  expect(await find(id)).toMatchObject({ confirmed: true })
})

it('changing a job puts nothing about it in the address, which ends up in logs', async () => {
  const job = await addJob(me, { name: 'Private Gym', kind: 'bill', target: 123_456, dueDate: '2026-02-10', repeat: 'monthly', accountId: null }, 'gym')
  const sent: string[] = []
  const watched = db.client(w.me, async (request) => void sent.push(decodeURIComponent(request.url)))
  const now = await updateJob(watched, job.id, { target: 654_321 }, { today: TODAY })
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

it('there is one open promise, with what must be paid worked out by the database', async () => {
  const promise = { kind: 'pay_debt', account_id: w.visa, amount: 5_000, text: '$50 to card', made_on: TODAY }
  await mine((sql) => addTxn(sql, w.visa, -700))
  await mine((sql) => insert(sql, 'promises', { ...promise, key: aiKey(1) }))
  expect(await loadPromises(me)).toMatchObject([{ kind: 'pay_debt', targetId: w.visa, amount: 5_000, payTold: 5_700, result: 'open' }])
  await refused(mine((sql) => insert(sql, 'promises', { ...promise, key: aiKey(2) })), 'duplicate')
})

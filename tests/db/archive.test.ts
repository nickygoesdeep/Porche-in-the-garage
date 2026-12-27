import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, expect, it } from 'vitest'
import { loadLedger } from '../../data/loadLedger.js'
import { archiveJob, undoAgentAction, WriteError, type WriteErrorCode } from '../../data/writes.js'
import { addTxn, DAY, refused, seed, type World } from './fixtures.js'
import { createDb, type Sql, type TestDb } from './harness.js'

// Archiving a job only while it holds what the person was told it holds.

let db: TestDb
let w: World
let me: SupabaseClient
const mine = <T>(run: (sql: Sql) => Promise<T>) => db.as(w.me, run)
const isArchived = async (id = w.rent) => (await loadLedger(me)).jobs.find((j) => j.id === id)!.archived
const give = (amount: number) => mine((sql) => sql(`select assign_money(null, $1, $2, '${DAY}', gen_random_uuid()::text)`, [w.rent, amount]))
const fails = (call: Promise<unknown>, code: WriteErrorCode) =>
  expect(call).rejects.toSatisfy((e) => e instanceof WriteError && e.code === code)

beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  w = await seed(db)
  me = db.client(w.me)
})

it('archives a job that holds what was on screen', async () => {
  await archiveJob(me, w.rent, 0)
  expect(await isArchived()).toBe(true)
  // Twice is the same as once.
  await archiveJob(me, w.rent, 0)
  expect(await isArchived()).toBe(true)
})

it('refuses when money has gone in or out since', async () => {
  await give(20_000)
  await fails(archiveJob(me, w.rent, 0), 'figures_changed')
  await mine((sql) => addTxn(sql, w.checking, -20_100, {}, [[w.rent, -20_100]]))
  await fails(archiveJob(me, w.rent, 20_000), 'figures_changed')
  expect(await isArchived()).toBe(false)
})

it('must be told what the job holds', async () => {
  await refused(mine((sql) => sql('select archive_job($1, null)', [w.rent])), 'invalid')
  expect(await isArchived()).toBe(false)
})

it('is only for the owner and an AI that may edit', async () => {
  await fails(archiveJob(db.client(await db.connect(w.me, 'read')), w.rent, 0), 'not_allowed')
  const gone = await db.connect(w.me, 'edit')
  await mine((sql) => sql('update agent_grants set revoked_at = now() where client_id = $1', [gone.client_id]))
  await fails(archiveJob(db.client(gone), w.rent, 0), 'not_allowed')
  await fails(archiveJob(db.client(await db.person()), w.rent, 0), 'not_found')
  await refused(db.as(null, (sql) => sql('select archive_job($1, 0)', [w.rent])), 'permission denied')
  expect(await isArchived()).toBe(false)
})

it('is logged when an AI does it, and can be undone', async () => {
  await archiveJob(db.client(await db.connect(w.me, 'edit')), w.rent, 0)
  const [log] = await mine((sql) => sql('select call_id, table_name from agent_actions'))
  expect(log).toMatchObject({ table_name: 'jobs' })
  await undoAgentAction(me, log!.call_id)
  expect(await isArchived()).toBe(false)
})

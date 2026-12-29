import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { availableIn, jobAvailable, summary } from '../../core/src/ledger.js'
import type { Cents, Ledger } from '../../core/src/types.js'
import { loadLedger } from '../../data/loadLedger.js'
import { settleWrite } from '../../data/settle.js'
import { undoCall } from '../../data/undo.js'
import { assignMoney, WriteError, type WriteErrorCode } from '../../data/writes.js'
import { addTxn, DAY, refused, seed, type World } from './fixtures.js'
import { createDb, type Caller, type Sql, type TestDb } from './harness.js'

// An assignment that says which figures it was decided from.

let db: TestDb
let w: World
let me: SupabaseClient
const mine = <T>(run: (sql: Sql) => Promise<T>) => db.as(w.me, run)
const load = (): Promise<Ledger> => loadLedger(me)
const fails = (call: Promise<unknown>, code: WriteErrorCode) =>
  expect(call).rejects.toSatisfy((e) => e instanceof WriteError && e.code === code)

beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  w = await seed(db)
  me = db.client(w.me)
})

/** Moves money as someone looking at the figures in `l`. */
function move(l: Ledger, fromJobId: string | null, toJobId: string | null, amount: Cents, client = me, key: string = randomUUID()) {
  const seen = { from: availableIn(l, fromJobId), to: availableIn(l, toJobId) }
  return assignMoney(client, { fromJobId, toJobId, amount, date: DAY, key, seen })
}

describe('an assignment decided from figures on screen', () => {
  it('is saved while they are still true', async () => {
    await move(await load(), null, w.rent, 30_000)
    await move(await load(), w.rent, w.dining, 10_000)
    await move(await load(), w.dining, null, 4_000)
    const l = await load()
    expect([jobAvailable(l, w.rent), jobAvailable(l, w.dining), summary(l).noJobYet]).toEqual([20_000, 6_000, 74_000])
  })

  it('is refused the second time when two devices accept the same suggestion', async () => {
    const both = await load()
    await move(both, null, w.rent, 30_000)
    await fails(move(both, null, w.rent, 30_000), 'figures_changed')
    expect((await load()).assignments).toHaveLength(1)
  })

  it('is refused when only one end has changed, whichever it is', async () => {
    await move(await load(), null, w.rent, 30_000)
    const old = await load()
    await mine((sql) => addTxn(sql, w.checking, -500, {}, [[w.rent, -500]]))
    await fails(move(old, w.rent, w.dining, 1_000), 'figures_changed')
    await fails(move(old, null, w.rent, 1_000), 'figures_changed')
    await move(old, null, w.dining, 1_000)
    await fails(move(old, null, w.visaDebt, 1_000), 'figures_changed')
  })

  it('is refused when money was already taken back from another job', async () => {
    await move(await load(), null, w.rent, 50_000)
    await move(await load(), null, w.dining, 50_000)
    await mine((sql) => addTxn(sql, w.checking, -20_000))
    const old = await load()
    expect(summary(old).noJobYet).toBe(-20_000)
    await move(old, w.rent, null, 20_000)
    // Dining still holds what it did, but nothing needs taking back any more.
    await fails(move(old, w.dining, null, 20_000), 'figures_changed')
  })

  it('may leave out the figures, or give only one', async () => {
    await assignMoney(me, { fromJobId: null, toJobId: w.rent, amount: 5, date: DAY, key: 'a' })
    const call = (from: string, to: string) =>
      mine((sql) => sql(`select assign_money(null, $1, 5, '${DAY}', $2, ${from}, ${to})`, [w.rent, randomUUID()]))
    await call('null', '5')
    await refused(call('null', '5'), 'figures_changed')
    await call(String(100_000 - 10), 'null')
    await refused(call('5', 'null'), 'figures_changed')
  })

  it('still has to be money that exists', async () => {
    const l = await load()
    await fails(move(l, null, w.rent, 100_001), 'not_enough_money')
    await fails(move(l, w.rent, w.dining, 1), 'not_enough_money')
    await fails(assignMoney(me, { fromJobId: null, toJobId: randomUUID(), amount: 1, date: DAY, key: 'a', seen: { from: 100_000, to: 0 } }), 'not_found')
  })

  it('gives the first result for the same key, though the figures have changed since', async () => {
    const l = await load()
    const first = await move(l, null, w.rent, 30_000, me, 'k')
    expect(await move(l, null, w.rent, 30_000, me, 'k')).toEqual(first)
    await fails(move(l, null, w.rent, 20_000, me, 'k'), 'key_reused')
    expect(await settleWrite(me, 'k')).toBe('saved')
  })

  it('is cancelled for good by settling, and a refused one was never saved', async () => {
    const l = await load()
    expect(await settleWrite(me, 'lost')).toBe('cancelled')
    await fails(move(l, null, w.rent, 30_000, me, 'lost'), 'cancelled')
    await move(l, null, w.rent, 30_000)
    await fails(move(l, null, w.rent, 30_000, me, 'refused'), 'figures_changed')
    expect(await settleWrite(me, 'refused')).toBe('cancelled')
  })
})

describe('who may do it', () => {
  const as = async (access: 'read' | 'edit'): Promise<Caller> => db.connect(w.me, access)

  it('refuses a read-only AI, a revoked one, someone else and anyone signed out', async () => {
    const l = await load()
    await fails(move(l, null, w.rent, 100, db.client(await as('read'))), 'not_allowed')
    const gone = await as('edit')
    await mine((sql) => sql('update agent_grants set revoked_at = now() where client_id = $1', [gone.client_id]))
    await fails(move(l, null, w.rent, 100, db.client(gone)), 'not_allowed')
    // Their own free money is $0, so only the job can give them away. It must look as if it isn't there.
    const other = db.client(await db.person())
    await fails(assignMoney(other, { fromJobId: null, toJobId: w.rent, amount: 1, date: DAY, key: 'a', seen: { from: 0, to: 0 } }), 'not_found')
    await refused(db.as(null, (sql) => sql(`select assign_money(null, null, 1, '${DAY}', 'a', 0, 0)`)), 'permission denied')
    expect((await load()).assignments).toEqual([])
  })

  it('logs what an AI does, refuses it on old figures, and can be undone', async () => {
    const ai = db.client(await as('edit'))
    const l = await load()
    await move(l, null, w.rent, 100, ai)
    await fails(move(l, null, w.rent, 100, ai), 'figures_changed')
    const log = await mine((sql) => sql('select call_id, table_name from agent_actions'))
    expect(log).toMatchObject([{ table_name: 'assignments' }])
    await undoCall(me, log[0]!.call_id, [])
    expect(await load()).toEqual(l)
    await move(l, null, w.rent, 100)
  })

  it('leaves only one function of that name', async () => {
    const found = await db.owner("select pronargs from pg_proc where proname = 'assign_money'")
    expect(found).toEqual([{ pronargs: 7 }])
  })
})

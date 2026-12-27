import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import * as fc from 'fast-check'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { balanceCorrection } from '../../core/src/balances.js'
import { addDays } from '../../core/src/dates.js'
import { accountBalance, carriedDebt } from '../../core/src/ledger.js'
import { addAccount as saveAccount } from '../../data/accounts.js'
import { addJob as saveJob } from '../../data/jobs.js'
import { loadLedger } from '../../data/loadLedger.js'
import { settleWrite } from '../../data/settle.js'
import {
  addTxns, assignMoney, correctBalance, finishCheckin, importTxns, saveTransfer, undoAgentAction, WriteError, type WriteErrorCode,
} from '../../data/writes.js'
import { addAccount, addTxn, DAY, insert, refused, seed, START, TODAY, type World } from './fixtures.js'
import { createDb, type Caller, type Row, type Sql, type TestDb } from './harness.js'

let db: TestDb
let w: World
let me: SupabaseClient
const mine = <T>(run: (sql: Sql) => Promise<T>) => db.as(w.me, run)
const fails = (call: Promise<unknown>, code: WriteErrorCode) =>
  expect(call).rejects.toSatisfy((e) => e instanceof WriteError && e.code === code)

beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  w = await seed(db)
  me = db.client(w.me)
})

const txnRow = () => ({ accountId: w.checking, date: DAY, amount: -100, description: 'x', merchant: 'x' })

/** Every write that carries a key, through the code the app and the AI server use. */
const VIA_FUNCTIONS: [string, (key: string) => Promise<unknown>][] = [
  ['an account', (key) => saveAccount(me, { name: 'New', kind: 'cash', startDate: START, startBalance: 0, startCarriedDebt: 0 }, key)],
  ['a job', (key) => saveJob(me, { name: 'New', kind: 'goal', target: null, dueDate: null, repeat: null, accountId: null }, key)],
  ['an assignment', (key) => assignMoney(me, { fromJobId: null, toJobId: w.rent, amount: 5, date: DAY, key })],
  ['transactions', (key) => addTxns(me, [txnRow(), txnRow()], key)],
  ['a transfer', (key) => saveTransfer(me, { fromAccountId: w.checking, toAccountId: w.savings, amount: 5, date: DAY, description: 'x', key })],
  ['a correction', (key) => correctBalance(me, { accountId: w.checking, balance: 5, date: DAY, key })],
  ['an import', (key) => importTxns(me, w.checking, [], { date: 'a', description: 'b', amount: 'c', dateFormat: 'MDY', flipSign: false }, key)],
  ['a check-in', (key) => finishCheckin(me, { dueDate: TODAY, finishedOn: TODAY, settled: null, next: null, key })],
]
/** The same tables written to directly, as any signed-in caller can. */
const DIRECT: [table: string, row: () => Row, suffix: string][] = [
  ['accounts', () => ({ name: 'New', kind: 'cash', start_date: START, start_balance: 0 }), ''],
  ['jobs', () => ({ name: 'New', kind: 'goal' }), ''],
  ['assignments', () => ({ to_job_id: w.rent, amount: 5, date: DAY }), ''],
  ['transactions', () => ({ account_id: w.checking, date: DAY, amount: 0 }), '#1'],
  ['transactions', () => ({ account_id: w.checking, date: DAY, amount: 0 }), '#12'],
  ['import_batches', () => ({ account_id: w.checking }), ''],
  ['promises', () => ({ kind: 'own_words', text: 'x', made_on: TODAY }), ''],
  ['checkins', () => ({ due_date: TODAY }), ''],
]

describe('settling a write whose outcome is unknown', () => {
  it.each(VIA_FUNCTIONS)('finds %s that was saved, and refuses it for good when it was not', async (_name, write) => {
    await write('saved')
    expect(await settleWrite(me, 'saved')).toBe('saved')
    expect(await settleWrite(me, 'saved')).toBe('saved')

    const before = await loadLedger(me)
    expect(await settleWrite(me, 'lost')).toBe('cancelled')
    await fails(write('lost'), 'cancelled')
    await fails(write('lost'), 'cancelled')
    expect(await settleWrite(me, 'lost')).toBe('cancelled')
    expect(await loadLedger(me)).toEqual(before)
  })

  it.each(DIRECT)('covers a row put straight into %s', async (table, row, suffix) => {
    const add = (key: string) =>
      mine(async (sql) => {
        const made = await insert(sql, table, { ...row(), key: key + suffix })
        if (table === 'transactions') await insert(sql, 'transaction_splits', { transaction_id: made.id, amount: 0 })
      })
    expect(await settleWrite(me, 'lost')).toBe('cancelled')
    await refused(add('lost'), 'cancelled')
    await add('saved')
    expect(await settleWrite(me, 'saved')).toBe('saved')
  })

  it('covers every table that has a key', async () => {
    const keyed = await db.owner(
      "select table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'key' and table_name <> 'settled_keys' order by 1",
    )
    expect(keyed.map((r) => r.t)).toEqual([...new Set(DIRECT.map(([table]) => table))].toSorted())
  })

  it('refuses a cancelled key put on a check-in already there', async () => {
    await mine((sql) => insert(sql, 'checkins', { due_date: TODAY }))
    await settleWrite(me, 'lost')
    await refused(mine((sql) => sql("update checkins set key = 'lost'")), 'cancelled')
    await fails(finishCheckin(me, { dueDate: TODAY, finishedOn: TODAY, settled: null, next: null, key: 'lost' }), 'cancelled')
  })

  it('still says saved after one of the rows, or all of them, are deleted', async () => {
    const ids = await addTxns(me, [txnRow(), txnRow()], 'k')
    await mine((sql) => sql('delete from transactions where id = $1', [ids[0]]))
    expect(await settleWrite(me, 'k')).toBe('saved')
    await mine((sql) => sql('delete from transactions where id = $1', [ids[1]]))
    expect(await settleWrite(me, 'k')).toBe('saved')
    // And the call can't be made again under that key.
    await fails(addTxns(me, [txnRow(), txnRow()], 'k'), 'key_reused')
  })

  it("leaves other people's keys, and keys that only look alike, alone", async () => {
    const other = db.client(await db.person())
    const account = { name: 'New', kind: 'cash', startDate: START, startBalance: 0, startCarriedDebt: 0 } as const
    await saveAccount(other, account, 'k')
    expect(await settleWrite(me, 'k')).toBe('cancelled')
    expect(await settleWrite(other, 'k')).toBe('saved')
    await saveAccount(me, account, 'k2')
    await addTxns(me, [txnRow()], 'k_')
    expect(await settleWrite(me, 'k#')).toBe('cancelled')
    await addTxns(me, [txnRow()], 'kk')
  })

  it('refuses a malformed key', async () => {
    for (const key of ['', 'x'.repeat(201), null as never]) await fails(settleWrite(me, key), 'invalid')
  })

  it('looks past the moment its own statement began, as a write that waited its turn must', async () => {
    // Each pair runs in one statement, so the second half began before the first half wrote anything.
    const [saved] = await mine((sql) =>
      sql(`select (assign_money(null, $1, 5, '${DAY}', 'a')).id as id, settle_write('a') as outcome`, [w.rent]),
    )
    expect(saved!.outcome).toBe('saved')
    await refused(
      mine((sql) =>
        sql(`insert into assignments (to_job_id, amount, date, key) select $1, 5, '${DAY}', 'b' from (select settle_write('b') offset 0) s`, [w.rent]),
      ),
      'cancelled',
    )
  })

  it('waits its turn behind other writes, before looking', async () => {
    const [locks] = await mine(async (sql) => {
      await sql("select settle_write('k')")
      return sql(`select count(*)::int as n from pg_locks where locktype = 'advisory' and granted
        and ((classid::bigint << 32) | objid::bigint) = hashtextextended('ledger ' || auth.uid(), 0)`)
    })
    expect(locks!.n).toBe(1)
  })

  it('can never be taken back or rewritten', async () => {
    await settleWrite(me, 'k')
    for (const text of ['delete from settled_keys', 'update settled_keys set saved = true']) {
      await refused(mine((sql) => sql(text)), 'permission denied')
    }
    await refused(mine((sql) => insert(sql, 'settled_keys', { key: 'j', saved: true })), 'permission denied')
    expect((await mine((sql) => insert(sql, 'settled_keys', { key: 'j' }))).saved).toBe(false)
  })

  it('is for an AI that may edit, and no other', async () => {
    const [reader, editor] = [await db.connect(w.me, 'read'), await db.connect(w.me, 'edit')]
    const strangers: Caller[] = [reader, { ...w.me, client_id: 'never-connected' }]
    for (const who of strangers) {
      await fails(settleWrite(db.client(who), 'k'), 'not_allowed')
      await fails(correctBalance(db.client(who), { accountId: w.checking, balance: 1, date: DAY, key: 'k' }), 'not_allowed')
    }
    expect(await settleWrite(db.client(editor), 'k')).toBe('cancelled')
    expect(await settleWrite(me, 'k')).toBe('cancelled')
  })
})

describe('correcting a balance', () => {
  const txns = async () => (await loadLedger(me)).txns

  it('writes the difference as one visible row, once for one key', async () => {
    const a = { accountId: w.checking, balance: 80_000, date: DAY, key: 'k' }
    expect(await correctBalance(me, a)).toBe(-20_000)
    expect(await correctBalance(me, a)).toBe(-20_000)
    expect(await txns()).toMatchObject([
      { accountId: w.checking, date: DAY, amount: -20_000, description: 'Balance adjustment', confirmed: true, counted: true, splits: [{ jobId: null, amount: -20_000 }] },
    ])
    await fails(correctBalance(me, { ...a, balance: 1 }), 'key_reused')
  })

  it('writes nothing when there is no difference', async () => {
    expect(await correctBalance(me, { accountId: w.checking, balance: 100_000, date: DAY, key: 'k' })).toBe(0)
    expect(await txns()).toEqual([])
  })

  it('counts on the day the account starts, and is refused for a day before it', async () => {
    expect(await correctBalance(me, { accountId: w.checking, balance: 5, date: START, key: 'a' })).toBe(-99_995)
    await fails(correctBalance(me, { accountId: w.checking, balance: 6, date: addDays(START, -1), key: 'b' }), 'invalid')
  })

  it('is refused for a tracked, archived, unknown or foreign account, and without a balance', async () => {
    const theirs = await seed(db)
    const archived = await mine((sql) => addAccount(sql, 'cash', 0, { archived: true }))
    const tries: [string, number, WriteErrorCode][] = [
      [w.fund, 5, 'invalid'], [archived.id, 5, 'archived'], [randomUUID(), 5, 'not_found'], [theirs.checking, 5, 'not_found'],
      [w.checking, null as never, 'invalid'], [w.checking, 900_000_000_000, 'invalid'],
    ]
    for (const [accountId, balance, code] of tries) {
      await fails(correctBalance(me, { accountId, balance, date: DAY, key: randomUUID() }), code)
    }
  })

  it('by an AI is logged, marked as its own, and can be undone', async () => {
    const editor = await db.connect(w.me, 'edit')
    await correctBalance(db.client(editor), { accountId: w.checking, balance: 5, date: DAY, key: 'k' })
    const [action] = await mine((sql) => sql('select call_id from agent_actions limit 1'))
    const [row] = await mine((sql) => sql('select source from transactions'))
    expect(row!.source).toBe('ai')
    await undoAgentAction(me, action!.call_id)
    expect(await txns()).toEqual([])
  })

  it('matches core on random cards and everyday accounts', async () => {
    const cents = fc.integer({ min: -60_000, max: 60_000 })
    const seen = { debt: 0, none: 0 }
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          isCard: fc.boolean(),
          start: cents,
          carried: fc.nat({ max: 60_000 }),
          rows: fc.array(fc.record({ day: fc.integer({ min: -1, max: 5 }), amount: cents, part: fc.nat({ max: 60_000 }) }), { maxLength: 6 }),
          day: fc.integer({ min: 0, max: 6 }),
          balance: fc.oneof(cents, fc.constant('same' as const)),
        }),
        async (c) => {
          const person = await db.person()
          const mine = db.client(person)
          const { id } = await db.as(person, (sql) =>
            addAccount(sql, c.isCard ? 'card' : 'checking', c.start, {
              start_carried_debt: c.isCard ? Math.min(c.carried, Math.max(0, -c.start)) : 0,
            }),
          )
          for (const r of c.rows) {
            const debt_portion = c.isCard && r.amount > 0 ? Math.min(r.part, r.amount) : 0
            await db.as(person, (sql) => addTxn(sql, id, r.amount, { date: addDays(START, r.day), debt_portion }))
          }
          const before = await loadLedger(mine)
          const balance = c.balance === 'same' ? accountBalance(before, id) : c.balance
          const wanted = balanceCorrection(before, id, balance)
          expect(await correctBalance(mine, { accountId: id, balance, date: addDays(START, c.day), key: 'k' })).toBe(wanted.amount)

          const after = await loadLedger(mine)
          const known = new Set(before.txns.map((t) => t.id))
          const added = after.txns.filter((t) => !known.has(t.id)).map((t) => ({ amount: t.amount, debtPortion: t.debtPortion }))
          expect(added).toEqual(wanted.amount === 0 ? [] : [wanted])
          expect(accountBalance(after, id)).toBe(balance)
          const [sql] = await db.as(person, (run) => run('select private.carried_debt($1) as carried', [id]))
          if (c.isCard) expect(Number(sql!.carried)).toBe(carriedDebt(after, id))
          if (wanted.debtPortion > 0) seen.debt++
          if (wanted.amount === 0) seen.none++
        },
      ),
      { seed: 20261226, numRuns: 200 },
    )
    expect(seen.debt).toBeGreaterThan(10)
    expect(seen.none).toBeGreaterThan(10)
  }, 300_000)
})

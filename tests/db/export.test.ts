import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { EXPORTED, exportRows } from '../../data/exportRows.js'
import { addTxns } from '../../data/writes.js'
import { addTxn, assign, DAY, daysAgo, insert, seed, TODAY, type World } from './fixtures.js'
import { createDb, setRowCap, type Row, type TestDb } from './harness.js'

let db: TestDb
let mine: World
let theirs: World
const restore = setRowCap(1000)
afterAll(restore)

async function fill(w: World) {
  await db.as(w.me, async (sql) => {
    await insert(sql, 'profiles', { timezone: 'America/New_York' })
    await insert(sql, 'balance_snapshots', { account_id: w.fund, date: DAY, balance: 5_000 })
    await insert(sql, 'import_batches', { account_id: w.checking })
    await sql("select settle_write('lost'), settle_write('lost too')")
    await insert(sql, 'dismissed_suggestions', { kind: 'transfer', about: 'a b' })
    await insert(sql, 'merchant_rules', { merchant: 'Corner Cafe', job_id: w.dining })
    await insert(sql, 'checkins', { due_date: daysAgo(1), started_at: new Date().toISOString() })
    await insert(sql, 'promises', { kind: 'own_words', text: 'Call about the insurance', made_on: TODAY })
    await assign(sql, null, w.rent, 1_000)
  })
  await db.as(await db.connect(w.me, 'edit'), (sql) => addTxn(sql, w.checking, -500))
}

beforeAll(async () => {
  db = await createDb()
  mine = await seed(db)
  theirs = await seed(db)
  await fill(mine)
  await fill(theirs)
}, 60_000)

const owned = (table: string, w: World) => db.owner(`select to_jsonb(t) as row from ${table} t where user_id = $1`, [w.me.sub]).then((all) => all.map((r) => r.row as Row))
const sorted = (rows: Row[]) => rows.map((r) => JSON.stringify(Object.entries(r).toSorted(([a], [b]) => (a < b ? -1 : 1)))).toSorted()

describe('the export', () => {
  it('names every table a person has rows in, so a new one cannot be forgotten', async () => {
    const tables = await db.owner(
      `select c.relname as name from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id'
       where c.relkind in ('r', 'p') and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) order by 1`,
    )
    expect(Object.keys(EXPORTED).toSorted()).toEqual(tables.map((t) => t.name))
  })

  it('holds every row and column the person owns, and none of anyone else’s', async () => {
    const all = await exportRows(db.client(mine.me))
    for (const table of Object.keys(EXPORTED) as (keyof typeof EXPORTED)[]) {
      const rows = await owned(table, mine)
      expect(rows.length, table).toBeGreaterThan(0)
      expect(all[table].length, table).toBe(rows.length)
      // The two write times differently, so the rest is compared.
      const plain = (r: Row) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, /_at$/.test(k) && v ? 'time' : v]))
      expect(sorted(all[table].map(plain)), table).toEqual(sorted(rows.map(plain)))
      expect(all[table].every((r) => r.user_id === mine.me.sub), table).toBe(true)
    }
  })

  it('holds all of 2,500 transactions, or fails when any page does', async () => {
    const rows = Array.from({ length: 2_500 }, (_, i) => ({ accountId: theirs.checking, date: DAY, amount: -1, description: `Row ${i}`, merchant: 'Shop' }))
    await addTxns(db.client(theirs.me), rows, randomUUID())
    const all = await exportRows(db.client(theirs.me))
    expect(new Set(all.transactions.map((t) => t.id)).size).toBe(2_501)
    expect(all.transaction_splits).toHaveLength(2_501)

    let page = 0
    const failing = db.client(theirs.me, async (request) => {
      if (request.method === 'GET' && request.url.includes('/transactions?') && ++page >= 3) throw new TypeError('fetch failed')
    })
    await expect(exportRows(failing)).rejects.toMatchObject({ name: 'LoadError' })
    expect(page).toBeGreaterThanOrEqual(3)
  }, 120_000)

  it('starts again when something changes meanwhile, so that its parts fit together', async () => {
    let changes = 1
    const client = db.client(mine.me, async (request) => {
      if (changes > 0 && request.url.includes('/assignments?')) {
        changes--
        await db.as(mine.me, (sql) => addTxn(sql, mine.checking, -700))
      }
    })
    const all = await exportRows(client)
    expect(all.transactions).toHaveLength((await owned('transactions', mine)).length)
    changes = 100
    await expect(exportRows(client)).rejects.toMatchObject({ code: 'changed_while_loading' })
  })

  it('is not for an AI, nor for someone whose access has ended', async () => {
    await expect(exportRows(db.client(await db.connect(mine.me, 'edit')))).rejects.toMatchObject({ name: 'LoadError' })
    await expect(exportRows(db.client({ sub: undefined as never }))).rejects.toMatchObject({ name: 'LoadError' })
  })
})

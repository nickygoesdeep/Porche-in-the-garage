import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadLedger, LoadError } from '../../data/loadLedger.js'
import { addAccount, addTransfer, addTxn, assign, insert, seed } from '../db/fixtures.js'
import { createDb, ROW_CAP, type Row, type TestDb } from '../db/harness.js'

const id = (n: number) => String(n).padStart(8, '0')
const sample = (n: number): Row => ({
  id: id(n), account_id: 'checking', date: '2026-01-05', amount: -n, description: 'Sample', merchant: 'Sample', confirmed: true,
  counted: true, transfer_id: null, debt_portion: 0, created_at: '2026-01-05T12:00:00Z',
  transaction_splits: [{ job_id: null, amount: -n }],
})
const txns = Array.from({ length: 2_500 }, (_, i) => sample(i + 1))

/** A server that sends at most `cap` rows a page. `fail` makes the nth transactions page go wrong. */
function server(rows: Row[], cap: number, fail?: { page: number; as: { data: unknown; error: unknown } }): SupabaseClient {
  let page = 0
  const from = (table: string) => {
    let after = ''
    let limit = Infinity
    const query = {
      select: () => query,
      order: () => query,
      limit: (n: number) => ((limit = n), query),
      gt: (_column: string, value: string) => ((after = value), query),
      then: (done: (result: unknown) => unknown) => {
        if (table === 'accounts' && !after) return done({ data: [{ id: 'checking' }], error: null })
        if (table !== 'transactions') return done({ data: [], error: null })
        if (++page === fail?.page) return done(fail.as)
        return done({ data: rows.filter((r) => r.id > after).slice(0, Math.min(limit, cap)), error: null })
      },
    }
    return query
  }
  return { from, rpc: async () => ({ data: 'person', error: null }) } as never
}

describe('loadLedger', () => {
  it.each([1000, 999, 7, 5000])('reads all 2,500 rows when the server sends %i at a time', async (cap) => {
    const l = await loadLedger(server(txns, cap))
    expect(l.txns.map((t) => t.id)).toEqual(txns.map((t) => t.id))
  })

  it.each([
    ['an error', { data: null, error: { code: '57014', message: 'canceling statement: Sample -5' } }, '57014'],
    ['an error with no code', { data: null, error: { code: '', message: 'fetch failed' } }, 'network'],
    ['nothing at all', { data: null, error: null }, 'no_data'],
  ])('throws when a later page is %s, and returns nothing', async (_name, as, code) => {
    const error = (await loadLedger(server(txns, 1000, { page: 2, as })).catch((e: unknown) => e)) as LoadError
    expect(error).toBeInstanceOf(LoadError)
    expect(error).toMatchObject({ code, message: 'Could not load your data. Try again.' })
  })

  it('throws when a transfer or a set of splits arrives half done', async () => {
    const half = { ...sample(1), transfer_id: 't' }
    const unsplit = { ...sample(1), transaction_splits: [] }
    const partly = { ...sample(5), transaction_splits: [{ job_id: null, amount: -4 }] }
    for (const row of [half, unsplit, partly]) {
      await expect(loadLedger(server([row], 1000))).rejects.toMatchObject({ code: 'changed_while_loading' })
    }
  })
})

describe('rows that point at something missing', () => {
  const row: Record<string, Row> = {
    transactions: { ...sample(1), transaction_splits: [{ job_id: 'rent', amount: -1 }] },
    assignments: { id: '1', from_job_id: null, to_job_id: 'rent', amount: 1, date: '2026-01-05', created_at: '2026-01-05T12:00:00Z' },
    balance_snapshots: { id: '1', account_id: 'fund', date: '2026-01-05', balance: 1, created_at: '2026-01-05T12:00:00Z' },
    jobs: { id: 'debt', name: 'Debt', kind: 'debt', account_id: 'visa' },
  }
  const load = (tables: Record<string, Row[]>) => {
    const from = (table: string) => {
      let after = ''
      const query = {
        select: () => query, order: () => query, limit: () => query, gt: (_c: string, v: string) => ((after = v), query),
        then: (done: (r: unknown) => unknown) => done({ data: after ? [] : (tables[table] ?? []), error: null }),
      }
      return query
    }
    return loadLedger({ from, rpc: async () => ({ data: 'read', error: null }) } as never)
  }
  const accounts = [{ id: 'checking' }, { id: 'fund' }, { id: 'visa' }]
  const jobs = [{ id: 'rent', account_id: null }]

  it('make the load fail', async () => {
    await load({ transactions: [row.transactions!], assignments: [row.assignments!], balance_snapshots: [row.balance_snapshots!], jobs: [...jobs, row.jobs!], accounts })
    for (const table of Object.keys(row)) {
      const others = { accounts: table === 'transactions' ? accounts : [{ id: 'checking' }], jobs: table === 'jobs' ? [row.jobs!] : [] }
      await expect(load({ ...others, ...(table !== 'jobs' && { [table]: [row[table]!] }) }), table).rejects.toMatchObject({ code: 'changed_while_loading' })
    }
    await expect(load({ transactions: [sample(1)] }), 'account').rejects.toMatchObject({ code: 'changed_while_loading' })
    await expect(load({ assignments: [{ ...row.assignments!, from_job_id: 'gone', to_job_id: null }] }), 'from').rejects.toMatchObject({ code: 'changed_while_loading' })
  })
})

describe('loadLedger from the database', () => {
  let db: TestDb
  beforeAll(async () => {
    db = await createDb()
  }, 60_000)

  it('returns only my rows, archived ones too, past the row cap', async () => {
    const w = await seed(db)
    const other = await seed(db)
    await db.as(other.me, (sql) => addTxn(sql, other.checking, -1))
    await db.as(w.me, async (sql) => {
      for (let i = 0; i < ROW_CAP * 2; i++) await addTxn(sql, w.checking, -100, {}, [[w.rent, -60], [null, -40]])
      await addTransfer(sql, w.checking, w.savings, 500)
      await assign(sql, null, w.rent, 700)
      await insert(sql, 'balance_snapshots', { account_id: w.fund, date: '2026-01-05', balance: 900 })
      await addAccount(sql, 'cash', 0, { archived: true, apr: null })
      await sql('update jobs set archived = true where id = $1', [w.dining])
      await sql('update accounts set apr = 24.99 where id = $1', [w.visa])
    })
    const l = await loadLedger(db.client(w.me))
    expect(l.txns).toHaveLength(ROW_CAP * 2 + 2)
    expect(l.accounts).toHaveLength(7)
    expect(l.accounts.filter((a) => a.archived)).toHaveLength(1)
    expect(l.jobs).toHaveLength(5)
    expect(l.jobs.find((j) => j.archived)!.id).toBe(w.dining)
    expect(l.accounts.find((a) => a.id === w.visa)).toEqual({
      id: w.visa, name: 'card', kind: 'card', startDate: '2026-01-01', startBalance: -50_000, startCarriedDebt: 50_000, apr: 24.99, archived: false,
    })
    expect(l.snapshots).toMatchObject([{ accountId: w.fund, date: '2026-01-05', balance: 900 }])
    expect(l.assignments).toMatchObject([{ fromJobId: null, toJobId: w.rent, amount: 700, date: '2026-01-05' }])
    const t = l.txns.find((row) => row.splits.length === 2)!
    expect(t).toMatchObject({ accountId: w.checking, amount: -100, counted: true, transferId: null, debtPortion: 0 })
    expect(Date.parse(t.createdAt)).not.toBeNaN()
  })

  it('refuses a disconnected AI, rather than showing it no money', async () => {
    const w = await seed(db)
    await expect(loadLedger(db.client({ ...w.me, client_id: 'unknown' }))).rejects.toMatchObject({ code: 'no_access' })
  })

  it('throws when access ends at any point during the load', async () => {
    const w = await seed(db)
    await db.as(w.me, async (sql) => {
      for (let i = 0; i < ROW_CAP + 1; i++) await addTxn(sql, w.checking, -100)
      await assign(sql, null, w.rent, 700)
      await insert(sql, 'balance_snapshots', { account_id: w.fund, date: '2026-01-05', balance: 900 })
    })
    /** Loads as a new AI that loses its access just before request number `at`. */
    const load = async (at: number) => {
      const ai = await db.connect(w.me, 'read')
      let sent = 0
      const client = db.client(ai, async () => {
        if (sent++ === at) await db.as(w.me, (sql) => sql('update agent_grants set revoked_at = now() where client_id = $1', [ai.client_id]))
      })
      const result = await loadLedger(client).catch((e: unknown) => e)
      return { result, sent }
    }
    const whole = await load(Infinity)
    expect(whole.result).toMatchObject({ txns: { length: ROW_CAP + 1 }, assignments: { length: 1 } })
    expect(whole.sent).toBeGreaterThan(10)
    for (let at = 0; at < whole.sent; at++) expect((await load(at)).result, `before request ${at}`).toBeInstanceOf(LoadError)
  })
})

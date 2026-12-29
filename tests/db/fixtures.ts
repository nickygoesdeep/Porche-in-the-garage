import { randomUUID } from 'node:crypto'
import { expect } from 'vitest'
import { addDays } from '../../core/src/dates.js'
import type { AccountKind, Cents } from '../../core/src/types.js'
import { sendSuggestion } from '../../data/aiSuggestions.js'
import { aiKey, TODAY } from './approved.js'
import type { Caller, Row, Sql, TestDb } from './harness.js'

export { aiKey, approve, approved, TODAY } from './approved.js'

export const daysAgo = (days: number): string => addDays(TODAY, -days)

export const START = '2026-01-01'
export const DAY = '2026-01-05'

/** Inserts one row and returns it. */
export async function insert(sql: Sql, table: string, row: Row): Promise<Row> {
  const names = Object.keys(row)
  const marks = names.map((_, i) => `$${i + 1}`)
  const [made] = await sql(`insert into ${table} (${names.join(', ')}) values (${marks.join(', ')}) returning *`, Object.values(row))
  return made!
}

export const addAccount = (sql: Sql, kind: AccountKind, balance: Cents = 0, over: Row = {}): Promise<Row> =>
  insert(sql, 'accounts', { name: kind, kind, start_date: START, start_balance: balance, ...over })

export const addJob = (sql: Sql, name: string, over: Row = {}): Promise<Row> =>
  insert(sql, 'jobs', { name, kind: 'spending', ...over })

/** A transaction and its splits, written straight to the tables. */
export async function addTxn(
  sql: Sql,
  accountId: string,
  amount: Cents,
  over: Row = {},
  splits: [jobId: string | null, amount: Cents][] = [[null, amount]],
): Promise<Row> {
  const txn = await insert(sql, 'transactions', { account_id: accountId, date: DAY, amount, description: 'Sample', ...over })
  for (const [job_id, part] of splits) await insert(sql, 'transaction_splits', { transaction_id: txn.id, job_id, amount: part })
  return txn
}

/** Both rows of a transfer, written straight to the tables. */
export async function addTransfer(
  sql: Sql,
  from: string,
  to: string,
  amount: Cents,
  o: { out?: Row; in?: Row; splits?: [string | null, Cents][]; inSplits?: [string | null, Cents][] } = {},
): Promise<{ id: string; out: Row; in: Row }> {
  const transfer_id = randomUUID()
  return {
    id: transfer_id,
    out: await addTxn(sql, from, -amount, { transfer_id, ...o.out }, o.splits),
    in: await addTxn(sql, to, amount, { transfer_id, ...o.in }, o.inSplits ?? []),
  }
}

export interface World {
  me: Caller
  checking: string
  savings: string
  visa: string
  amex: string
  fund: string
  loan: string
  rent: string
  dining: string
  visaDebt: string
  amexDebt: string
  loanDebt: string
}

/** Checking $1,000; Visa owes $500, all carried debt; Amex owes nothing. Nothing assigned: $1,000 free. */
export async function seed(db: TestDb): Promise<World> {
  const me = await db.person()
  return db.as(me, async (sql) => {
    const id = async (row: Promise<Row>) => (await row).id as string
    const visa = await id(addAccount(sql, 'card', -50_000, { start_carried_debt: 50_000 }))
    const amex = await id(addAccount(sql, 'card'))
    const loan = await id(addAccount(sql, 'loan', -900_000))
    return {
      me,
      visa,
      amex,
      loan,
      checking: await id(addAccount(sql, 'checking', 100_000)),
      savings: await id(addAccount(sql, 'savings')),
      fund: await id(addAccount(sql, 'investment')),
      rent: await id(addJob(sql, 'Rent')),
      dining: await id(addJob(sql, 'Dining')),
      visaDebt: await id(addJob(sql, 'Visa debt', { kind: 'debt', account_id: visa })),
      amexDebt: await id(addJob(sql, 'Amex debt', { kind: 'debt', account_id: amex })),
      loanDebt: await id(addJob(sql, 'Loan', { kind: 'debt', account_id: loan })),
    }
  })
}

export const assign = (sql: Sql, from: string | null, to: string | null, amount: Cents): Promise<Row> =>
  insert(sql, 'assignments', { from_job_id: from, to_job_id: to, amount, date: DAY })

export const freeMoney = async (sql: Sql): Promise<Cents> => Number((await sql('select private.no_job_yet() as free'))[0]!.free)
export const available = async (sql: Sql, jobId: string): Promise<Cents> =>
  Number((await sql('select available as n from private.jobs_available() where job_id = $1', [jobId]))[0]!.n)

/**
 * What an AI could write itself before migration 0015, with the log entry it left then: no suggestion behind it, and
 * a call id of its own, which this returns. `run` writes as the person, since no AI can now.
 */
export async function oldChange<T>(db: TestDb, w: { me: Caller }, run: (sql: Sql) => Promise<T>): Promise<{ call: string; made: T }> {
  const ai = await db.connect(w.me, 'suggest')
  const { id } = await sendSuggestion(db.client(ai), { kind: 'promise', group: null, reason: null, changes: [{ type: 'promise', kind: 'own_words', text: 'x' }] }, aiKey())
  const made = await db.as(w.me, async (sql) => {
    await sql("select set_config('app.suggestion', $1, true)", [id])
    return run(sql)
  })
  const call = randomUUID()
  // Not an update, which would mark it as undone.
  await db.owner(
    `insert into agent_actions (user_id, call_id, client_id, client_name, table_name, row_id, before, after)
     select user_id, $2, client_id, client_name, table_name, row_id, before, after from agent_actions where call_id = $1 order by id`, [id, call])
  await db.owner('delete from agent_actions where call_id = $1', [id])
  await db.owner('delete from ai_suggestions where id = $1', [id])
  return { call, made }
}

export const DENIED = /permission denied|row-level security|not_allowed/

/** Expects the whole call to be refused with this message. */
export const refused = (call: Promise<unknown>, reason: RegExp | string) =>
  expect(call).rejects.toThrow(typeof reason === 'string' ? new RegExp(reason) : reason)

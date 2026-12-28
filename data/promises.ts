import type { SupabaseClient } from '@supabase/supabase-js'
import type { Promise_ } from '../core/src/promises.js'
import { firstRow } from './insertOnce.js'
import { readAll, requireAccess, type Row } from './loadLedger.js'
import { toWriteError } from './writes.js'

const COLUMNS = 'id,kind,account_id,job_id,amount,text,made_on,made_at,pay_told,result,actual,decided_by'

export const toPromise = (r: Row): Promise_ => ({
  id: r.id,
  kind: r.kind,
  targetId: r.kind === 'pay_debt' ? r.account_id : r.job_id,
  amount: r.amount,
  text: r.text,
  madeOn: r.made_on,
  madeAt: r.made_at,
  payTold: r.pay_told,
  result: r.result,
  actual: r.actual,
  decidedBy: r.decided_by,
})

/** Every promise, settled ones too. Access is checked last, because without it there also seem to be none. */
export async function loadPromises(db: SupabaseClient): Promise<Promise_[]> {
  const rows = await readAll(db, 'promises', COLUMNS)
  await requireAccess(db)
  return rows.map(toPromise)
}

export type NewPromise = Pick<Promise_, 'kind' | 'targetId' | 'amount' | 'text' | 'madeOn'>

/**
 * Makes a promise. The database works out `payTold`. With one open already, or the same `key` again, it is refused
 * with `duplicate`.
 */
export async function addPromise(db: SupabaseClient, p: NewPromise, key: string): Promise<Promise_> {
  const isDebt = p.kind === 'pay_debt'
  const row = { kind: p.kind, account_id: isDebt ? p.targetId : null, job_id: isDebt ? null : p.targetId, amount: p.amount, text: p.text, made_on: p.madeOn, key }
  const { data, error } = await db.from('promises').insert(row).select(COLUMNS)
  if (error) throw toWriteError(error)
  return toPromise(firstRow(data))
}

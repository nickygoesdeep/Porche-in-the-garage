import type { SupabaseClient } from '@supabase/supabase-js'
import type { Promise_ } from '../core/src/promises.js'
import { readAll, requireAccess, type Row } from './loadLedger.js'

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

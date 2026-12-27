import type { SupabaseClient } from '@supabase/supabase-js'
import type { Account, Snapshot } from '../core/src/types.js'
import { firstRow, insertOnce } from './insertOnce.js'
import { toAccount } from './loadLedger.js'
import { toWriteError } from './writes.js'

export type NewAccount = Pick<Account, 'name' | 'kind' | 'startDate' | 'startBalance' | 'startCarriedDebt'>

/** Adds an account. The same `key` again returns the first one. */
export async function addAccount(db: SupabaseClient, a: NewAccount, key: string): Promise<Account> {
  const row = {
    name: a.name,
    kind: a.kind,
    start_date: a.startDate,
    start_balance: a.startBalance,
    start_carried_debt: a.startCarriedDebt,
  }
  return toAccount(await insertOnce(db, 'accounts', row, key))
}

export type AccountPatch = Partial<Pick<Account, 'name' | 'archived' | 'apr' | 'startBalance' | 'startCarriedDebt'>>

export async function updateAccount(db: SupabaseClient, id: string, patch: AccountPatch): Promise<Account> {
  const { startBalance, startCarriedDebt, ...rest } = patch
  const { data, error } = await db
    .from('accounts')
    .update({
      ...rest,
      ...(startBalance !== undefined && { start_balance: startBalance }),
      ...(startCarriedDebt !== undefined && { start_carried_debt: startCarriedDebt }),
    })
    .eq('id', id)
    .select('*')
  if (error) throw toWriteError(error)
  return toAccount(firstRow(data))
}

/** Deletes an account that nothing uses. One with transactions, balances or a job is refused. */
export async function removeAccount(db: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await db.from('accounts').delete().eq('id', id).select('id')
  if (error) throw toWriteError(error)
  firstRow(data)
}

/** Records what a tracked account is worth now. */
export async function enterBalance(db: SupabaseClient, s: Omit<Snapshot, 'createdAt'>): Promise<void> {
  const { error } = await db
    .from('balance_snapshots')
    .insert({ account_id: s.accountId, date: s.date, balance: s.balance })
    .select('id')
  if (error) throw toWriteError(error)
}

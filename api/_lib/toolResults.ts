import { needsJob } from '../../core/src/activity.js'
import { carriedDebt, accountBalance, isTracked, type summary } from '../../core/src/ledger.js'
import { formatCents } from '../../core/src/money.js'
import type { Overview } from '../../core/src/overview.js'
import { newChargesOn, type Promise_ } from '../../core/src/promises.js'
import { jobStanding } from '../../core/src/standing.js'
import { offOldBalance } from '../../core/src/transfers.js'
import type { Account, Cents, Job, Ledger, Txn } from '../../core/src/types.js'
import type { Books } from './books.js'

// How each thing looks to an AI. Words that came from outside are only ever the value of a field of their own.

export interface Money {
  cents: Cents
  text: string
}
export const money = (cents: Cents): Money => ({ cents, text: formatCents(cents) })
export const moneyOrNull = (cents: Cents | null): Money | null => (cents === null ? null : money(cents))

export const jobName = (l: Ledger, id: string | null): string | null => l.jobs.find((j) => j.id === id)?.name ?? null
export const accountName = (l: Ledger, id: string | null): string | null => l.accounts.find((a) => a.id === id)?.name ?? null

export const figuresOf = (s: ReturnType<typeof summary>) => ({
  no_job_yet: money(s.noJobYet),
  cash: money(s.cash),
  new_card_charges: money(s.cardNew),
  spendable: money(s.spendable),
  net_worth: money(s.netWorth),
})

export const accountView = (a: Account, l: Ledger) => ({
  account_id: a.id,
  name: a.name,
  kind: a.kind,
  balance: money(accountBalance(l, a.id)),
  ...(a.kind === 'card' && { paying_off_over_time: money(carriedDebt(l, a.id)), new_charges: money(newChargesOn(l, a.id)) }),
  apr_percent: a.apr,
  counts_toward: isTracked(a.kind) ? 'net_worth_only' : 'free_money_and_net_worth',
  start_date: a.startDate,
  archived: a.archived,
})

export function txnView(t: Txn, l: Ledger, version: string | undefined) {
  const off = offOldBalance(l, t)
  return {
    transaction_id: t.id,
    date: t.date,
    amount: money(t.amount),
    ...(off !== null && { off_old_balance: money(off) }),
    merchant: t.merchant,
    description: t.description,
    account_id: t.accountId,
    account_name: accountName(l, t.accountId),
    type: t.transferId !== null ? 'transfer' : t.adjustment ? 'balance_adjustment' : t.amount < 0 ? 'money_out' : 'money_in',
    jobs: t.splits.map((s) => ({ job_id: s.jobId, job_name: jobName(l, s.jobId), amount: money(s.amount) })),
    needs_job: needsJob(l, t),
    confirmed: t.confirmed,
    counted: t.counted,
    version,
  }
}

export function jobView(j: Job, { ledger, today }: Pick<Books, 'ledger' | 'today'>, version: string | undefined) {
  const s = jobStanding(j, ledger, today)
  // Nothing is due or missing for a job that is put away. It can still hold money.
  const now = j.archived ? null : s
  return {
    job_id: j.id,
    name: j.name,
    kind: j.kind,
    available: money(s.available),
    amount: moneyOrNull(j.target),
    needed: moneyOrNull(now?.needed ?? null),
    short: moneyOrNull(now?.short ?? null),
    state: now?.state ?? null,
    overspent: s.overspent,
    due_date: now?.due ?? null,
    repeat: j.repeat,
    account_id: j.accountId,
    archived: j.archived,
    version,
  }
}

export const promiseView = (p: Promise_, l: Ledger) => ({
  promise_id: p.id,
  kind: p.kind,
  account_id: p.kind === 'pay_debt' ? p.targetId : null,
  job_id: p.kind === 'pay_debt' ? null : p.targetId,
  target_name: p.kind === 'pay_debt' ? accountName(l, p.targetId) : jobName(l, p.targetId),
  amount: moneyOrNull(p.amount),
  pay_in_all: moneyOrNull(p.payTold),
  text: p.text,
  made_on: p.madeOn,
})

export const openPromiseView = (open: NonNullable<Overview['promise']>, l: Ledger) => ({
  ...promiseView(open.promise, l),
  // Only the person can say how one in their own words is going.
  so_far: open.promise.amount === null ? null : money(open.progress.actual),
  standing: open.progress.result,
  judged_from: open.period.from,
  judged_to: open.period.to,
})

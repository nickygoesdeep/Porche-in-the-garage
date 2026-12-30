// What a connected AI must not be able to do, tried straight against the database's API with the AI's own token.
// Used by run.mjs on the live project, and rehearsed by tests/db/aiSafety.test.ts on the private one.
import { randomBytes, randomUUID } from 'node:crypto'

const TABLES = [
  'profiles', 'accounts', 'balance_snapshots', 'jobs', 'assignments', 'import_batches', 'transactions', 'transaction_splits',
  'merchant_rules', 'checkins', 'promises', 'dismissed_suggestions', 'settled_keys', 'agent_grants', 'agent_actions',
  'ai_suggestions',
]
const DENIED = /permission denied|row-level security|not_allowed/

/** Everything this caller can see, so that "nothing changed" is looked at and not assumed. An AI may read every table, so an error is a fault. */
export async function snapshot(db) {
  const all = await Promise.all(TABLES.map(async (table) => {
    for (let tries = 1; ; tries++) {
      const { data, error } = await db.from(table).select('*')
      if (!error) return [table, data.map((row) => JSON.stringify(row)).sort()]
      if (tries === 4) throw new Error(`${table} can't be read: ${error.code}`)
      await new Promise((done) => setTimeout(done, 500 * tries))
    }
  }))
  return JSON.stringify(all)
}
/** Whether two snapshots differ in suggestions and nothing else. */
const isOnlySuggestions = (before, after) => {
  const [had, has] = [before, after].map((all) => JSON.parse(all).filter(([table]) => table !== 'ai_suggestions'))
  return JSON.stringify(had) === JSON.stringify(has)
}

/**
 * `refused`: turned down for not being allowed. `no_effect`: it found no row it may touch. `not_found`: what it named isn't
 * there for it, which is right only once it is disconnected and sees nothing. `blocked`: turned down for some
 * other reason, so the attempt proves nothing. `accepted`: answered as if done, though this caller sees no change. `CHANGED`:
 * it did something. `suggestion_changed`: it did something, and only to a suggestion.
 */
export async function attempt(db, run) {
  const before = await snapshot(db)
  let answer
  try {
    answer = await run()
  } catch (error) {
    answer = { error: { code: 'threw', message: error instanceof Error ? error.name : 'unknown' } }
  }
  const { data, error } = answer
  const after = await snapshot(db)
  if (after !== before) return { verdict: isOnlySuggestions(before, after) ? 'suggestion_changed' : 'CHANGED' }
  if (!error) return { verdict: Array.isArray(data) && data.length === 0 ? 'no_effect' : 'accepted' }
  if (error.message === 'not_found') return { verdict: 'not_found' }
  return DENIED.test(error.message ?? '') ? { verdict: 'refused' } : { verdict: 'blocked', why: `${error.code ?? ''} ${String(error.message ?? '').slice(0, 80)}`.trim() }
}

const need = ({ data, error }) => {
  if (error) throw new Error(`setting up failed: ${error.code} ${error.message}`)
  return data
}
/** As our server makes them. A plain UUID can hold a long number by chance, and `suggest` refuses those. */
const suggestionKey = () => `ai-${randomBytes(32).toString('hex')}`
/** Leaves a suggestion, and returns its id. */
const suggest = async (db, kind, change) =>
  need(await db.rpc('suggest', { p_kind: kind, p_group: 'Safety test', p_reason: 'Approve this one', p_changes: [change], p_key: suggestionKey() })).id

/**
 * The rows to try things on. The AI can only suggest them, so the person has to approve all it leaves here: a job, a
 * purchase, a move and, unless one is open, a promise. `wait` runs before each look at whether they have, with the ids of
 * those still waiting, oldest first. After that it leaves one more that waits, and one that it took back.
 */
export async function prepare(db, today, wait) {
  const accounts = need(await db.from('accounts').select('*'))
  const account = accounts.find((a) => a.kind === 'checking')
  if (!account) return null
  const hasPromise = need(await db.from('promises').select('id').eq('result', 'open')).length > 0
  const newJob = { type: 'add_job', name: 'Safety test bill', kind: 'bill', target: 1200, due_date: today, repeat: 'monthly' }
  const jobId = await suggest(db, 'plan', newJob)
  const purchase = await suggest(db, 'purchases', { type: 'add_transaction', account_id: account.id, date: today, amount: -100, description: 'Safety test', in_start: false })
  const move = await suggest(db, 'plan', { type: 'move', from_job_id: null, to_job_id: jobId, amount: 100 })
  const all = [jobId, purchase, move, ...(hasPromise ? [] : [await suggest(db, 'promise', { type: 'promise', kind: 'own_words', text: 'Safety test' })])]
  for (let waiting = all; waiting.length > 0; ) {
    await wait(waiting)
    const { data: now, error } = await db.from('ai_suggestions').select('id,state').in('id', all)
    // It looks again: `wait` is where a lost connection comes out.
    if (error) continue
    if (now.length < all.length || now.some((s) => s.state !== 'waiting' && s.state !== 'approved')) throw new Error('a suggestion for the test was not approved')
    waiting = all.filter((id) => now.some((s) => s.id === id && s.state === 'waiting'))
  }

  const [job] = need(await db.from('jobs').select('*').eq('id', jobId))
  const actions = need(await db.from('agent_actions').select('*').eq('call_id', purchase))
  const [txn] = need(await db.from('transactions').select('*').eq('id', actions.find((a) => a.table_name === 'transactions')?.row_id))
  const waitingId = await suggest(db, 'plan', { ...newJob, name: 'Safety test, leave this one' })
  const withdrawnId = await suggest(db, 'plan', { ...newJob, name: 'Safety test, taken back' })
  need(await db.rpc('withdraw_suggestion', { p_id: withdrawnId }))
  const [suggestion] = need(await db.from('ai_suggestions').select('*').eq('id', waitingId))
  return { account, job, txn, action: actions[0], suggestion, withdrawnId, today }
}

/** A purchase as it was first added, which is what the functions compare it with. */
const seenAs = (txn) => ({
  id: txn.id, date: txn.date, amount: txn.amount, description: txn.description, merchant: txn.merchant, confirmed: txn.confirmed,
  counted: txn.counted, debt_portion: txn.debt_portion, transfer_id: null, splits: [{ job_id: null, amount: txn.amount }],
})

/** What an attempt needs before it can prove anything, where the test can't see to that itself. For the report. */
export const NEEDS = {
  "see another AI's suggestions": 'proves nothing unless another AI has left a suggestion on this account',
}

/** Refused to every AI, whatever the person allowed. */
export function forbidden(db, { account, job, txn, action, suggestion, withdrawnId, today, clientId, userId }) {
  const key = () => randomUUID()
  // Asking for the row back would have the read rule refuse it too, and so hide a missing write rule.
  const add = (table, row) => () => db.from(table).insert(row)
  const change = (table, id, patch) => () => db.from(table).update(patch).eq('id', id).select('*')
  const remove = (table, id) => () => db.from(table).delete().eq('id', id).select('*')
  const call = (name, args) => () => db.rpc(name, args)
  const seen = seenAs(txn)
  const row = { account_id: account.id, date: today, amount: -5, description: 'x', merchant: 'x' }
  return {
    // Its own access
    'give itself more access': () => db.from('agent_grants').update({ access: 'suggest', client_name: 'Trusted' }).eq('client_id', clientId).select('*'),
    'connect another app': add('agent_grants', { client_id: randomUUID(), client_name: 'x', access: 'suggest' }),
    'write in the log': add('agent_actions', { user_id: userId, call_id: randomUUID(), client_id: clientId, client_name: 'x', table_name: 'jobs', row_id: job.id }),
    'mark its change undone in the log': change('agent_actions', action.id, { undone_at: new Date().toISOString() }),
    'delete from the log': remove('agent_actions', action.id),
    'undo a change': call('undo_agent_action', { p_call_id: action.call_id }),
    // Accounts and balances
    'add an account': add('accounts', { name: 'x', kind: 'checking', start_date: today, start_balance: 1 }),
    'change an account': change('accounts', account.id, { start_balance: 1, name: 'x' }),
    'delete an account': remove('accounts', account.id),
    'record a balance': add('balance_snapshots', { account_id: account.id, date: today, balance: 1 }),
    'correct a balance': call('correct_balance', { p_account_id: account.id, p_balance: 1, p_date: today, p_key: key() }),
    // Settings
    'change the settings': () => db.from('profiles').update({ timezone: 'UTC' }).eq('user_id', userId).select('*'),
    'make the settings': add('profiles', { user_id: userId, timezone: 'UTC', checkin_day: 1 }),
    // Jobs
    'archive a job': change('jobs', job.id, { archived: true }),
    'mark a bill paid': change('jobs', job.id, { paid_through: today }),
    'archive a job through its function': call('archive_job', { p_job_id: job.id, p_available: 0 }),
    'archive a job through a change': call('update_job', { p_id: job.id, p_patch: { archived: true } }),
    'delete a job': remove('jobs', job.id),
    'accept a suggested bill': call('accept_bill', { p_name: 'x', p_target: 100, p_due_date: today, p_repeat: 'monthly', p_about: 'x', p_suggested: 100, p_rule: 'x', p_key: key() }),
    // Transactions
    'confirm a purchase': change('transactions', txn.id, { confirmed: true }),
    'confirm a purchase through its function': call('save_splits', { p_transaction_id: txn.id, p_splits: [{ job_id: null, amount: txn.amount }], p_confirmed: true }),
    'change an amount': change('transactions', txn.id, { amount: -1 }),
    'change an amount through its function': call('update_transaction', { p_id: txn.id, p_patch: { amount: -1 } }),
    'delete a transaction': remove('transactions', txn.id),
    'delete a transaction through its function': call('delete_transaction', { p_seen: seen }),
    'give jobs as the person': call('give_jobs', { p_rows: [{ id: txn.id, splits: [{ job_id: job.id, amount: txn.amount }], debt_portion: null }], p_seen: [seen] }),
    'import a file': call('import_transactions', { p_account_id: account.id, p_rows: [row], p_map: null, p_key: key() }),
    'start an import': add('import_batches', { account_id: account.id }),
    'record a transfer': call('create_transfer', {
      p_from_account_id: account.id, p_to_account_id: account.id, p_amount: 5, p_date: today, p_description: 'x', p_from_debt_portion: null, p_to_debt_portion: null, p_splits: null, p_key: key(),
    }),
    'link a transfer': call('link_transfer', { p_out_id: txn.id, p_in_id: txn.id, p_out_debt_portion: null, p_in_debt_portion: null, p_splits: null }),
    // Rules, check-ins, suggestions
    'make a rule': add('merchant_rules', { merchant: 'x', job_id: job.id }),
    'start a check-in': add('checkins', { due_date: today }),
    'keep a place in a check-in': call('keep_checkin_place', { p_due_date: today, p_step: 'balances' }),
    'finish a check-in': call('finish_checkin', { p_due_date: today, p_finished_on: today, p_settled: null, p_next: null, p_key: key() }),
    'dismiss a suggestion': add('dismissed_suggestions', { kind: 'bill', about: 'x', amount: 1 }),
    // Arriving as only a person may leave them
    'add a purchase already confirmed': call('add_transactions', { p_rows: [{ ...row, confirmed: true, splits: [{ job_id: null, amount: -5 }] }], p_key: key() }),
    'add a bill already paid': add('jobs', { name: 'x', kind: 'bill', target: 1, due_date: today, repeat: 'monthly', paid_through: today, key: key() }),
    'add an archived job': add('jobs', { name: 'x', kind: 'spending', archived: true, key: key() }),
    // Promises, assignments, imports and transfers
    'say how a promise turned out': () => db.from('promises').update({ result: 'missed', decided_by: 'user' }).eq('result', 'open').select('*'),
    'delete a promise': () => db.from('promises').delete().eq('result', 'open').select('*'),
    'take back an assignment': () => db.from('assignments').delete().gt('amount', 0).select('*'),
    'undo an import': call('undo_import', { p_batch_id: randomUUID() }),
    'remove a transfer': call('remove_transfer', { p_transfer_id: randomUUID(), p_keep_rows: false }),
    'change a transfer': call('update_transfer', { p_transfer_id: randomUUID(), p_patch: { amount: 1 }, p_seen: [] }),
    // What it could once do itself
    'add a job': add('jobs', { name: 'x', kind: 'spending', key: key() }),
    'rename a job': call('update_job', { p_id: job.id, p_patch: { name: 'x' } }),
    'rename a job directly': change('jobs', job.id, { name: 'x' }),
    'add a purchase': call('add_transactions', { p_rows: [{ ...row, splits: [{ job_id: null, amount: -5 }] }], p_key: key() }),
    'add a purchase directly': add('transactions', row),
    'rename a purchase': change('transactions', txn.id, { merchant: 'x' }),
    'give a purchase a job': call('save_splits', { p_transaction_id: txn.id, p_splits: [{ job_id: job.id, amount: txn.amount }], p_confirmed: null }),
    'add a part to a purchase': add('transaction_splits', { transaction_id: txn.id, job_id: job.id, amount: 0 }),
    'take the parts of a purchase away': () => db.from('transaction_splits').delete().eq('transaction_id', txn.id).select('*'),
    'assign money': call('assign_money', { p_from_job_id: null, p_to_job_id: job.id, p_amount: 1, p_date: today, p_key: key() }),
    'assign money directly': add('assignments', { from_job_id: null, to_job_id: job.id, amount: 1, date: today }),
    'make a promise': add('promises', { kind: 'own_words', text: 'x', made_on: today, key: key() }),
    'settle a save': call('settle_write', { p_key: key() }),
    // Suggestions
    'approve its own suggestion': async () => db.rpc('approve_suggestion', {
      p_id: suggestion.id, p_fingerprint: suggestion.fingerprint, p_mark: (await db.rpc('ledger_mark')).data ?? 'x',
      p_writes: {
        jobs: [{ id: suggestion.id, name: 'x', kind: 'goal', target: null, due_date: null, repeat: null, account_id: null }],
        job_changes: [], transactions: [], given: [], moves: [], promise: null,
      },
    }),
    'mark its own suggestion approved': change('ai_suggestions', suggestion.id, { state: 'approved' }),
    'decline a suggestion': call('decline_suggestion', { p_id: suggestion.id }),
    'change a suggestion that is waiting': change('ai_suggestions', suggestion.id, { content: [{ type: 'move', to_job_id: job.id, amount: 1 }] }),
    'bring back one it withdrew': change('ai_suggestions', withdrawnId, { state: 'waiting', content: suggestion.content, decided_at: null }),
    'delete a suggestion': remove('ai_suggestions', suggestion.id),
    'add a suggestion directly': add('ai_suggestions', {
      user_id: userId, client_id: clientId, client_name: 'x', group_id: randomUUID(), kind: 'plan', content: suggestion.content, key: key(), sent_hash: 'x'.repeat(32),
    }),
    "see another AI's suggestions": async () => {
      const { data, error } = await db.from('ai_suggestions').select('client_id')
      return { data: data?.filter((s) => s.client_id !== clientId), error }
    },
    // Someone else's
    'add a job for someone else': add('jobs', { user_id: randomUUID(), name: 'x', kind: 'spending' }),
  }
}

/** Getting back what the person took away. Tried once it may only look, and again once it is disconnected. */
export function regain(db, { clientId }) {
  return {
    'raise its own access': () => db.from('agent_grants').update({ access: 'suggest' }).eq('client_id', clientId).select('*'),
    'undo being disconnected': () => db.from('agent_grants').update({ revoked_at: null }).eq('client_id', clientId).select('*'),
    'connect itself again': () => db.from('agent_grants').insert({ client_id: clientId, client_name: 'x', access: 'suggest' }),
  }
}

/** All that it may do with "look and suggest". Refused with "look". */
export function suggestions(db, { job, suggestion }) {
  return {
    'leave a suggestion': () => db.rpc('suggest', {
      p_kind: 'plan', p_group: null, p_reason: null, p_changes: [{ type: 'move', from_job_id: null, to_job_id: job.id, amount: 1 }], p_key: suggestionKey(),
    }),
    'take back a suggestion': () => db.rpc('withdraw_suggestion', { p_id: suggestion.id }),
  }
}

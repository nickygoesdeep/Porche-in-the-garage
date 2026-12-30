import type { SupabaseClient } from '@supabase/supabase-js'
import * as fc from 'fast-check'
import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { readChanges, workOut, type Change } from '../../core/src/aiSuggestions.js'
import { jobAvailable, summary } from '../../core/src/ledger.js'
import type { Ledger, Split } from '../../core/src/types.js'
import { loadAgentCall, loadStanding } from '../../data/agentLog.js'
import { disconnectAgent } from '../../data/agents.js'
import { approveSuggestion, loadSuggestions, sendSuggestion, type AiSuggestion, type SuggestionKind } from '../../data/aiSuggestions.js'
import { loadMark } from '../../data/checkins.js'
import { loadLedger } from '../../data/loadLedger.js'
import { loadConflicts, undoCall, type Choice, type Conflict } from '../../data/undo.js'
import { addTxns, assignMoney, deleteTxn, saveSplits, saveTransfer, updateJob, updateTxn, WriteError, type WriteErrorCode } from '../../data/writes.js'
import { addJob, addTxn, aiKey, assign, DAY, daysAgo, insert, oldChange, refused, seed, START, TODAY, type World } from './fixtures.js'
import { askedWords, choiceWords } from '../../web/src/lib/undoWords.js'
import { createDb, type Caller, type Row, type TestDb } from './harness.js'

let db: TestDb
let w: World
let me: SupabaseClient
let caller: Caller
let ai: SupabaseClient

beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  w = await seed(db)
  me = db.client(w.me)
  caller = await db.connect(w.me, 'suggest')
  ai = db.client(caller)
})

const fails = (call: Promise<unknown>, code: WriteErrorCode, why?: string) =>
  expect(call, why).rejects.toSatisfy((e) => e instanceof WriteError && e.code === code)

const KINDS: Record<Change['type'], SuggestionKind> = {
  add_transaction: 'purchases', give_jobs: 'sorting', add_job: 'plan', change_job: 'plan', move: 'plan', promise: 'promise',
}
const splitRows = (splits: Split[]) => splits.map((s) => ({ job_id: s.jobId, amount: s.amount }))
/** As an AI sends it. */
function toRow(c: Change): Row {
  switch (c.type) {
    case 'add_transaction': return { type: c.type, account_id: c.accountId, date: c.date, amount: c.amount, description: c.description, job_id: c.jobId, in_start: c.inStart }
    case 'give_jobs': return { type: c.type, transaction_id: c.txnId, splits: splitRows(c.splits) }
    case 'add_job': return { type: c.type, name: c.name, kind: c.kind, target: c.target, due_date: c.dueDate, repeat: c.repeat, account_id: c.accountId }
    case 'change_job': {
      const patch = Object.fromEntries(Object.entries(c.patch).map(([field, value]) => [field === 'dueDate' ? 'due_date' : field, value]))
      return { type: c.type, job_id: c.jobId, fields: Object.keys(patch), ...patch }
    }
    case 'move': return { type: c.type, from_job_id: c.fromJobId, to_job_id: c.toJobId, amount: c.amount }
    case 'promise': return { type: c.type, kind: c.kind, account_id: c.kind === 'pay_debt' ? c.targetId : null, job_id: c.kind === 'pay_debt' ? null : c.targetId, amount: c.amount, text: c.text }
  }
}
const purchase = (over: Partial<Extract<Change, { type: 'add_transaction' }>> = {}): Change =>
  ({ type: 'add_transaction', accountId: w.checking, date: daysAgo(1), amount: -500, description: 'Corner Cafe', jobId: null, inStart: null, ...over })
const sort = (txnId: string, jobId: string | null, amount = -500): Change => ({ type: 'give_jobs', txnId, splits: [{ jobId, amount }] })
const move = (toJobId: string | null, amount: number, fromJobId: string | null = null): Change => ({ type: 'move', fromJobId, toJobId, amount })
const newJob: Change = { type: 'add_job', name: 'Trip', kind: 'goal', target: null, dueDate: null, repeat: null, accountId: null }

const workOn = (changes: Change[], l: Ledger, suggestionId = 'new') =>
  workOut(changes, l, { today: TODAY, suggestionId, hasOpenPromise: false, waitingJobs: new Map() })
const find = async (id: string) => (await loadSuggestions(me, [id]))[0]!
async function press(s: AiSuggestion): Promise<void> {
  const mark = await loadMark(me)
  const { writes, problems } = workOn(readChanges(s.content)!, await loadLedger(me), s.id)
  expect(problems).toEqual([])
  await approveSuggestion(me, { id: s.id, fingerprint: s.fingerprint!, mark, writes })
}
/** Sends one and approves it. Its id is also that of the call in the log. */
async function approve(...changes: Change[]): Promise<string> {
  const { id } = await sendSuggestion(ai, { kind: KINDS[changes[0]!.type], group: null, reason: null, changes: changes.map(toRow) }, aiKey())
  await press(await find(id))
  return id
}

const TABLES = ['accounts', 'jobs', 'assignments', 'transactions', 'transaction_splits', 'promises', 'merchant_rules'] as const
/** Every row of this person's own records, whole. */
async function rows(): Promise<Record<string, Row[]>> {
  const all: Record<string, Row[]> = {}
  for (const t of TABLES) all[t] = await db.owner(`select to_jsonb(t) as row from ${t} t where user_id = $1 order by id`, [w.me.sub])
  return all
}
const log = () => db.owner('select id, call_id, before, after from agent_actions where user_id = $1 order by id', [w.me.sub])
const txns = async () => (await loadLedger(me)).txns
const txn = async (id: string) => (await txns()).find((t) => t.id === id)!
const job = async (id: string) => (await loadLedger(me)).jobs.find((j) => j.id === id)!
/** The purchases that a call added, in order. */
const added = async (callId: string): Promise<string[]> =>
  (await loadAgentCall(me, callId))!.changes.filter((c) => c.table === 'transactions' && c.before === null).map((c) => c.after!.id)
const isUndone = async (callId: string) => (await loadAgentCall(me, callId))!.undoneAt !== null

const choose = (conflicts: Conflict[], keep: boolean): Choice[] => conflicts.map(({ table, id, now }) => ({ table, id, now, keep }))
const undo = async (callId: string, keep: boolean) => undoCall(me, callId, choose(await loadConflicts(me, callId), keep))
/** Expects it to be refused, and nothing to be different after it. */
async function changesNothing(call: () => Promise<unknown>, code: WriteErrorCode, why?: string) {
  const before = [await rows(), await log()]
  await fails(call(), code, why)
  expect([await rows(), await log()], why).toEqual(before)
}
/** As before the call, but for these rows. */
const without = (all: Record<string, Row[]>, ...ids: string[]) =>
  Object.fromEntries(Object.entries(all).map(([t, list]) => [t, list.filter(({ row }) => !ids.includes(row.id) && !ids.includes(row.transaction_id))]))

describe('undoing what nobody has touched', () => {
  it('approve then undo leaves every row as it was', async () => {
    const own = await db.as(w.me, async (sql) => {
      await assign(sql, null, w.dining, 20_000)
      const id = async (row: Promise<Row>) => (await row).id as string
      const bill = await id(addJob(sql, 'Power', { kind: 'bill', target: 9_000, due_date: daysAgo(40), repeat: 'monthly' }))
      const txns = [
        await id(addTxn(sql, w.checking, -9_000, { date: daysAgo(38), confirmed: true }, [[bill, -9_000]])),
        await id(addTxn(sql, w.checking, -9_000, { confirmed: true }, [[w.dining, -4_000], [w.rent, -5_000]])),
        await id(addTxn(sql, w.visa, -9_000)),
      ]
      return { bill, txns, goal: await id(addJob(sql, 'Bike', { kind: 'goal', target: 30_000 })), car: (await insert(sql, 'accounts', { name: 'Car', kind: 'loan', start_date: START, start_balance: -90_000 })).id as string }
    })
    const amount = fc.integer({ min: 1, max: 9_000 })
    const jobId = fc.constantFrom(null, w.rent, w.dining, own.bill, own.goal)
    const name = fc.constantFrom('Trip', 'Water', 'Power and light')
    const target = fc.option(amount)
    const dueDate = fc.option(fc.integer({ min: -90, max: 90 }).map(daysAgo))
    const repeat = fc.constantFrom('weekly' as const, 'monthly' as const, 'yearly' as const, null)
    const each: Record<SuggestionKind, fc.Arbitrary<Change[]>> = {
      purchases: fc.array(fc.record({
        type: fc.constant('add_transaction' as const), accountId: fc.constantFrom(w.checking, w.visa, w.amex, w.loan, w.fund), jobId, inStart: fc.boolean(),
        date: fc.constantFrom(START, '2025-12-31', DAY, TODAY), amount: fc.oneof(amount, amount.map((n) => -n)), description: fc.constantFrom('Corner Cafe', 'Refund'),
      }), { minLength: 1, maxLength: 6 }),
      sorting: fc.uniqueArray(fc.record({ txnId: fc.constantFrom(...own.txns), first: amount, ids: fc.tuple(jobId, jobId) }), { minLength: 1, maxLength: 3, selector: (x) => x.txnId })
        .map((all) => all.map(({ txnId, first, ids }): Change => ({
          type: 'give_jobs', txnId, splits: [{ jobId: ids[0], amount: -first }, { jobId: ids[1], amount: first - 9_000 }].filter((s) => s.amount !== 0),
        }))),
      plan: fc.array(fc.oneof(
        fc.record({ type: fc.constant('move' as const), fromJobId: jobId, toJobId: jobId, amount }),
        fc.record({ type: fc.constant('change_job' as const), jobId: fc.constantFrom(w.rent, own.bill, own.goal), patch: fc.record({ name, target, dueDate, repeat }, { requiredKeys: ['name'] }) }),
        fc.record({ type: fc.constant('add_job' as const), name, kind: fc.constantFrom('bill' as const, 'goal' as const, 'spending' as const), target, dueDate, repeat, accountId: fc.constant(null) }),
        fc.record({ type: fc.constant('add_job' as const), name, kind: fc.constant('debt' as const), target: fc.constant(null), dueDate, repeat: fc.constant(null), accountId: fc.constant(own.car) }),
      ), { minLength: 1, maxLength: 6 }),
      promise: fc.oneof(
        fc.record({ kind: fc.constant('pay_debt' as const), targetId: fc.constantFrom(w.visa, w.loan), amount, text: fc.constant(null) }),
        fc.record({ kind: fc.constant('save' as const), targetId: fc.constant(own.goal), amount, text: fc.constant(null) }),
        fc.record({ kind: fc.constant('limit' as const), targetId: fc.constant(w.dining), amount, text: fc.constant(null) }),
        fc.record({ kind: fc.constant('own_words' as const), targetId: fc.constant(null), amount: fc.constant(null), text: fc.constant('Cook at home') }),
      ).map((p): Change[] => [{ type: 'promise', ...p }]),
    }
    const before = await rows()
    const l = await loadLedger(me)
    const done: Record<string, number> = {}
    await fc.assert(fc.asyncProperty(fc.record(each), async (all) => {
      for (const [kind, changes] of Object.entries(all)) {
        // Only what can be approved, with room for one new job.
        const known = changes.filter((c, i) => c.type !== 'add_job' || changes.findIndex((o) => o.type === 'add_job') === i)
        const { problems } = workOn(known, l)
        const good = known.filter((_, i) => !problems.some((p) => p.index === i))
        if (good.length === 0 || workOn(good, l).problems.length > 0) continue
        const id = await approve(...good)
        const entries = await log()
        // A purchase can be given the job it had.
        if (JSON.stringify(await rows()) !== JSON.stringify(before)) for (const c of good) done[c.type] = (done[c.type] ?? 0) + 1
        expect(await loadConflicts(me, id)).toEqual([])
        await undoCall(me, id, [])
        expect(await rows(), kind).toEqual(before)
        // None of it was an AI's doing.
        expect(await log()).toEqual(entries)
        expect((await find(id)).state).toBe('undone')
      }
    }), { numRuns: 30, seed: 20261229 })
    for (const type of Object.keys(KINDS)) expect(done[type] ?? 0, type).toBeGreaterThan(4)
  }, 60_000)

  it("marks the suggestion undone, and it can't be approved again", async () => {
    const id = await approve(purchase())
    const s = await find(id)
    await undoCall(me, id, [])
    expect(await find(id)).toEqual({ ...s, state: 'undone' })
    expect(await isUndone(id)).toBe(true)
    await changesNothing(() => press(s), 'already_decided')
    // A retry finds it done, whatever has been chosen.
    await undoCall(me, id, [])
    await undoCall(me, id, [{ table: 'jobs', id: w.rent, now: {}, keep: false }])
    expect(await loadConflicts(me, id)).toEqual([])
  })

  it('one that changed nothing can be undone', async () => {
    const bill = (await db.as(w.me, (sql) => addJob(sql, 'Power', { kind: 'bill', target: 9_000, due_date: TODAY, repeat: 'monthly' }))).id as string
    const id = await approve({ type: 'change_job', jobId: bill, patch: { target: 9_000 } })
    expect(await loadAgentCall(me, id)).toBeNull()
    const before = await rows()
    expect(await loadConflicts(me, id)).toEqual([])
    await undoCall(me, id, [])
    expect((await find(id)).state).toBe('undone')
    await undoCall(me, id, [])
    expect(await rows()).toEqual(before)
  })

  it('one from a disconnected AI can be undone', async () => {
    const before = await rows()
    const id = await approve(purchase())
    await disconnectAgent(me, caller.client_id!)
    await undoCall(me, id, [])
    expect(await rows()).toEqual(before)
  })

  it('a call that names it alone, as the app before this one makes, still works', async () => {
    const before = await rows()
    const id = await approve(purchase())
    expect((await me.rpc('undo_agent_action', { p_call_id: id })).error).toBeNull()
    expect(await rows()).toEqual(before)
  })

  it('takes money back that has since been spent, and leaves the job overspent, as removing an assignment does', async () => {
    const id = await approve(move(w.dining, 2_000))
    await db.as(w.me, (sql) => addTxn(sql, w.checking, -1_500, {}, [[w.dining, -1_500]]))
    await undoCall(me, id, [])
    const l = await loadLedger(me)
    expect(l.assignments).toEqual([])
    expect([jobAvailable(l, w.dining), summary(l).noJobYet]).toEqual([-1_500, 98_500])
  })

  describe('when it would leave the jobs with more than there is', () => {
    const by = (fromJobId: string | null, toJobId: string | null, amount: number) => assignMoney(me, { fromJobId, toJobId, amount, date: DAY, key: randomUUID() })
    const spend = (jobId: string | null, amount: number) => db.as(w.me, (sql) => addTxn(sql, w.checking, -amount, {}, [[jobId, -amount]]))
    const free = async () => summary(await loadLedger(me)).noJobYet
    /** Expects to be asked about this amount, whatever they said yes to before, and nothing to be different after it. */
    async function asks(id: string, amount: number, choices: Choice[] = [], agreed?: number) {
      const before = [await rows(), await log(), await find(id)]
      expect(await undoCall(me, id, choices, agreed)).toBe(amount)
      expect([await rows(), await log(), await find(id)]).toEqual(before)
    }
    /** Expects a yes to this amount to undo it, and to leave just that. */
    async function agrees(id: string, amount: number, choices: Choice[] = []) {
      expect(await undoCall(me, id, choices, amount)).toBeNull()
      expect([await free(), await isUndone(id), (await find(id)).state]).toEqual([-amount, true, 'undone'])
    }
    let trip: string
    beforeEach(async () => {
      trip = (await db.as(w.me, (sql) => addJob(sql, 'Trip'))).id as string
    })

    it('asks when it covered an overspent job, and is undone at once', async () => {
      await by(null, w.rent, 60_000)
      await by(null, w.dining, 40_000)
      await spend(w.dining, 50_000)
      const before = await rows()
      const id = await approve(move(w.dining, 10_000, w.rent))
      await asks(id, 10_000)
      await agrees(id, 10_000)
      expect(await rows()).toEqual(before)
    })

    it('asks when what covering freed was given away', async () => {
      await by(null, w.rent, 50_000)
      await by(null, w.dining, 40_000)
      await spend(w.dining, 50_000)
      const id = await approve(move(w.dining, 10_000, w.rent))
      await by(null, trip, 10_000)
      await asks(id, 10_000)
      await agrees(id, 10_000)
    })

    it('asks when what it freed was given away by sorting income', async () => {
      const { id: income } = await db.as(w.me, (sql) => addTxn(sql, w.checking, 10_000, {}, [[null, 10_000]]))
      await by(null, w.rent, 60_000)
      await by(null, w.dining, 50_000)
      const id = await approve(move(null, 10_000, w.rent))
      await saveSplits(me, { txnId: income as string, splits: [{ jobId: trip, amount: 10_000 }] })
      await asks(id, 10_000)
      await agrees(id, 10_000)
    })

    it('asks when the job it went to passed on its own money and spent the rest', async () => {
      await by(null, w.rent, 60_000)
      await by(null, w.dining, 40_000)
      const id = await approve(move(w.dining, 10_000, w.rent))
      await by(w.dining, trip, 40_000)
      await spend(w.dining, 10_000)
      await asks(id, 10_000)
      await agrees(id, 10_000)
    })

    it('asks about two moves in one call together', async () => {
      await by(null, w.rent, 40_000)
      await by(null, w.dining, 60_000)
      const id = await approve(move(w.dining, 10_000, w.rent), move(null, 10_000, w.rent))
      await by(w.dining, trip, 70_000)
      await spend(null, 10_000)
      await asks(id, 20_000)
      await agrees(id, 20_000)
    })

    it('asks when a purchase goes back to having no job', async () => {
      const { id: bought } = await spend(null, 5_000)
      const id = await approve(sort(bought as string, w.dining, -5_000))
      await by(null, w.dining, 5_000)
      await by(null, w.rent, 95_000)
      await asks(id, 5_000)
      await agrees(id, 5_000)
      expect((await txn(bought as string)).splits).toEqual([{ jobId: null, amount: -5_000 }])
    })

    it('asks when added income goes, by how much is missing in all, and only from the first cent', async () => {
      const id = await approve(purchase({ amount: 10_000 }))
      await by(null, w.rent, 100_000)
      const { id: over } = await by(null, w.dining, 1)
      await asks(id, 1)
      await db.as(w.me, (sql) => sql('delete from assignments where id = $1', [over]))
      await spend(null, 15_000)
      expect(await free()).toBe(-5_000)
      await asks(id, 15_000)
      await agrees(id, 15_000)
    })

    it('asks nothing when it leaves just enough', async () => {
      const id = await approve(purchase({ amount: 10_000 }))
      await by(null, w.rent, 100_000)
      expect(await undoCall(me, id, [])).toBeNull()
      expect([await free(), await isUndone(id)]).toEqual([0, true])
    })

    it('asks nothing when it leaves as much or more with no job, though that stays below zero', async () => {
      await by(null, w.rent, 50_000)
      const [give, between] = [await approve(move(w.dining, 2_000)), await approve(move(w.dining, 1_000, w.rent))]
      await spend(null, 60_000)
      expect(await free()).toBe(-12_000)
      expect(await undoCall(me, between, [])).toBeNull()
      expect(await free()).toBe(-12_000)
      expect(await undoCall(me, give, [])).toBeNull()
      expect(await free()).toBe(-10_000)
    })

    it('works the amount out from what they chose to keep', async () => {
      const id = await approve(purchase({ amount: 10_000 }), purchase({ amount: 7_000 }))
      for (const t of await added(id)) await updateTxn(me, t, { confirmed: true })
      await by(null, w.rent, 117_000)
      const conflicts = await loadConflicts(me, id)
      const but = (kept: number) => conflicts.map(({ table, id: row, now }) => ({ table, id: row, now, keep: now.amount === kept }))
      await asks(id, 17_000, choose(conflicts, false))
      await asks(id, 7_000, but(10_000))
      await asks(id, 10_000, but(7_000))
      await agrees(id, 10_000, but(7_000))
      expect((await txns()).map((t) => t.amount)).toEqual([7_000])
    })

    it('asks again when the amount is another by then, more or less, but not when there is enough', async () => {
      const id = await approve(purchase({ amount: 10_000 }))
      await by(null, w.rent, 110_000)
      await asks(id, 10_000)
      const { id: later } = await spend(null, 1_000)
      await asks(id, 11_000, [], 10_000)
      await deleteTxn(me, await txn(later as string))
      await asks(id, 10_000, [], 11_000)
      await by(w.rent, null, 10_000)
      expect(await undoCall(me, id, [], 10_000)).toBeNull()
      expect(await free()).toBe(0)
    })

    it('a yes does not stand in for a choice', async () => {
      const id = await approve(purchase({ amount: 10_000 }))
      await by(null, w.rent, 110_000)
      await updateTxn(me, (await added(id))[0]!, { confirmed: true })
      await changesNothing(() => undoCall(me, id, [], 10_000), 'changed_since')
    })

    it('is refused for the app before this one, which cannot ask, and for an AI', async () => {
      const id = await approve(purchase({ amount: 10_000 }))
      await by(null, w.rent, 110_000)
      const before = [await rows(), await log()]
      expect((await me.rpc('undo_agent_action', { p_call_id: id })).error).toMatchObject({ code: 'P0001', message: 'cannot_undo', details: null })
      expect([await rows(), await log()]).toEqual(before)
      for (const agreed of [0, 10_000]) await changesNothing(() => undoCall(ai, id, [], agreed), 'not_allowed')
    })
  })

  it('gives money back, or leaves it where it is, even when there is less than none', async () => {
    const give = await approve(move(w.dining, 60_000))
    const between = await approve(move(w.rent, 10_000, w.dining))
    const buy = await approve(purchase({ amount: -500 }))
    // The rent takes it all, and then a bill nobody had set money aside for leaves less than none.
    await assignMoney(me, { fromJobId: null, toJobId: w.rent, amount: 39_500, date: DAY, key: randomUUID() })
    await db.as(w.me, (sql) => addTxn(sql, w.checking, -30_000))
    const free = async () => summary(await loadLedger(me)).noJobYet
    expect(await free()).toBe(-30_000)
    await undoCall(me, between, [])
    expect(await free()).toBe(-30_000)
    await undoCall(me, give, [])
    expect(await free()).toBe(30_000)
    await undoCall(me, buy, [])
    expect(await free()).toBe(30_500)
  })

  it('an entry logged before a column was added can still be undone', async () => {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500))).id as string
    const before = await rows()
    const calls: [Change, string][] = [
      [purchase({ jobId: w.dining }), 'adjustment'], [sort(own, w.dining), 'imported_as'], [sort(own, w.dining), 'merchant'],
      [{ type: 'change_job', jobId: w.rent, patch: { target: 700 } }, 'payments_after'], [newJob, 'payments_after'],
      [{ type: 'promise', kind: 'own_words', targetId: null, amount: null, text: 'Cook at home' }, 'decided_by'],
    ]
    for (const [change, column] of calls) {
      const real = await approve(change)
      const old = randomUUID()
      await db.owner(
        `insert into agent_actions (user_id, call_id, client_id, client_name, table_name, row_id, before, after)
         select user_id, $2, client_id, client_name, table_name, row_id, before - $3, after - $3 from agent_actions where call_id = $1 order by id`,
        [real, old, column],
      )
      expect(await loadConflicts(me, old), column).toEqual([])
      await undoCall(me, old, [])
      expect(await rows(), column).toEqual(before)
    }
  })

  it('keeps what an entry in the old shape says nothing about', async () => {
    const id = await approve({ type: 'change_job', jobId: w.rent, patch: { target: 700 } })
    const old = randomUUID()
    await db.owner(
      `insert into agent_actions (user_id, call_id, client_id, client_name, table_name, row_id, before, after)
       select user_id, $2, client_id, client_name, table_name, row_id, before - 'name', after - 'name' from agent_actions where call_id = $1`,
      [id, old],
    )
    await updateJob(me, w.rent, { name: 'Home' }, { today: TODAY })
    await undoCall(me, old, [])
    expect(await job(w.rent)).toMatchObject({ name: 'Home', target: null })
  })
})

describe('undoing what the person has changed since', () => {
  /** Two purchases, the first renamed since, one of the person's own given another job since, and a job with another target. */
  async function changed() {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500, { merchant: 'Bakery' }))).id as string
    const before = await rows()
    const add = await approve(purchase({ jobId: w.dining }), purchase({ amount: -700 }))
    const [renamed, same] = (await added(add)) as [string, string]
    await updateTxn(me, renamed, { merchant: 'By hand' })
    const give = await approve(sort(own, w.dining))
    await saveSplits(me, { txnId: own, splits: [{ jobId: w.rent, amount: -300 }, { jobId: null, amount: -200 }] })
    const edit = await approve({ type: 'change_job', jobId: w.rent, patch: { target: 700 } })
    await updateJob(me, w.rent, { target: 800 }, { today: TODAY })
    return { own, before, add, renamed, same, give, edit }
  }

  it('lists what the person changed since, and changes nothing until each has an answer', async () => {
    const { own, add, renamed, give, edit } = await changed()
    const [first] = await loadConflicts(me, add)
    const whole = (await db.owner('select to_jsonb(t) as row from transactions t where id = $1', [renamed]))[0]!.row
    const parts = { splits: [{ job_id: w.dining, amount: -500 }] }
    expect(first).toEqual({
      table: 'transactions', id: renamed, canPutBack: true, isOnlyChecked: false, leftAs: { ...whole, ...parts, merchant: 'Corner Cafe' }, now: { ...whole, ...parts },
    })
    expect(await loadConflicts(me, add)).toHaveLength(1)
    expect(await loadConflicts(me, give)).toEqual([{
      table: 'transactions', id: own, canPutBack: true, isOnlyChecked: false,
      leftAs: expect.objectContaining({ merchant: 'Bakery', splits: [{ job_id: w.dining, amount: -500 }] }),
      now: expect.objectContaining({ merchant: 'Bakery', splits: [{ job_id: w.rent, amount: -300 }, { job_id: null, amount: -200 }] }),
    }])
    expect(await loadConflicts(me, edit)).toEqual([{
      table: 'jobs', id: w.rent, canPutBack: true, isOnlyChecked: false, leftAs: expect.objectContaining({ target: 700 }), now: expect.objectContaining({ target: 800 }),
    }])
    for (const call of [add, give, edit]) {
      await changesNothing(() => undoCall(me, call, []), 'changed_since')
      expect(await isUndone(call)).toBe(false)
    }
    expect((await find(add)).state).toBe('approved')
  })

  it('keeps theirs, and puts the rest back', async () => {
    const { own, before, add, renamed, same, give, edit } = await changed()
    const theirs = await rows()
    for (const call of [add, give, edit]) {
      await undo(call, true)
      expect(await isUndone(call)).toBe(true)
      expect((await find(call)).state).toBe('undone')
    }
    const now = await rows()
    expect(now).toEqual(without(theirs, same))
    expect(without(now, renamed, own, w.rent)).toEqual(without(before, own, w.rent))
  })

  it('or puts the old one back', async () => {
    const { before, add, give, edit } = await changed()
    for (const call of [add, give, edit]) await undo(call, false)
    expect(await rows()).toEqual(before)
  })

  it('puts back all that they changed about a purchase, not only its job', async () => {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500, { date: START, counted: true, merchant: 'Bakery' }))).id as string
    const before = await rows()
    const id = await approve(sort(own, w.dining))
    await updateTxn(me, own, { date: DAY, description: 'Bread', merchant: 'Baker', confirmed: false })
    await undo(id, false)
    expect(await rows()).toEqual(before)
  })

  it('is refused if it changed again after they chose', async () => {
    const { add, renamed, edit } = await changed()
    const [ofAdd, ofEdit] = [await loadConflicts(me, add), await loadConflicts(me, edit)]
    await saveSplits(me, { txnId: renamed, splits: [{ jobId: w.rent, amount: -500 }] })
    await updateJob(me, w.rent, { name: 'Home' }, { today: TODAY })
    for (const keep of [true, false]) {
      await changesNothing(() => undoCall(me, add, choose(ofAdd, keep)), 'changed_since')
      await changesNothing(() => undoCall(me, edit, choose(ofEdit, keep)), 'changed_since')
    }
    // Back to what the AI left is a change too, and so is deleting it.
    await updateJob(me, w.rent, { name: 'Rent', target: 700 }, { today: TODAY })
    await changesNothing(() => undoCall(me, edit, choose(ofEdit, true)), 'changed_since')
    await deleteTxn(me, await txn(renamed))
    await changesNothing(() => undoCall(me, add, choose(ofAdd, true)), 'changed_since')
  })

  it('takes one answer for each thing it listed, and no others', async () => {
    const { add, renamed, same } = await changed()
    const [c] = await loadConflicts(me, add)
    const answer = { table: c!.table, id: c!.id, now: c!.now, keep: true }
    const other = { table: 'transactions' as const, id: same, now: { ...c!.now, id: same }, keep: true }
    for (const wrong of [[answer, answer], [answer, { ...answer, keep: false }], [answer, other], [other], [{ ...answer, table: 'jobs' as const }]]) {
      await changesNothing(() => undoCall(me, add, wrong), 'changed_since', JSON.stringify(wrong))
    }
    for (const odd of [{}, 'Secret', null, ['Secret'], [{ ...answer, id: 'Secret' }], [{ ...answer, keep: 'Secret' }], [{ ...answer, keep: null }]]) {
      const why = JSON.stringify(odd)
      const { error } = await me.rpc('undo_agent_action', { p_call_id: add, p_choices: odd })
      expect(error, why).toMatchObject({ code: 'P0001', message: 'invalid', details: null })
    }
    expect((await txn(renamed)).merchant).toBe('By hand')
  })

  it('lists an added purchase that they checked, and says that nothing else about it is different', async () => {
    const before = await rows()
    const id = await approve(purchase({ jobId: w.dining }), purchase({ accountId: w.visa, amount: 5_000, description: 'Payment' }), purchase({ amount: -700 }), purchase({ amount: -800 }))
    const [bought, paid, renamed, unchecked] = (await added(id)) as [string, string, string, string]
    await updateTxn(me, bought, { confirmed: true, splits: [{ jobId: w.dining, amount: -500 }, { jobId: null, amount: 0 }] })
    // Some of it goes to the old balance, and the rest is a part of its own, as the app saves it.
    await updateTxn(me, paid, { debtPortion: 3_000, splits: [{ jobId: null, amount: 2_000 }, { jobId: null, amount: 3_000 }] })
    await updateTxn(me, renamed, { confirmed: true, merchant: 'By hand' })
    for (const confirmed of [true, false]) await updateTxn(me, unchecked, { confirmed })
    const conflicts = await loadConflicts(me, id)
    expect(new Map(conflicts.map((c) => [c.id, c.isOnlyChecked]))).toEqual(new Map([[bought, true], [paid, true], [renamed, false]]))
    expect(conflicts.every((c) => c.canPutBack)).toBe(true)
    await changesNothing(() => undoCall(me, id, []), 'changed_since')
    const checked = await txn(bought)
    await undoCall(me, id, conflicts.map(({ table, id, now }) => ({ table, id, now, keep: id === bought })))
    expect(await txns()).toEqual([checked])
    await deleteTxn(me, checked)
    expect(await rows()).toEqual(before)
  })

  it('checking one that only got its job does, since that is their work', async () => {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500))).id as string
    const { call } = await oldChange(db, w, async (sql) => {
      await sql('select save_splits($1, $2, null)', [own, JSON.stringify([{ job_id: w.dining, amount: -500 }])])
      // As `propose_jobs` did, whether or not it was checked.
      await sql('update transactions set confirmed = false where id = $1', [own])
    })
    await updateTxn(me, own, { confirmed: true })
    expect(await loadConflicts(me, call)).toMatchObject([{ id: own, canPutBack: true, isOnlyChecked: false }])
  })

  it('asks about one that was given the job it had, once they move it', async () => {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500, {}, [[w.dining, -500]]))).id as string
    const before = await rows()
    const id = await approve(sort(own, w.dining))
    expect(await loadConflicts(me, id)).toEqual([])
    await updateTxn(me, own, { confirmed: true, splits: [{ jobId: w.rent, amount: -500 }] })
    expect(await loadConflicts(me, id)).toMatchObject([{
      id: own, canPutBack: true, isOnlyChecked: false, leftAs: { splits: [{ job_id: w.dining, amount: -500 }] }, now: { splits: [{ job_id: w.rent, amount: -500 }] },
    }])
    await changesNothing(() => undoCall(me, id, []), 'changed_since')
    await undo(id, false)
    expect(await rows()).toEqual(before)
  })

  it('asks nothing about a direct change to one of its parts, and puts only that one back', async () => {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500, {}, [[w.dining, -300], [null, -200]]))).id as string
    const before = await rows()
    const replace = async () => {
      const { call } = await oldChange(db, w, async (sql) => {
        await sql('delete from transaction_splits where transaction_id = $1 and amount = -300', [own])
        await insert(sql, 'transaction_splits', { transaction_id: own, job_id: w.rent, amount: -300 })
      })
      return call
    }
    const first = await replace()
    expect(await loadConflicts(me, first)).toEqual([])
    await undoCall(me, first, [])
    expect(await rows()).toEqual(before)
    // What the other part was is not in the log, so once they have given it new ones the old can't be made whole.
    const second = await replace()
    await saveSplits(me, { txnId: own, splits: [{ jobId: w.dining, amount: -500 }] })
    expect(await loadConflicts(me, second)).toMatchObject([{ id: own, canPutBack: false }])
  })

  it('giving it the same job again is no change', async () => {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500))).id as string
    const before = await rows()
    const id = await approve(sort(own, w.dining))
    for (const jobId of [w.rent, w.dining]) await saveSplits(me, { txnId: own, splits: [{ jobId, amount: -500 }] })
    expect(await loadConflicts(me, id)).toEqual([])
    await undoCall(me, id, [])
    expect(await rows()).toEqual(before)
  })

  it('takes off a part of nothing by itself, since the call wrote no other', async () => {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500, {}, [[w.dining, -500]]))).id as string
    const before = await rows()
    const addNothing = async () => (await oldChange(db, w, (sql) => insert(sql, 'transaction_splits', { transaction_id: own, job_id: w.rent, amount: 0 }))).call
    const first = await addNothing()
    expect(await loadConflicts(me, first)).toEqual([])
    await undoCall(me, first, [])
    expect(await rows()).toEqual(before)
    const second = await addNothing()
    await saveSplits(me, { txnId: own, splits: [{ jobId: w.dining, amount: -200 }, { jobId: null, amount: -300 }] })
    const theirs = await rows()
    expect(await loadConflicts(me, second)).toMatchObject([{ id: own, canPutBack: true }])
    await undo(second, false)
    expect(await rows()).toEqual(theirs)
  })

  it('skips one they deleted', async () => {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500))).id as string
    const before = await rows()
    const add = await approve(purchase(), purchase({ amount: -700 }))
    await deleteTxn(me, await txn((await added(add))[0]!))
    const give = await approve(sort(own, w.dining))
    await deleteTxn(me, await txn(own))
    const plan = await approve(newJob, move(w.rent, 300), move(w.dining, 400))
    await db.as(w.me, (sql) => sql('delete from jobs where id = $1', [plan]))
    await db.as(w.me, (sql) => sql('delete from assignments where amount = 300'))
    for (const call of [add, give, plan]) {
      expect(await loadConflicts(me, call)).toEqual([])
      await undoCall(me, call, [])
      expect(await isUndone(call)).toBe(true)
    }
    expect(await rows()).toEqual(without(before, own))
  })

  it('unlinks and keeps the other half when an added purchase is now part of a move', async () => {
    const other = (await db.as(w.me, (sql) => addTxn(sql, w.savings, 500, { merchant: 'Deposit' }))).id as string
    const id = await approve(purchase())
    const [out] = (await added(id)) as [string]
    await saveTransfer(me, { outTxnId: out, inTxnId: other })
    const [conflict] = await loadConflicts(me, id)
    expect(conflict).toMatchObject({ id: out, canPutBack: true, leftAs: { transfer_id: null }, now: { transfer_id: expect.any(String) } })
    await undo(id, false)
    expect(await txns()).toEqual([expect.objectContaining({
      id: other, merchant: 'Deposit', transferId: null, confirmed: false, debtPortion: 0, splits: [{ jobId: null, amount: 500 }],
    })])
  })

  it('leaves the move alone when they keep it', async () => {
    const other = (await db.as(w.me, (sql) => addTxn(sql, w.savings, 500))).id as string
    const id = await approve(purchase())
    await saveTransfer(me, { outTxnId: (await added(id))[0]!, inTxnId: other })
    const before = await rows()
    await undo(id, true)
    expect(await rows()).toEqual(before)
  })

  it('undoes both halves of a move they made of two added purchases, or keeps one that is then no longer half of a move', async () => {
    const start = await rows()
    for (const keepsOne of [false, true]) {
      const id = await approve(purchase(), purchase({ accountId: w.savings, amount: 500 }))
      const [out, back] = (await added(id)) as [string, string]
      await saveTransfer(me, { outTxnId: out, inTxnId: back })
      const conflicts = await loadConflicts(me, id)
      expect(conflicts).toHaveLength(2)
      await undoCall(me, id, conflicts.map(({ table, id, now }) => ({ table, id, now, keep: keepsOne && id === back })))
      if (keepsOne) expect(await txns()).toEqual([expect.objectContaining({ id: back, transferId: null, splits: [{ jobId: null, amount: 500 }] })])
      else expect(await rows()).toEqual(start)
    }
  })
})

describe('what the log says was kept', () => {
  const keptOf = async (id: string) => (await loadAgentCall(me, id))!.kept

  it('nothing, some of it or all of it, and it cannot be changed after', async () => {
    const [none, some, all] = [await approve(purchase()), await approve(purchase({ jobId: w.dining }), purchase({ amount: -700 })), await approve(purchase())]
    expect(await keptOf(all)).toBe('none')
    for (const id of [...(await added(some)).slice(0, 1), ...(await added(all))]) await updateTxn(me, id, { merchant: 'By hand' })
    for (const id of [none, some, all]) await undo(id, true)
    expect([await keptOf(none), await keptOf(some), await keptOf(all)]).toEqual(['none', 'some', 'all'])
    const standing = await loadStanding(me, [none, some, all])
    expect([none, some, all].map((id) => standing.get(id)!.kept)).toEqual(['none', 'some', 'all'])
    // The parts of the one they kept are marked with it.
    const marked = await db.owner("select table_name, kept from agent_actions where call_id = $1 order by id", [some])
    expect(marked.filter((r) => r.kept).map((r) => r.table_name)).toEqual(['transactions', 'transaction_splits'])
    await refused(db.as(w.me, (sql) => sql('update agent_actions set kept = false where call_id = $1', [all])), 'already_undone')
    expect(await db.as(caller, (sql) => sql('update agent_actions set kept = true where call_id = $1 returning id', [none]))).toEqual([])
  })

  it('nothing of what they put back or deleted', async () => {
    const id = await approve(purchase(), purchase({ amount: -700 }))
    const [renamed, gone] = (await added(id)) as [string, string]
    await updateTxn(me, renamed, { merchant: 'By hand' })
    await deleteTxn(me, await txn(gone))
    await undo(id, false)
    expect(await keptOf(id)).toBe('none')
  })

  it('all of it, when the rest was gone already', async () => {
    const id = await approve(purchase({ jobId: w.dining }), purchase({ amount: -700, jobId: w.dining }))
    const [renamed, gone] = (await added(id)) as [string, string]
    await updateTxn(me, renamed, { merchant: 'By hand' })
    await deleteTxn(me, await txn(gone))
    await undo(id, true)
    expect(await keptOf(id)).toBe('all')
  })

  it('says of a group whether anything in it was kept, once none of it is left', async () => {
    const send = async (...changes: Change[]) => (await sendSuggestion(ai, { kind: KINDS[changes[0]!.type], group: 'June', reason: null, changes: changes.map(toRow) }, aiKey())).id
    const [first, second] = [await send(purchase()), await send(purchase({ amount: -700 }))]
    for (const id of [first, second]) await press(await find(id))
    await updateTxn(me, (await added(first))[0]!, { merchant: 'By hand' })
    await undo(second, true)
    await undo(first, true)
    expect((await loadAgentCall(me, second))!.group).toMatchObject({ approved: [], hasKept: true })
    const third = await send(purchase())
    await press(await find(third))
    await undo(third, true)
    expect((await loadAgentCall(me, third))!.group).toMatchObject({ approved: [], hasKept: false })
  })
})

describe('what the screen says of half of a transfer', () => {
  type Half = Awaited<ReturnType<typeof txn>>
  /** In the screen's words, but worked out from what the database held before and after. */
  function lost(was: Half, is: Half): string {
    const hasJob = (t: Half) => t.splits.some((p) => p.jobId !== null)
    const all = [
      ...(was.transferId !== null && is.transferId === null ? ['will no longer be linked'] : []),
      ...(hasJob(was) && !hasJob(is) ? ['has no job'] : []),
      ...(was.debtPortion !== 0 && is.debtPortion === 0 ? [was.debtPortion > 0 ? 'no longer comes off the old balance' : 'no longer adds to the old balance'] : []),
      ...(was.confirmed && !is.confirmed ? ['needs checking again'] : []),
    ]
    return new Intl.ListFormat('en-US').format(all)
  }
  const own = async (account: string, amount: number) => (await db.as(w.me, (sql) => addTxn(sql, account, amount))).id as string
  const CARD = ['will no longer be linked, no longer comes off the old balance, and needs checking again', 'will no longer be linked, has no job, and needs checking again'] as const

  for (const goes of ['out', 'in'] as const)
    for (const whose of ['also added', "the person's own"] as const)
      it(`is what happens when the ${goes} half goes and the other is ${whose}`, async () => {
        const isOwn = whose !== 'also added'
        const halves = { out: purchase(), in: purchase({ accountId: w.visa, amount: 500 }) }
        const id = await approve(...(isOwn ? [halves[goes]] : [halves.out, halves.in]))
        const mine = isOwn ? await own(goes === 'out' ? w.visa : w.checking, goes === 'out' ? 500 : -500) : null
        const ids = [...(await added(id)), ...(mine ? [mine] : [])]
        const amounts = new Map((await loadLedger(me)).txns.map((t) => [t.id, t.amount]))
        const out = ids.find((i) => amounts.get(i)! < 0)!
        const back = ids.find((i) => amounts.get(i)! > 0)!
        await saveTransfer(me, { outTxnId: out, inTxnId: back, inDebtPortion: 500, splits: [{ jobId: w.visaDebt, amount: -500 }] })
        const [gone, kept] = goes === 'out' ? [out, back] : [back, out]
        const was = await txn(kept)

        const conflicts = await loadConflicts(me, id)
        expect(conflicts).toHaveLength(isOwn ? 1 : 2)
        const [log, l] = [(await loadAgentCall(me, id))!, await loadLedger(me)]
        const wordsFor = (all: Conflict[], which: string, ...putBack: string[]) =>
          choiceWords(askedWords(all, log, l, TODAY, true).find((a) => a.conflict.id === which)!, new Set(putBack))
        const beside = { old: wordsFor(conflicts, gone, gone).old!.join(' '), mine: isOwn ? null : wordsFor(conflicts, kept, gone).mine }
        // With nothing chosen yet, it says what is so now.
        if (!isOwn) expect(wordsFor(conflicts, kept).mine).toContain('Part of a transfer: Yes')

        await undoCall(me, id, conflicts.map(({ table, id, now }) => ({ table, id, now, keep: id !== gone })))
        const is = await txn(kept)
        const words = lost(was, is)
        expect(words).toBe(CARD[goes === 'out' ? 0 : 1])
        expect(beside.old).toContain(`stays. It ${words}.`)
        if (beside.mine) {
          expect(beside.mine.at(-1)).toBe(`The other half of its transfer goes, so it ${words}.`)
          // Every fact beside it is still one afterwards.
          const after = conflicts.map((c) => (c.id !== kept ? c : {
            ...c, now: { ...c.now, confirmed: is.confirmed, debt_portion: is.debtPortion, transfer_id: is.transferId, splits: splitRows(is.splits) },
          }))
          for (const fact of beside.mine.slice(0, -1)) expect(wordsFor(after, kept).mine).toContain(fact)
        }
      })

  it('says nothing is lost that it never had', async () => {
    const id = await approve(purchase(), purchase({ accountId: w.savings, amount: 500 }))
    const [out, back] = (await added(id)) as [string, string]
    await saveTransfer(me, { outTxnId: out, inTxnId: back })
    await updateTxn(me, out, { confirmed: false })
    const conflicts = await loadConflicts(me, id)
    const asked = askedWords(conflicts, (await loadAgentCall(me, id))!, await loadLedger(me), TODAY, true)
    const { mine } = choiceWords(asked.find((a) => a.conflict.id === out)!, new Set([back]))
    expect(mine).toEqual(['The other half of its transfer goes, so it will no longer be linked.'])
  })
})

describe('what can only be kept', () => {
  it('keeps a new job that is in use, and says so beforehand', async () => {
    const uses: [string, (job: string) => Promise<unknown>][] = [
      ['money', (job) => assignMoney(me, { fromJobId: null, toJobId: job, amount: 5, date: DAY, key: randomUUID() })],
      ['a purchase', (job) => addTxns(me, [{ accountId: w.checking, date: DAY, amount: -5, description: 'x', merchant: 'x', splits: [{ jobId: job, amount: -5 }] }], randomUUID())],
      ['a rule', (job) => db.as(w.me, (sql) => insert(sql, 'merchant_rules', { merchant: `Shop ${job}`, job_id: job }))],
      ['a promise', (job) => db.as(w.me, (sql) => insert(sql, 'promises', { kind: 'save', job_id: job, amount: 5, text: 'x', made_on: TODAY }))],
    ]
    for (const [what, use] of uses) {
      const id = await approve(newJob, move(w.rent, 300))
      expect(await loadConflicts(me, id), what).toEqual([])
      await use(id)
      const conflicts = await loadConflicts(me, id)
      expect(conflicts, what).toMatchObject([{ table: 'jobs', id, canPutBack: false }])
      expect(conflicts[0]!.now, what).toEqual(conflicts[0]!.leftAs)
      await changesNothing(() => undoCall(me, id, []), 'changed_since', what)
      await changesNothing(() => undoCall(me, id, choose(conflicts, false)), 'changed_since', what)
      const before = await rows()
      await undoCall(me, id, choose(conflicts, true))
      // Its own move is gone all the same.
      const moved = before.assignments!.find(({ row }) => row.amount === 300)!.row.id
      expect(await rows(), what).toEqual(without(before, moved))
      expect(await isUndone(id), what).toBe(true)
    }
  })

  it('a new job that something they may keep uses', async () => {
    // Our tools never sent both in one call, but an AI could.
    const { call: call_id, made } = await oldChange(db, w, async (sql) => {
      const { id } = await addJob(sql, 'New')
      return { id: id as string, txn: (await addTxn(sql, w.checking, -200, {}, [[id, -200]])).id as string }
    })
    expect(await loadConflicts(me, call_id)).toEqual([])
    await updateTxn(me, made.txn, { merchant: 'By hand' })
    const conflicts = await loadConflicts(me, call_id)
    expect(conflicts).toMatchObject([{ table: 'jobs', id: made.id, canPutBack: false }, { table: 'transactions', id: made.txn, canPutBack: true }])
    const before = await rows()
    await undoCall(me, call_id, choose(conflicts, true))
    expect(await rows()).toEqual(before)
  })

  it('a purchase with another amount, or that is now part of a move', async () => {
    const own = async () => (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500))).id as string
    const other = (await db.as(w.me, (sql) => addTxn(sql, w.savings, 500))).id as string
    const since: [string, (id: string) => Promise<unknown>][] = [
      ['amount', (id) => updateTxn(me, id, { amount: -600, splits: [{ jobId: w.dining, amount: -600 }] })],
      ['transfer', (id) => saveTransfer(me, { outTxnId: id, inTxnId: other })],
    ]
    for (const [what, change] of since) {
      const [bought, untouched] = [await own(), await own()]
      const id = await approve(sort(bought, w.dining), sort(untouched, w.dining))
      await change(bought)
      const conflicts = await loadConflicts(me, id)
      expect(conflicts, what).toMatchObject([{ id: bought, canPutBack: false }])
      await changesNothing(() => undoCall(me, id, choose(conflicts, false)), 'changed_since', what)
      const kept = await txn(bought)
      await undoCall(me, id, choose(conflicts, true))
      expect(await txn(bought), what).toEqual(kept)
      expect(await txn(untouched), what).toMatchObject({ confirmed: false, splits: [{ jobId: null, amount: -500 }] })
    }
  })

  it('a purchase with another amount that was only renamed', async () => {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500))).id as string
    const { call: call_id } = await oldChange(db, w, (sql) => sql("update transactions set merchant = 'Cafe' where id = $1", [own]))
    await updateTxn(me, own, { amount: -600, splits: [{ jobId: null, amount: -600 }] })
    expect(await loadConflicts(me, call_id)).toMatchObject([{ id: own, canPutBack: false }])
  })

  it('an added purchase that counts in an account they have closed since', async () => {
    const cash = (await db.as(w.me, (sql) => insert(sql, 'accounts', { name: 'Wallet', kind: 'cash', start_date: START, start_balance: 500 }))).id as string
    const id = await approve(purchase({ accountId: cash }), purchase({ accountId: cash, date: '2025-12-31' }), purchase())
    const [counted] = await added(id)
    const before = await rows()
    await db.as(w.me, (sql) => sql('update accounts set archived = true where id = $1', [cash]))
    const conflicts = await loadConflicts(me, id)
    expect(conflicts).toMatchObject([{ id: counted, canPutBack: false }])
    await changesNothing(() => undoCall(me, id, []), 'changed_since')
    await undoCall(me, id, choose(conflicts, true))
    expect((await txns()).map((t) => t.id)).toEqual([counted])
    expect((await rows()).jobs).toEqual(before.jobs)
  })

  it('a purchase that would count again in an account they have closed since', async () => {
    const cash = (await db.as(w.me, (sql) => insert(sql, 'accounts', { name: 'Wallet', kind: 'cash', start_date: START, start_balance: 0 }))).id as string
    const own = (await db.as(w.me, (sql) => addTxn(sql, cash, -500))).id as string
    const id = await approve(sort(own, w.dining))
    await updateTxn(me, own, { date: '2025-12-31' })
    await db.as(w.me, (sql) => sql('update accounts set archived = true where id = $1', [cash]))
    expect(await loadConflicts(me, id)).toMatchObject([{ id: own, canPutBack: false }])
  })

  it('a purchase whose old job they have deleted', async () => {
    const own = (await db.as(w.me, (sql) => addTxn(sql, w.checking, -500, {}, [[w.dining, -500]]))).id as string
    const id = await approve(sort(own, w.rent))
    await db.as(w.me, (sql) => sql('delete from jobs where id = $1', [w.dining]))
    expect(await loadConflicts(me, id)).toMatchObject([{ id: own, canPutBack: false }])
    const before = await rows()
    await undo(id, true)
    expect(await rows()).toEqual(before)
  })

  it('a promise that has its result', async () => {
    const id = await approve({ type: 'promise', kind: 'own_words', targetId: null, amount: null, text: 'Cook at home' })
    await db.owner("update promises set made_on = made_on - 7, made_at = made_at - interval '7 days' where user_id = $1", [w.me.sub])
    await db.as(w.me, (sql) => sql("update promises set result = 'kept', decided_by = 'user'"))
    const conflicts = await loadConflicts(me, id)
    expect(conflicts).toMatchObject([{ table: 'promises', canPutBack: false, leftAs: { result: 'open' }, now: { result: 'kept' } }])
    const before = await rows()
    await undo(id, true)
    expect(await rows()).toEqual(before)
  })
})

describe('who may ask, and what is there', () => {
  it('only the person, for a call of their own', async () => {
    const id = await approve(purchase())
    const { id: waiting } = await sendSuggestion(ai, { kind: 'plan', group: null, reason: null, changes: [toRow(newJob)] }, aiKey())
    const them = db.client((await seed(db)).me)
    for (const run of [loadConflicts, (as: SupabaseClient, call: string) => undoCall(as, call, [])]) {
      await fails(run(ai, id), 'not_allowed')
      await fails(run(them, id), 'not_found')
      for (const none of [randomUUID(), waiting]) await fails(run(me, none), 'not_found')
    }
    await refused(db.as(caller, (sql) => sql('select private.mark_suggestion_undone($1)', [id])), 'not_allowed')
    expect((await find(waiting)).state).toBe('waiting')
    expect((await find(id)).state).toBe('approved')
  })
})

it('what an AI changed itself, before it could only suggest, can still be undone after', async () => {
  let [person, ai, rent, bought] = [randomUUID(), randomUUID(), '', '']
  let call = ''
  const old = await createDb({
    before: {
      file: '20261229000015_ai_only_suggests.sql',
      async run(sql) {
        /** One request, as the API makes it. */
        const as = async <T>(caller: Caller, run: () => Promise<T>): Promise<T> => {
          await sql('begin')
          await sql("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'authenticated', ...caller })])
          await sql('set local role authenticated')
          const made = await run()
          await sql('commit')
          return made
        }
        await sql('insert into auth.users (id) values ($1)', [person])
        await as({ sub: person }, async () => {
          const account = await insert(sql, 'accounts', { name: 'Checking', kind: 'checking', start_date: START, start_balance: 100_000 })
          rent = (await addJob(sql, 'Rent')).id
          bought = (await addTxn(sql, account.id, -500, { confirmed: true })).id
          await insert(sql, 'agent_grants', { client_id: ai, client_name: 'Old AI', access: 'edit' })
        })
        await as({ sub: person, client_id: ai }, async () => {
          await sql('select save_splits($1, $2, null)', [bought, JSON.stringify([{ job_id: rent, amount: -500 }])])
          await assign(sql, null, rent, 700)
        })
        call = (await sql('select distinct call_id from agent_actions'))[0]!.call_id
      },
    },
  })
  const mine = old.client({ sub: person })
  const before = await loadLedger(mine)
  expect(before).toMatchObject({ assignments: [{ amount: 700 }], txns: [{ confirmed: false, splits: [{ jobId: rent }] }] })
  expect(await loadAgentCall(mine, call)).toMatchObject({ agent: 'Old AI', undoneAt: null })
  await undoCall(mine, call, [])
  expect(await loadLedger(mine)).toMatchObject({ assignments: [], txns: [{ id: bought, confirmed: true, splits: [{ jobId: null, amount: -500 }] }] })
  expect((await loadAgentCall(mine, call))!.undoneAt).not.toBeNull()
}, 60_000)

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { readChanges, workOut, type Worked, type Writes } from '../../core/src/aiSuggestions.js'
import type { Ledger } from '../../core/src/types.js'
import { loadAgentCall, loadAgentCalls } from '../../data/agentLog.js'
import { disconnectAgent } from '../../data/agents.js'
import {
  approveSuggestion, declineSuggestion, loadSuggestions, sendSuggestion, withdrawSuggestion, type AiSuggestion, type SuggestionKind,
} from '../../data/aiSuggestions.js'
import { loadMark } from '../../data/checkins.js'
import { loadLedger } from '../../data/loadLedger.js'
import { loadPromises } from '../../data/promises.js'
import { loadConflicts, undoCall } from '../../data/undo.js'
import { updateJob, updateTxn, WriteError, type WriteErrorCode } from '../../data/writes.js'
import { addAccount, addJob, addTxn, aiKey, assign, daysAgo, insert, refused, seed, START, TODAY, type World } from './fixtures.js'
import { createDb, setRowCap, type Caller, type Row, type TestDb } from './harness.js'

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
const find = async (id: string) => (await loadSuggestions(me, [id]))[0]!
const purchase = (over: Row = {}) => ({ type: 'add_transaction', account_id: w.checking, date: daysAgo(1), amount: -500, description: 'Corner Cafe', ...over })
const move = (over: Row = {}) => ({ type: 'move', from_job_id: null, to_job_id: w.rent, amount: 700, ...over })
const promise = (over: Row = {}) => ({ type: 'promise', kind: 'pay_debt', account_id: w.visa, amount: 5_000, ...over })

const KINDS: Record<string, SuggestionKind> = { add_transaction: 'purchases', give_jobs: 'sorting', promise: 'promise' }
const send = async (...changes: Row[]) =>
  find((await sendSuggestion(ai, { kind: KINDS[changes[0]!.type] ?? 'plan', group: null, reason: null, changes }, aiKey())).id)

interface Screen extends Worked {
  s: AiSuggestion
  before: Ledger
  mark: string
}
/** What the person's screen has when they look at one. */
async function look(s: AiSuggestion): Promise<Screen> {
  const mark = await loadMark(me)
  const before = await loadLedger(me)
  return { s, mark, before, ...workOut(readChanges(s.content)!, before, { today: TODAY, suggestionId: s.id, hasOpenPromise: false, waitingJobs: new Map() }) }
}
const press = ({ s, mark, writes }: Screen, over: Partial<{ fingerprint: string; mark: string; writes: Writes }> = {}, as = me) =>
  approveSuggestion(as, { id: s.id, fingerprint: s.fingerprint!, mark, writes, ...over })
/** Sends it, looks at it and approves it. */
async function approve(...changes: Row[]): Promise<Screen> {
  const screen = await look(await send(...changes))
  expect(screen.problems).toEqual([])
  await press(screen)
  return screen
}

/** The same words for the same row, in whatever order its fields were set. */
const words = (row: object) => JSON.stringify(Object.entries(row).toSorted(([a], [b]) => (a < b ? -1 : 1)))
const inOrder = <T extends object>(rows: T[]): T[] => rows.toSorted((a, b) => (words(a) < words(b) ? -1 : 1))
/** Without what the database makes, for the rows that weren't there before. Nor is the order of rows kept anywhere. */
function comparable(l: Ledger, before: Ledger): Ledger {
  const isNew = (rows: { id: string }[], id: string) => !rows.some((r) => r.id === id)
  return {
    accounts: inOrder(l.accounts),
    snapshots: inOrder(l.snapshots),
    jobs: inOrder(l.jobs),
    txns: inOrder(l.txns.map((t) => ({ ...t, splits: inOrder(t.splits), ...(isNew(before.txns, t.id) && { id: 'new', createdAt: '' }) }))),
    assignments: inOrder(l.assignments.map((a) => ({ ...a, ...(isNew(before.assignments, a.id) && { id: 'new', createdAt: '' }) }))),
  }
}

const TABLES = ['jobs', 'assignments', 'transactions', 'transaction_splits', 'promises', 'agent_actions', 'ai_suggestions'] as const
/** Every row of this person in every table that approving can write to. */
async function everything(): Promise<Record<string, Row[]>> {
  const all: Record<string, Row[]> = {}
  for (const t of TABLES) all[t] = await db.owner(`select to_jsonb(t) as row from ${t} t where user_id = $1 order by t::text`, [w.me.sub])
  return all
}
/** Expects it to be refused, and nothing at all to be different after it. */
async function changesNothing(call: () => Promise<unknown>, code: WriteErrorCode, why?: string) {
  const before = await everything()
  await fails(call(), code, why)
  expect(await everything(), why).toEqual(before)
}

describe('approving', () => {
  it('saves everything in it, and the figures are the ones worked out', async () => {
    const { bill, txn, car } = await db.as(w.me, async (sql) => {
      await assign(sql, null, w.dining, 20_000)
      return {
        car: (await addAccount(sql, 'loan', -300_000)).id as string,
        bill: (await addJob(sql, 'Power', { kind: 'bill', target: 9_000, due_date: daysAgo(40), repeat: 'monthly' })).id as string,
        txn: (await addTxn(sql, w.checking, -3_000)).id as string,
      }
    })
    const all: Record<string, Row[]> = {
      'purchases': [
        purchase({ job_id: w.dining }), purchase({ account_id: w.visa, amount: -1_200 }), purchase({ amount: 2_500, description: 'Refund' }),
        // On the first day it counts only if the starting balance doesn't have it, and before then never.
        purchase({ date: START, in_start: true }), purchase({ date: START, in_start: false }), purchase({ date: '2025-12-31' }),
      ],
      'jobs for a purchase': [{ type: 'give_jobs', transaction_id: txn, splits: [{ job_id: w.dining, amount: -1_000 }, { job_id: w.rent, amount: -2_000 }] }],
      'a new job': [{ type: 'add_job', name: 'Trip', kind: 'goal', target: 50_000, due_date: daysAgo(-90) }],
      'a new bill': [{ type: 'add_job', name: 'Water', kind: 'bill', target: 4_000, due_date: daysAgo(-9), repeat: 'quarterly' }],
      'a new debt job': [{ type: 'add_job', name: 'Car', kind: 'debt', account_id: car }],
      'a new spending job': [{ type: 'add_job', name: 'Fun', kind: 'spending', target: 6_000 }],
      'changed jobs': [
        { type: 'change_job', job_id: w.rent, fields: ['name', 'target'], name: 'House', target: 90_000 },
        { type: 'change_job', job_id: bill, fields: ['target', 'due_date'], target: 9_900, due_date: daysAgo(-5) },
      ],
      // The second one can only be made with what the first one brings.
      'moves': [move({ from_job_id: w.dining, amount: 6_000 }), move({ from_job_id: w.rent, to_job_id: null, amount: 4_000 })],
    }
    for (const [name, changes] of Object.entries(all)) {
      const { s, before, after } = await approve(...changes)
      expect(comparable(after, before), name).not.toEqual(comparable(before, before))
      expect(comparable(await loadLedger(me), before), name).toEqual(comparable(after, before))
      expect(await find(s.id), name).toEqual({ ...s, state: 'approved', decidedAt: expect.any(String) })
    }
    const added = await db.owner("select distinct source, confirmed from transactions where user_id = $1 and merchant = 'Corner Cafe'", [w.me.sub])
    expect(added).toEqual([{ source: 'ai', confirmed: false }])
  })

  it('makes each kind of promise, with what must be paid worked out', async () => {
    const goal = await db.as(w.me, async (sql) => {
      await addTxn(sql, w.visa, -2_000)
      return (await addJob(sql, 'Trip', { kind: 'goal' })).id as string
    })
    const all: [Row, object][] = [
      [promise(), { kind: 'pay_debt', targetId: w.visa, amount: 5_000, payTold: 7_000 }],
      [promise({ kind: 'save', account_id: null, job_id: goal }), { kind: 'save', targetId: goal, amount: 5_000, payTold: null }],
      [promise({ kind: 'limit', account_id: null, job_id: w.dining }), { kind: 'limit', targetId: w.dining, amount: 5_000, payTold: null }],
      [{ type: 'promise', kind: 'own_words', text: 'Call about the insurance' }, { kind: 'own_words', targetId: null, amount: null, text: 'Call about the insurance' }],
    ]
    for (const [change, expected] of all) {
      const { s, writes } = await approve(change)
      const text = (writes.promise as { text: string }).text
      expect(await loadPromises(me)).toEqual([expect.objectContaining({ text, ...expected, madeOn: TODAY, result: 'open' })])
      expect((await find(s.id)).state).toBe('approved')
      await db.owner('delete from promises where user_id = $1', [w.me.sub])
    }
  })

  it("a new job has the suggestion's id, and money suggested for it goes there", async () => {
    const job = await send({ type: 'add_job', name: 'Trip', kind: 'goal' })
    // Sent before the job is there.
    const later = await send(move({ to_job_id: job.id, amount: 1_500 }))
    await press(await look(job))
    await press(await look(later))
    const both = await approve({ type: 'add_job', name: 'Bike', kind: 'goal' })
    const ledger = await loadLedger(me)
    expect(ledger.jobs).toEqual(expect.arrayContaining([expect.objectContaining({ id: job.id, name: 'Trip' }), expect.objectContaining({ id: both.s.id, name: 'Bike' })]))
    expect(ledger.assignments).toEqual([expect.objectContaining({ fromJobId: null, toJobId: job.id, amount: 1_500 })])
  })

  it('saves nothing when one part is refused', async () => {
    const closed = (await db.as(w.me, (sql) => addAccount(sql, 'cash', 0, { archived: true }))).id as string
    const screen = await look(await send(purchase(), purchase({ account_id: closed })))
    // The app leaves out what it knows will be refused, so this is one that doesn't.
    const [good] = screen.writes.transactions
    const writes = { ...screen.writes, transactions: [good!, { ...good, account_id: closed }] }
    await changesNothing(() => press(screen, { writes }), 'archived')
    expect(await loadAgentCall(me, screen.s.id)).toBeNull()

    // And a later part takes the earlier ones with it, down to the last.
    const plan = await look(await send({ type: 'add_job', name: 'Trip', kind: 'goal' }))
    const parts: Writes = {
      jobs: plan.writes.jobs,
      job_changes: [{ id: w.rent, patch: { name: 'House' } }],
      transactions: [good!],
      given: [],
      moves: [{ from_job_id: null, to_job_id: w.rent, amount: 100, date: TODAY }, { from_job_id: null, to_job_id: w.rent, amount: 900_000, date: TODAY }],
      promise: null,
    }
    await changesNothing(() => press(plan, { writes: parts }), 'not_enough_money')
    // One at a time: what a later move brings is not there yet.
    const early = [{ from_job_id: w.rent, to_job_id: null, amount: 100, date: TODAY }, { from_job_id: null, to_job_id: w.rent, amount: 100, date: TODAY }]
    await changesNothing(() => press(plan, { writes: { ...parts, moves: early } }), 'not_enough_money')
    const told = { kind: 'pay_debt', account_id: w.visa, job_id: null, amount: 100, text: 'x', pay_told: 101, made_on: TODAY }
    await changesNothing(() => press(plan, { writes: { ...parts, moves: [], promise: told } }), 'figures_changed')
    await press(plan, { writes: { ...parts, moves: [], promise: { ...told, pay_told: 100 } } })
  })

  it('is refused when anything changed since the figures were loaded', async () => {
    const screen = await look(await send(purchase()))
    await updateJob(me, w.dining, { name: 'Eating out' }, { today: TODAY })
    await changesNothing(() => press(screen), 'figures_changed')
    await press(await look(screen.s))
  })

  it("is refused when it isn't what was on screen", async () => {
    const screen = await look(await send(purchase()))
    const other = await send(purchase({ amount: -501 }))
    for (const fingerprint of [other.fingerprint!, null as never]) await changesNothing(() => press(screen, { fingerprint }), 'changed_since')
  })

  it('a second approval changes nothing and says it was decided, as it does for one turned down or taken back', async () => {
    const { s } = await approve(purchase())
    const [declined, withdrawn] = [await send(purchase()), await send(purchase())]
    const screens = [await look(s), await look(declined), await look(withdrawn)]
    await declineSuggestion(me, declined.id)
    await withdrawSuggestion(ai, withdrawn.id)
    // Each with a mark that still holds, so it is the state that stops it.
    for (const screen of screens) await changesNothing(() => press(screen), 'already_decided', screen.s.id)
  })

  it('an AI cannot approve its own, at either access level', async () => {
    const screen = await look(await send(purchase()))
    await changesNothing(() => press(screen, {}, ai), 'not_allowed')
    await db.owner("update agent_grants set access = 'read' where client_id = $1", [caller.client_id])
    await changesNothing(() => press(screen, {}, ai), 'not_allowed')
    await refused(db.as(caller, (sql) => sql('select private.mark_approved($1)', [screen.s.id])), 'not_allowed')
  })

  it("nobody approves another person's", async () => {
    const screen = await look(await send(purchase()))
    const other = db.client((await seed(db)).me)
    await changesNothing(async () => press(screen, { mark: await loadMark(other) }, other), 'not_found')
  })

  it('says there is a promise already when one was made on another device', async () => {
    const screen = await look(await send(promise()))
    await db.as(w.me, (sql) => insert(sql, 'promises', { kind: 'own_words', text: 'Call about the insurance', made_on: TODAY }))
    await changesNothing(() => press(screen), 'promise_open')
  })

  it('refuses what is not the shape it takes, in the usual words, and quotes none of it', async () => {
    const screen = await look(await send({ type: 'add_job', name: 'Trip', kind: 'goal' }))
    const { writes } = screen
    const row = { account_id: w.checking, date: TODAY, amount: -5, description: 'x', merchant: 'x', counted: true, splits: [{ job_id: null, amount: -5 }] }
    const wrong: [unknown, WriteErrorCode?][] = [
      [null], ['Secret'], [[]], [{}], [{ ...writes, jobs: null }], [{ ...writes, moves: {} }], [{ ...writes, more: [] }], [{ ...writes, promise: 'Secret' }],
      [{ ...writes, jobs: ['Secret'] }], [{ ...writes, jobs: [{ ...writes.jobs[0], id: randomUUID() }] }], [{ ...writes, jobs: [{ ...writes.jobs[0], name: ' ' }] }],
      [{ ...writes, transactions: [{ ...row, amount: 'Secret' }] }], [{ ...writes, transactions: [{ ...row, date: '2026-02-30' }] }],
      [{ ...writes, transactions: [{ ...row, amount: 1e30 }] }], [{ ...writes, transactions: [{ ...row, amount: null }] }],
      [{ ...writes, transactions: [{ ...row, splits: 'Secret' }] }], [{ ...writes, transactions: [{ ...row, splits: [{ job_id: randomUUID(), amount: -5 }] }] }],
      [{ ...writes, transactions: [{ ...row, splits: undefined }] }, 'splits_do_not_match'], [{ ...writes, transactions: [{ ...row, account_id: undefined }] }, 'not_found'],
      [{ ...writes, job_changes: [{ id: w.rent }] }], [{ ...writes, given: [{ id: randomUUID(), splits: [] }] }, 'not_found'],
      [{ ...writes, promise: { kind: 'own_words', text: 'Secret', made_on: '2020-01-01' } }],
    ]
    for (const [sent, code = 'invalid'] of wrong) {
      const why = JSON.stringify(sent)
      await changesNothing(() => press(screen, { writes: sent as Writes }), code, why)
      const { error } = await me.rpc('approve_suggestion', { p_id: screen.s.id, p_fingerprint: screen.s.fingerprint, p_mark: screen.mark, p_writes: sent })
      expect(error, why).toMatchObject({ code: 'P0001', message: code, details: null })
    }
    await press(screen)
  })

  it("one from an AI that has since been disconnected can still be approved, and the log has the AI's name", async () => {
    const s = await send(purchase())
    await disconnectAgent(me, caller.client_id!)
    // Its app calls itself something else by now.
    await db.owner("update agent_grants set client_name = 'Another name' where client_id = $1", [caller.client_id])
    await press(await look(s))
    expect(await loadAgentCall(me, s.id)).toMatchObject({ id: s.id, agent: 'Test AI', undoneAt: null, changes: [{ table: 'transactions' }, { table: 'transaction_splits' }] })
  })

  it('an answer that is lost still leaves it approved, once', async () => {
    const screen = await look(await send(purchase()))
    const lossy = createClient('http://localhost', 'test-key', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: async (input, init) => {
          await db.api(w.me, new Request(input, init))
          throw new TypeError('fetch failed')
        },
      },
    })
    await fails(press(screen, {}, lossy), 'failed')
    expect((await find(screen.s.id)).state).toBe('approved')
    await fails(press(screen), 'already_decided')
    expect((await loadLedger(me)).txns).toHaveLength(screen.before.txns.length + 1)
  })
})

describe('the log', () => {
  it("has each row before and after, under the suggestion's id and the AI's name", async () => {
    const [txn] = await db.as(w.me, async (sql) => [await addTxn(sql, w.checking, -3_000)])
    const rows = async (table: string) =>
      new Map((await db.owner(`select id, to_jsonb(t) as row from ${table} t where user_id = $1`, [w.me.sub])).map((r) => [r.id as string, r.row as Row]))
    const all: [string, string[], Row[]][] = [
      ['a job', ['jobs'], [{ type: 'add_job', name: 'Trip', kind: 'goal' }]],
      ['a changed job', ['jobs'], [{ type: 'change_job', job_id: w.rent, fields: ['name'], name: 'House' }]],
      ['a purchase', ['transactions', 'transaction_splits'], [purchase({ job_id: w.dining })]],
      ['jobs for a purchase', ['transaction_splits', 'transactions', 'transaction_splits'], [{ type: 'give_jobs', transaction_id: txn!.id, splits: [{ job_id: w.rent, amount: -3_000 }] }]],
      ['a move', ['assignments'], [move()]],
      ['a promise', ['promises'], [promise()]],
    ]
    for (const [name, tables, changes] of all) {
      const before = new Map(await Promise.all([...new Set(tables)].map(async (t) => [t, await rows(t)] as const)))
      const { s } = await approve(...changes)
      const log = await db.owner('select * from agent_actions where call_id = $1 order by id', [s.id])
      expect(log.map((r) => r.table_name), name).toEqual(tables)
      for (const r of log) {
        expect(r, name).toMatchObject({ user_id: w.me.sub, client_id: caller.client_id, client_name: 'Test AI', undone_at: null })
        expect(r.before, name).toEqual(before.get(r.table_name)!.get(r.row_id) ?? null)
        expect(r.after, name).toEqual((await rows(r.table_name)).get(r.row_id) ?? null)
        expect(r.before ?? r.after, name).not.toBeNull()
      }
    }
    expect((await loadAgentCalls(me, null, 100)).calls).toHaveLength(all.length)
  })

  it('a change the person makes by hand is not logged', async () => {
    const { s, before } = await approve(purchase())
    const added = (await loadLedger(me)).txns.find((t) => !before.txns.some((b) => b.id === t.id))!
    await updateTxn(me, added.id, { merchant: 'By hand' })
    const next = await look(await send(purchase()))
    // Straight after it, in the same session and even the same call.
    await db.as(w.me, async (sql) => {
      await sql('select approve_suggestion($1, $2, $3, $4)', [next.s.id, next.s.fingerprint, next.mark, JSON.stringify(next.writes)])
      await addJob(sql, 'By hand')
    })
    const calls = await db.owner('select call_id, count(*)::int as n from agent_actions where user_id = $1 group by 1 order by min(id)', [w.me.sub])
    expect(calls).toEqual([{ call_id: s.id, n: 2 }, { call_id: next.s.id, n: 2 }])
  })

  it('takes no entry for a suggestion that is decided, or is not theirs, or is not there', async () => {
    const { s: approved } = await approve(purchase())
    const theirs = await seed(db)
    const waiting = await send(purchase())
    const before = await everything()
    for (const [who, id] of [[w.me, approved.id], [w.me, randomUUID()], [theirs.me, waiting.id]] as const) {
      await refused(db.as(who, async (sql) => {
        await sql("select set_config('app.suggestion', $1, true)", [id])
        await addJob(sql, 'Made up')
      }), 'not_allowed')
    }
    expect(await everything()).toEqual(before)
  })
})

describe('a large ledger', () => {
  it('a hundred purchases on top of 10,000 save within 4 seconds, and can be looked at and undone as fast', async () => {
    const putBack = setRowCap(1000)
    try {
      // Row by row, as a person adds them, takes minutes on a busy machine, and isn't what is timed here.
      for (const table of ['transactions', 'transaction_splits']) await db.owner(`alter table ${table} disable trigger user`)
      await db.owner(
        `with added as (
           insert into transactions (user_id, account_id, date, amount, description, merchant, counted)
           select $1, $2, date '2026-01-02' + n % 300, -1 - n % 9, 'Shop ' || n, 'Shop ' || n, true from generate_series(1, 10000) n returning id, amount
         ) insert into transaction_splits (user_id, transaction_id, job_id, amount) select $1, id, $3, amount from added`,
        [w.me.sub, w.checking, w.dining],
      )
      for (const table of ['transactions', 'transaction_splits']) await db.owner(`alter table ${table} enable trigger user`)
      const screen = await look(await send(...Array.from({ length: 100 }, (_, i) => purchase({ amount: -100 - i, job_id: w.dining }))))
      expect(screen.before.txns).toHaveLength(10_000)
      const start = performance.now()
      await press(screen)
      const took = performance.now() - start
      expect(took).toBeLessThan(4_000)
      expect((await loadLedger(me)).txns).toHaveLength(10_100)
      const time = async <T>(run: Promise<T>): Promise<T> => {
        const from = performance.now()
        const result = await run
        expect(performance.now() - from).toBeLessThan(4_000)
        return result
      }
      expect(await time(loadConflicts(me, screen.s.id))).toEqual([])
      await time(undoCall(me, screen.s.id, []))
      expect((await loadLedger(me)).txns).toHaveLength(10_000)
    } finally {
      putBack()
    }
  }, 120_000)
})

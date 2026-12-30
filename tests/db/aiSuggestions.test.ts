import type { SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  declineSuggestion, loadSuggestions, loadWaiting, sendSuggestion, suggestionByKey, withdrawSuggestion, type NewSuggestion,
} from '../../data/aiSuggestions.js'
import { disconnectAgent } from '../../data/agents.js'
import { addJob } from '../../data/jobs.js'
import { settleWrite } from '../../data/settle.js'
import { addTxns, assignMoney, WriteError, type WriteErrorCode } from '../../data/writes.js'
import { aiKey, DAY, insert, seed, TODAY, type World } from './fixtures.js'
import { createDb, ROW_CAP, type Caller, type Row, type TestDb } from './harness.js'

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
const move = (amount = 500, over: Row = {}) => ({ type: 'move', from_job_id: null, to_job_id: w.rent, amount, ...over })
const plan = (over: Partial<NewSuggestion> = {}): NewSuggestion => ({ kind: 'plan', group: null, reason: null, changes: [move()], ...over })
const send = (over: Partial<NewSuggestion> = {}, key: string = aiKey(), as = ai) => sendSuggestion(as, plan(over), key)
const find = async (id: string) => (await loadSuggestions(me, [id]))[0]!
/** The changes as they are kept. */
const kept = async (over: Partial<NewSuggestion>) => (await find((await send(over)).id)).content as Row[]
const purchase = (over: Row = {}) => ({ type: 'add_transaction', account_id: w.checking, date: DAY, amount: -500, description: 'Sample', ...over })

/** Every row of every table but this one. */
async function everythingElse(): Promise<Record<string, Row[]>> {
  const all: Record<string, Row[]> = {}
  const tables = await db.owner(
    `select oid::regclass::text as name from pg_class
     where relkind in ('r', 'p') and relnamespace in ('public'::regnamespace, 'private'::regnamespace) and relname <> 'ai_suggestions'`,
  )
  for (const { name } of tables) all[name] = await db.owner(`select to_jsonb(t) as row from ${name} t order by t::text`)
  return all
}

describe('sending one', () => {
  it('one that may suggest leaves a suggestion, and nothing else in the database changes', async () => {
    const before = await everythingElse()
    expect(Object.keys(before).length).toBeGreaterThan(15)
    const sent = await send({ group: 'Pay off the card', reason: 'You asked for it', changes: [move(700)] })
    expect(sent).toEqual({ id: expect.any(String), state: 'waiting', isNew: true, hasSameWords: true })
    expect(await loadWaiting(me)).toEqual([{
      id: sent.id, clientId: caller.client_id, agent: 'Test AI', groupId: expect.any(String), groupTitle: 'Pay off the card', kind: 'plan',
      reason: 'You asked for it', content: [expect.objectContaining({ type: 'move', from_job_id: null, to_job_id: w.rent, amount: 700 })],
      fingerprint: expect.stringMatching(/^[0-9a-f]{32}$/), state: 'waiting', createdAt: expect.any(String), decidedAt: null,
    }])
    expect(await everythingElse()).toEqual(before)
  })

  it("one that may only look, one disconnected, and another person's AI cannot", async () => {
    const other = await seed(db)
    const [reader, gone] = [await db.connect(w.me, 'read'), await db.connect(w.me, 'suggest')]
    await disconnectAgent(me, gone.client_id!)
    const callers: [string, Caller][] = [
      ['reader', reader], ['disconnected', gone], ['the person', w.me],
      ["another person's", { ...w.me, client_id: (await db.connect(other.me, 'suggest')).client_id! }], ['no client id', { ...w.me, client_id: null }],
    ]
    for (const [name, who] of callers) await fails(send({}, aiKey(), db.client(who)), 'not_allowed', name)
    expect(await loadWaiting(me)).toEqual([])
  })

  it('the same key gives the first one back, in whatever state it is by then', async () => {
    const [waiting, declined, withdrawn] = [aiKey(), aiKey(), aiKey()]
    const ids = [await send({}, waiting), await send({}, declined), await send({}, withdrawn)].map((s) => s.id)
    await declineSuggestion(me, ids[1]!)
    await withdrawSuggestion(ai, ids[2]!)
    for (const [i, [key, state]] of ([[waiting, 'waiting'], [declined, 'declined'], [withdrawn, 'withdrawn']] as const).entries()) {
      expect(await send({}, key)).toEqual({ id: ids[i], state, isNew: false, hasSameWords: true })
      expect(await suggestionByKey(ai, key)).toMatchObject({ id: ids[i], state })
      await fails(send({ changes: [move(501)] }, key), 'key_reused')
      // Other words for the same changes are not another suggestion, and the first ones stay.
      for (const over of [{ reason: 'Another' }, { group: 'Another' }]) {
        expect(await send(over, key)).toEqual({ id: ids[i], state, isNew: false, hasSameWords: false })
      }
      expect(await suggestionByKey(ai, key)).toMatchObject({ reason: null, groupTitle: null })
    }
    expect(await suggestionByKey(ai, aiKey())).toBeNull()
    // Another AI is not told what became of it.
    await fails(send({}, waiting, db.client(await db.connect(w.me, 'suggest'))), 'key_reused')
  })

  it('a key from before suggestions existed is not taken again', async () => {
    await settleWrite(me, 'lost')
    await fails(send({}, 'lost'), 'cancelled')
    await addJob(me, { name: 'New', kind: 'goal', target: null, dueDate: null, repeat: null, accountId: null }, 'a job')
    await assignMoney(me, { fromJobId: null, toJobId: w.rent, amount: 5, date: DAY, key: 'money' })
    await db.as(w.me, (sql) => insert(sql, 'promises', { kind: 'own_words', text: 'Cook at home', made_on: TODAY, key: 'a promise' }))
    await addTxns(me, [{ accountId: w.checking, date: DAY, amount: -5, description: 'Sample', merchant: 'Sample' }], 'purchases')
    for (const key of ['a job', 'money', 'a promise', 'purchases']) await fails(send({}, key), 'key_reused', key)
    // Neither a wildcard nor the start of one.
    for (const key of ['purchase_', 'purch', '%']) expect((await send({}, key)).isNew, key).toBe(true)
  })

  it('takes one change for each job, and one choice of jobs for each purchase', async () => {
    const edit = (job_id: string, target: number) => ({ type: 'change_job', job_id, fields: ['target'], target })
    const give = (transaction_id: string, amount = -5) => ({ type: 'give_jobs', transaction_id, splits: [{ job_id: w.dining, amount }] })
    const [one, other] = [randomUUID(), randomUUID()]
    await fails(send({ changes: [edit(w.rent, 50_000), move(), edit(w.rent, 30_000)] }), 'invalid')
    // However the id is written.
    await fails(send({ changes: [edit(w.rent, 50_000), edit(w.rent.toUpperCase(), 30_000)] }), 'invalid')
    await fails(send({ kind: 'sorting', changes: [give(one), give(other), give(one, -6)] }), 'invalid')
    expect(await loadWaiting(me)).toEqual([])
    expect((await send({ changes: [edit(w.rent, 50_000), move(), move(), edit(w.dining, 30_000)] })).isNew).toBe(true)
    expect((await send({ kind: 'sorting', changes: [give(one), give(other)] })).isNew).toBe(true)
  })

  it('refuses the 201st open one, 101 changes, 21 moves, none at all, two new jobs in one, and a made-up kind', async () => {
    const job = { type: 'add_job', name: 'Tires', kind: 'goal' }
    await fails(send({ kind: 'purchases', changes: Array(101).fill(purchase()) }), 'invalid')
    await fails(send({ changes: [job, ...Array(21).fill(move())] }), 'invalid')
    await fails(send({ changes: [] }), 'invalid')
    await fails(send({ changes: [job, { ...job, name: 'Rent' }] }), 'invalid')
    for (const kind of ['draft', 'account', null]) await fails(send({ kind: kind as never }), 'invalid')
    expect((await send({ changes: [job, ...Array(20).fill(move())] })).isNew).toBe(true)
    const key = aiKey()
    const first = await send({ changes: [job, move()] }, key)
    // Counted for the person, not for each AI.
    const other = await db.connect(w.me, 'suggest')
    await db.as(other, (sql) =>
      sql(`select suggest('plan', null, null, $1, 'many ' || n) from generate_series(1, 198) n`, [JSON.stringify([move()])]))
    await fails(send(), 'too_many')
    await fails(send({}, aiKey(), db.client(other)), 'too_many')
    // One that is there already is still found.
    expect(await send({ changes: [job, move()] }, key)).toEqual({ id: first.id, state: 'waiting', isNew: false, hasSameWords: true })
    await declineSuggestion(me, first.id)
    expect((await send()).isNew).toBe(true)
    await fails(send(), 'too_many')
  })
})

describe('a day', () => {
  it('holds a thousand, whatever became of them, and then there is room again', async () => {
    const key = aiKey()
    const first = await send({}, key)
    // Sent and taken back, again and again.
    await db.as(caller, (sql) => sql(
      `select withdraw_suggestion((suggest('plan', null, null, $1, 'many ' || n) ->> 'id')::uuid) from generate_series(1, 998) n`, [JSON.stringify([move()])]))
    expect((await send()).isNew).toBe(true)
    await fails(send(), 'too_many')
    await fails(send({}, aiKey(), db.client(await db.connect(w.me, 'suggest'))), 'too_many')
    expect(await send({}, key)).toEqual({ ...first, isNew: false })
    const them = await seed(db)
    expect((await send({}, aiKey(), db.client(await db.connect(them.me, 'suggest')))).isNew).toBe(true)
    await db.owner("update ai_suggestions set created_at = created_at - interval '1 day' where id = $1", [first.id])
    expect((await send()).isNew).toBe(true)
    await fails(send(), 'too_many')
  }, 60_000)
})

describe('what is kept', () => {
  it('refuses more than 5 MB waiting for one person, whichever AIs sent it', async () => {
    const change = purchase({ name: '😀'.repeat(100), description: '😀'.repeat(200), text: '😀'.repeat(500) })
    const large = { kind: 'purchases', changes: Array(100).fill(change) } as const
    const key = aiKey()
    const first = await send(large, key)
    const [{ size }] = (await db.owner('select octet_length(content::text) as size from ai_suggestions where id = $1', [first.id])) as [Row]
    const fits = Math.floor(5_000_000 / size)
    expect(fits).toBeGreaterThan(5)
    expect(fits).toBeLessThan(100)
    const other = db.client(await db.connect(w.me, 'suggest'))
    for (let n = 1; n < fits; n++) await send(large, aiKey(), n % 2 ? other : ai)
    await fails(send(large), 'too_many')
    await fails(send(large, aiKey(), other), 'too_many')
    // A small one still fits, and one that is there already is still found.
    expect((await send()).isNew).toBe(true)
    expect(await send(large, key)).toEqual({ ...first, isNew: false })
    // Neither what was turned down nor what another person has counts.
    await declineSuggestion(me, first.id)
    expect((await send(large)).isNew).toBe(true)
    await fails(send(large), 'too_many')
    const them = await seed(db)
    expect((await send(large, aiKey(), db.client(await db.connect(them.me, 'suggest')))).isNew).toBe(true)
  }, 60_000)

  it('refuses a key that holds a long number, unless it is one that our server made', async () => {
    for (const key of ['4111111111111111', 'card 4111 1111 1111 1111', '4111\u200B1111', `ai-${'1'.repeat(63)}`, `ai-${'1'.repeat(64)}#1`, `x ai-${'1'.repeat(64)}`]) {
      await fails(send({}, key), 'invalid', key)
    }
    for (const key of [`ai-${'1'.repeat(64)}`, 'tires 2026-12-29', 'order-12345678']) expect((await send({}, key)).isNew, key).toBe(true)
  })

  it('refuses a name, a purchase’s description or the words of a promise, with nothing left once tidied', async () => {
    for (const empty of ['', '  ', '\u200B', '\uE000\u00A0']) {
      const what = JSON.stringify(empty)
      await fails(send({ kind: 'promise', changes: [{ type: 'promise', kind: 'own_words', text: empty }] }), 'invalid', what)
      await fails(send({ changes: [{ type: 'add_job', kind: 'goal', name: empty }] }), 'invalid', what)
      await fails(send({ kind: 'purchases', changes: [purchase(), purchase({ description: empty })] }), 'invalid', what)
      await fails(send({ changes: [{ type: 'change_job', job_id: w.rent, name: empty, fields: ['name'] }] }), 'invalid', what)
    }
    expect((await send({ kind: 'promise', changes: [{ type: 'promise', kind: 'own_words', text: 'Cook at home' }] })).isNew).toBe(true)
    expect((await send({ kind: 'promise', changes: [{ type: 'promise', kind: 'save', job_id: w.rent, amount: 5, text: '' }] })).isNew).toBe(true)
  })

  it('keeps only fields it knows, and refuses the wrong type', async () => {
    const [stored] = await kept({ kind: 'purchases', changes: [purchase({ note: 'Extra', user_id: w.me.sub, in_start: false, job_id: w.dining })] })
    expect(Object.keys(stored!).toSorted()).toEqual([
      'account_id', 'amount', 'date', 'description', 'due_date', 'fields', 'from_job_id', 'in_start', 'job_id', 'kind', 'name', 'repeat', 'splits', 'target',
      'text', 'to_job_id', 'transaction_id', 'type',
    ])
    expect(stored).toMatchObject({ ...purchase(), in_start: false, job_id: w.dining, kind: null, text: null })

    const card = '4111111111111111'
    const part = { job_id: w.dining, amount: -5 }
    const give = { type: 'give_jobs', transaction_id: randomUUID(), splits: [part] }
    const edit = { type: 'change_job', job_id: w.rent, name: 'Home', fields: ['name'] }
    const job = { type: 'add_job', name: 'Tires', kind: 'goal' }
    const promise = { type: 'promise', kind: 'save', job_id: w.rent, amount: 5 }
    const wrong: [NewSuggestion['kind'], unknown][] = [
      ['purchases', purchase({ account_id: card })], ['purchases', purchase({ amount: 'lots' })], ['purchases', purchase({ amount: 1.5 })],
      ['purchases', purchase({ amount: 1e30 })], ['purchases', purchase({ amount: Number(card) })], ['purchases', purchase({ date: '2026-02-30' })],
      ['purchases', purchase({ date: 'soon' })], ['purchases', purchase({ date: 'infinity' })], ['purchases', purchase({ in_start: 'perhaps' })],
      ['purchases', purchase({ description: 'x'.repeat(201) })], ['purchases', purchase({ description: null })], ['purchases', purchase({ kind: card })], ['purchases', purchase({ repeat: 'monthly' })],
      ['purchases', give], ['purchases', { ...purchase(), type: undefined }], ['purchases', { ...purchase(), type: card }],
      ['purchases', 'text'], ['purchases', null], ['purchases', [purchase()]],
      ['sorting', { ...give, splits: Array(21).fill(part) }], ['sorting', { ...give, splits: part }], ['sorting', { ...give, splits: [card] }],
      ['sorting', { ...give, splits: [{ ...part, job_id: card }] }], ['sorting', { ...give, splits: [{ ...part, amount: Number(card) }] }], ['sorting', move()],
      ['plan', { ...edit, fields: [card] }], ['plan', { ...edit, fields: ['name', card] }], ['plan', { ...edit, fields: { name: card } }],
      ['plan', { ...edit, fields: [] }], ['plan', { ...edit, fields: undefined }], ['plan', { ...edit, fields: ['archived'] }],
      ['plan', { ...edit, repeat: card }], ['plan', { ...edit, kind: 'goal' }], ['plan', { ...job, kind: card }], ['plan', { ...job, kind: 'save' }],
      ['plan', { ...job, kind: undefined }], ['plan', { ...job, repeat: card }], ['plan', { ...job, name: 'x'.repeat(101) }], ['plan', promise],
      ['promise', { ...promise, kind: 'goal' }], ['promise', { ...promise, text: 'x'.repeat(501) }],
      ['promise', { ...promise, kind: 'own_words', job_id: null, amount: null }],
    ]
    for (const [kind, change] of wrong) await fails(send({ kind, changes: [change as object] }), 'invalid', JSON.stringify(change)?.slice(0, 200))
    await fails(send({ changes: { ...move() } as never }), 'invalid')
    await fails(send({ reason: 'x'.repeat(201) }), 'invalid')
    await fails(send({ group: 'x'.repeat(101) }), 'invalid')
    for (const key of ['', 'x'.repeat(201)]) await fails(send({}, key), 'invalid')
    expect(await loadWaiting(me)).toHaveLength(1)

    // The same ones, with nothing wrong.
    const splits = [...Array(19).fill(part), { job_id: null, amount: 0, note: card }]
    expect((await kept({ kind: 'sorting', changes: [{ ...give, splits }] }))[0]!.splits).toEqual([...Array(19).fill(part), { job_id: null, amount: 0 }])
    expect((await kept({ changes: [{ ...edit, fields: ['repeat', 'name', 'name'], repeat: null }] }))[0]).toMatchObject({ name: 'Home', repeat: null, fields: ['name', 'repeat'] })
    expect(await kept({ changes: [{ ...job, kind: 'bill', repeat: 'monthly', due_date: DAY, target: 5 }, move(1), move(2)] })).toMatchObject([
      { name: 'Tires', kind: 'bill', repeat: 'monthly', due_date: DAY, target: 5 }, { amount: 1 }, { amount: 2 },
    ])
    expect((await kept({ kind: 'promise', changes: [promise] }))[0]).toMatchObject({ kind: 'save', text: null })
  })

  it('says nothing of what was sent when it refuses', async () => {
    const secret = '4111111111111111'
    for (const change of [purchase({ account_id: secret }), purchase({ amount: `${secret}x` }), purchase({ date: secret })]) {
      const { error } = await ai.rpc('suggest', { p_kind: 'purchases', p_group: null, p_reason: null, p_changes: [change], p_key: aiKey() })
      expect(error).toMatchObject({ code: 'P0001', message: 'invalid' })
      expect(JSON.stringify(error)).not.toContain(secret)
    }
  })

  it('refuses a huge one at once, and tidies the largest it takes in good time', async () => {
    const time = async (run: Promise<unknown>) => {
      const from = performance.now()
      await run
      return performance.now() - from
    }
    const huge = '1 '.repeat(2_000_000)
    expect(await time(fails(send({ changes: [move(5, { note: huge })] }), 'invalid'))).toBeLessThan(2_000)
    expect(await time(fails(send({ changes: [purchase({ description: huge })], kind: 'purchases' }), 'invalid'))).toBeLessThan(2_000)
    expect(await time(fails(send({ reason: huge }), 'invalid'))).toBeLessThan(2_000)
    // Close to a long number again and again, and everything as long as it may be.
    const near = (length: number) => '1    11.11 '.repeat(length).slice(0, length)
    const splits = Array(20).fill({ job_id: w.dining, amount: -5 })
    const change = purchase({ name: near(100), description: near(200), text: near(500), splits })
    expect(await time(send({ kind: 'purchases', changes: Array(100).fill(change) }))).toBeLessThan(4_000)
    // In the widest letters there are, it still fits.
    const wide = purchase({ name: '😀'.repeat(100), description: '😀'.repeat(200), text: '😀'.repeat(500), splits })
    expect((await send({ kind: 'purchases', changes: Array(100).fill(wide) })).isNew).toBe(true)
  })

  const CARD = ['4111', '1111', '1111', '1111']
  it.each([
    ['Card 4111 1111 1111 1111', 'Card …1111'],
    ['123-45-6789', '…6789'],
    ['4111.1111.1111.1111 x', '…1111 x'],
    ['4111 - 1111 - 1111 - 1111', '…1111'],
    ...['\uE000', '\u200B', '\u00A0', '\u2013'].map((between) => [CARD.join(between), '…1111']),
    ['4111\n1111\t1111\u202E1111', '…1111'],
    ['4111-2026-12-29-1111', '…1111'],
    ['4111*1111*1111*1111', '…1111'],
    ['4111·1111·1111·1111', '…1111'],
    ['4111    1111    1111    1111', '…1111'],
    ['4111 -- - 1111 -- - 1111 -- - 1111', '…1111'],
    ['4111 ........ 1111 ........ 1111 ........ 1111', '…1111'],
    ['4111:1111:1111:1111', '…1111'],
    ['(4111) [1111] {1111} <1111>', '(…1111>'],
    ['４１１１ １１１１ １１１１ １１１１', '…1111'],
    ['4111\u28001111\u20431111\u20431111', '…1111'],
    ['41:11:11:11:11:11:11:11', '…1111'],
    ['4111 1111 11:11:11:11', '…1111'],
    ['41111111110:30', '…1030'],
    // In parts that could each be a time.
    ['41:11 11:11 11:11 11:11', '…1111'],
    ['4111 11:11 11:11 11:11', '…1111'],
    ['4111 1111 11:11 1111', '…1111'],
    ['5500 0000 00:00:00 04', '…0004'],
    ['41:11 11:11 11:11 11:11 10:30:15', '…3015'],
    ['Card 4111 1111 1111 1111 10:30', 'Card …1111 10:30'],
    ['4111 1111 11/11 1111', '…1111/11 1111'],
    // Never cut twice.
    ['CARD 4111 1111 1111 1111 10:30:15 123', 'CARD …1111 10:30:15 123'],
    // A digit beside it, so it is no date.
    ['41111111112/29/2026', '…1112/29/2026'],
    ['12/29/2026111111111', '12/29/…1111'],
    ['Acct 000123456789 paid $45.10', 'Acct …6789 paid $45.10'],
    ['4111111111111234 and 4111111111115678', '…1234 and …5678'],
    ...[
      'Paid 2026-12-29 14 of 20', '12-29-2026 14 of 20', 'Transfer 2026-12-29 12345.67', '$1,234,567.89 on 2026-12-29', '$1234567.89', 'Order 12345678',
      // A shop's name is told from its city by a wide gap.
      'CORNER CAFE     SPRINGFIELD  IL', 'Paid (2026-12-29): $45.10', 'Open 10:30 (2 of 14)', '12/29/2026 14:00', '12/29/2026 12/30/2026', '12/29/26 12345',
      'Dec 29, 2026 10:30:45', 'STORE 1234 10:30:15', 'SHELL #4521 12:45:10 AUSTIN', '7-ELEVEN (32145) 07:15',
      '2026-12-29 10:30:45 STORE 1234', '12/29/2026 10:30-11:15 1234', 'SHOP 12/29 10:30:45 12345',
    ].map((same) => [same, same]),
  ])('cuts long numbers to their last four, and leaves dates and amounts alone: %j', async (sent, expected) => {
    const digits = '41111111-1111-4111-8111-111111111111'
    const { id } = await send({
      group: sent, reason: sent, changes: [move(5, { name: sent, description: sent, text: sent, to_job_id: digits })],
    })
    const row = await find(id)
    expect([row.reason, row.groupTitle]).toEqual([expected, expected])
    expect((row.content as Row[])[0]).toMatchObject({ name: expected, description: expected, text: expected, to_job_id: digits })
  })

  it('a table that holds no content once declined or withdrawn, and always holds it otherwise', async () => {
    const { id } = await send()
    for (const change of ["state = 'declined'", "state = 'withdrawn'", 'content = null']) {
      await expect(db.owner(`update ai_suggestions set ${change} where id = $1`, [id]), change).rejects.toThrow('check constraint')
    }
  })
})

describe('groups', () => {
  const groupOf = async (over: Partial<NewSuggestion>, as = ai) => {
    const { id } = await send(over, aiKey(), as)
    return { id, group: (await find(id)).groupId }
  }

  it('joins the open group with the same name from the same AI, and starts a new one once that is all decided', async () => {
    const [one, two] = [await groupOf({ group: 'June' }), await groupOf({ group: ' June\u200B ' })]
    expect(two.group).toBe(one.group)
    expect((await groupOf({ group: 'July' })).group).not.toBe(one.group)
    expect((await groupOf({ group: 'June' }, db.client(await db.connect(w.me, 'suggest')))).group).not.toBe(one.group)
    await declineSuggestion(me, one.id)
    const three = await groupOf({ group: 'June' })
    expect(three.group).toBe(one.group)
    for (const { id } of [two, three]) await declineSuggestion(me, id)
    expect((await groupOf({ group: 'June' })).group).not.toBe(one.group)
  })

  it('one with no group name, or a blank one, always gets a group of its own', async () => {
    const all = []
    for (const group of [null, null, '', '  ', '\u200B', '\u00A0']) all.push(await groupOf({ group }))
    expect(new Set(all.map((s) => s.group)).size).toBe(all.length)
    expect((await loadSuggestions(me, all.map((s) => s.id))).every((s) => s.groupTitle === null)).toBe(true)
  })
})

describe('when an AI is cut down while it waits for its turn', () => {
  it('it can neither send nor take back', async () => {
    const { id } = await send()
    const [lock] = await db.owner("select pg_get_functiondef('private.lock_ledger()'::regprocedure) as text")
    // Stands in for what the person did in the call that had its turn first.
    await db.owner(`create or replace function private.lock_ledger() returns void language plpgsql security definer as $$
      begin update public.agent_grants set access = 'read' where client_id = '${caller.client_id}'; end $$`)
    try {
      await fails(send(), 'not_allowed')
      await fails(withdrawSuggestion(ai, id), 'not_allowed')
    } finally {
      await db.owner(lock!.text)
    }
    expect((await loadWaiting(me)).map((s) => s.id)).toEqual([id])
    await withdrawSuggestion(ai, id)
  })
})

describe('who sees and decides', () => {
  it('an AI sees only its own, and the person sees all of theirs', async () => {
    const other = db.client(await db.connect(w.me, 'suggest'))
    const key = aiKey()
    // More than a page.
    const mine: string[] = []
    for (let i = 0; i < ROW_CAP + 2; i++) mine.push((await send({}, i === 0 ? key : aiKey())).id)
    const theirs = (await send({}, aiKey(), other)).id
    const ids = async (as: SupabaseClient) => (await loadWaiting(as)).map((s) => s.id)
    expect(await ids(ai)).toEqual(mine)
    expect(await ids(other)).toEqual([theirs])
    expect(await ids(me)).toEqual([...mine, theirs])
    expect((await loadSuggestions(me, [theirs, ...mine])).map((s) => s.id)).toEqual([...mine, theirs])
    expect(await loadSuggestions(other, mine)).toEqual([])
    expect(await loadSuggestions(me, [])).toEqual([])
    expect(await suggestionByKey(other, key)).toBeNull()
    expect(await ids(db.client((await seed(db)).me))).toEqual([])
    await disconnectAgent(me, caller.client_id!)
    await expect(loadWaiting(ai)).rejects.toMatchObject({ code: 'no_access' })
    expect((await ai.from('ai_suggestions').select('id')).data).toEqual([])
  })

  it('nobody writes to the table directly', async () => {
    const { id } = await send()
    const before = await find(id)
    const row = {
      user_id: w.me.sub, client_id: caller.client_id, client_name: 'x', group_id: randomUUID(), kind: 'plan', content: [], key: 'direct', sent_hash: 'x'.repeat(32),
    }
    for (const as of [me, ai]) {
      expect((await as.from('ai_suggestions').insert(row)).error).toMatchObject({ code: '42501' })
      expect((await as.from('ai_suggestions').update({ state: 'approved' }).eq('id', id)).error).toMatchObject({ code: '42501' })
      expect((await as.from('ai_suggestions').delete().eq('id', id)).error).toMatchObject({ code: '42501' })
    }
    expect(await loadWaiting(me)).toEqual([before])
  })

  it("an AI cannot decline, nor withdraw another AI's or one already decided", async () => {
    const { id } = await send()
    await fails(declineSuggestion(ai, id), 'not_allowed')
    await fails(withdrawSuggestion(db.client(await db.connect(w.me, 'suggest')), id), 'not_found')
    await fails(withdrawSuggestion(db.client(await db.connect(w.me, 'read')), id), 'not_allowed')
    await fails(withdrawSuggestion(me, id), 'not_allowed')
    const other = await seed(db)
    await fails(declineSuggestion(db.client(other.me), id), 'not_found')
    await fails(withdrawSuggestion(db.client(await db.connect(other.me, 'suggest')), id), 'not_found')
    expect((await find(id)).state).toBe('waiting')

    await declineSuggestion(me, id)
    await fails(withdrawSuggestion(ai, id), 'already_decided')
    await fails(declineSuggestion(me, id), 'already_decided')
    const taken = await send()
    await withdrawSuggestion(ai, taken.id)
    await fails(declineSuggestion(me, taken.id), 'already_decided')
    for (const state of ['approved', 'undone']) {
      const decided = await send()
      await db.owner('update ai_suggestions set state = $1 where id = $2', [state, decided.id])
      await fails(withdrawSuggestion(ai, decided.id), 'already_decided', state)
      await fails(declineSuggestion(me, decided.id), 'already_decided', state)
      expect((await find(decided.id)).state).toBe(state)
    }
  })

  it('declining or withdrawing removes the content', async () => {
    const over = { group: 'June', reason: 'Because' }
    const [declined, withdrawn, left] = [await send(over), await send(over), await send(over)]
    await declineSuggestion(me, declined.id)
    await withdrawSuggestion(ai, withdrawn.id)
    for (const [{ id }, state] of [[declined, 'declined'], [withdrawn, 'withdrawn']] as const) {
      expect(await find(id)).toMatchObject({ state, content: null, fingerprint: null, decidedAt: expect.any(String), reason: 'Because', groupTitle: 'June' })
    }
    expect((await loadWaiting(me)).map((s) => s.id)).toEqual([left.id])
  })

  it('one from an AI that has since been disconnected can still be declined', async () => {
    const { id } = await send()
    await disconnectAgent(me, caller.client_id!)
    await declineSuggestion(me, id)
    expect((await find(id)).state).toBe('declined')
  })

  it('goes with the account when it is deleted', async () => {
    const [waiting, declined] = [await send(), await send()]
    await declineSuggestion(me, declined.id)
    const count = () => db.owner('select id from ai_suggestions where user_id = $1', [w.me.sub])
    expect((await count()).map((r) => r.id).toSorted()).toEqual([waiting.id, declined.id].toSorted())
    await db.deleteUser(w.me.sub)
    expect(await count()).toEqual([])
  })
})

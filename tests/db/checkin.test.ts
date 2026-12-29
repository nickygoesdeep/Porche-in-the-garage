import { randomUUID } from 'node:crypto'
import { beforeEach, beforeAll, describe, expect, it } from 'vitest'
import type { Checkin } from '../../core/src/checkin.js'
import { loadCheckins } from '../../data/profile.js'
import { loadPromises } from '../../data/promises.js'
import { loadMark, saveCheckinPlace } from '../../data/checkins.js'
import { loadLedger } from '../../data/loadLedger.js'
import { deleteTxn, finishCheckin, saveSplits, updateTxn, WriteError, type FinishCheckin, type WriteErrorCode } from '../../data/writes.js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addTxn, approved, DAY, daysAgo, insert, refused, seed, TODAY, type World } from './fixtures.js'
import { createDb, type TestDb } from './harness.js'

let db: TestDb
let w: World
let me: SupabaseClient
beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  w = await seed(db)
  me = db.client(w.me)
})

const mine: TestDb['as'] extends (c: any, run: infer R) => any ? (run: R) => Promise<any> : never = (run) => db.as(w.me, run)
const fails = (call: Promise<unknown>, code: WriteErrorCode) =>
  expect(call).rejects.toSatisfy((e) => e instanceof WriteError && e.code === code)
const finish = (over: Partial<FinishCheckin> = {}): FinishCheckin => ({
  dueDate: TODAY, finishedOn: TODAY, settled: null, next: null, key: randomUUID(), ...over,
})
const place = (over: object = {}) => ({ dueDate: TODAY, step: 'cover' as const, ...over })
const answer = (said: Checkin['said'], saw: Checkin['said'] = null) => ({ step: 'review_promise' as const, answer: { said, saw } })

describe('where a check-in was left', () => {
  it('is kept once for each check-in, whichever device says so, with when it was started', async () => {
    await saveCheckinPlace(me, place())
    const [first] = await loadCheckins(me)
    expect(first).toMatchObject({ dueDate: TODAY, step: 'cover', said: null, finishedOn: null })
    expect(Date.parse(first!.startedAt!)).toBeGreaterThan(Date.now() - 60_000)
    await saveCheckinPlace(db.client(w.me), place(answer('kept')))
    expect(await loadCheckins(me)).toEqual([{ ...first, step: 'review_promise', said: 'kept' }])
  })

  it('leaves alone an answer it wasn’t told, and takes one back when told so', async () => {
    await saveCheckinPlace(me, place(answer('kept')))
    await saveCheckinPlace(me, { dueDate: TODAY, step: 'make_promise' })
    expect(await loadCheckins(me)).toMatchObject([{ step: 'make_promise', said: 'kept' }])
    await saveCheckinPlace(me, place(answer(null, 'kept')))
    expect(await loadCheckins(me)).toMatchObject([{ said: null }])
  })

  it('takes an answer only while the one kept is still the one that device saw', async () => {
    await saveCheckinPlace(me, place(answer('kept')))
    await saveCheckinPlace(me, place(answer(null, 'kept')))
    // Another device still shows the first answer, then one that never was.
    for (const late of [answer('missed', 'kept'), answer('kept', 'missed')]) await fails(saveCheckinPlace(me, { ...place(late), step: 'make_promise' }), 'changed_since')
    expect(await loadCheckins(me)).toMatchObject([{ step: 'review_promise', said: null }])
    // Saying again what is already kept is no conflict: the reply to the first may have been lost.
    await saveCheckinPlace(me, place(answer('kept')))
    await saveCheckinPlace(me, { ...place(answer('kept')), step: 'make_promise' })
    expect(await loadCheckins(me)).toMatchObject([{ step: 'make_promise', said: 'kept' }])
    await finishCheckin(me, finish())
    await fails(saveCheckinPlace(me, place(answer(null, 'kept'))), 'already_finished')
  })

  it('takes an answer over one this device sent without hearing back, and only over those', async () => {
    const after = (maybe: Checkin['said'][], said: Checkin['said'] = null) => ({ dueDate: TODAY, step: 'review_promise' as const, answer: { said, saw: null, maybe } })
    await saveCheckinPlace(me, place(answer('kept')))
    await fails(saveCheckinPlace(me, after([])), 'changed_since')
    await fails(saveCheckinPlace(me, after(['missed'])), 'changed_since')
    await saveCheckinPlace(me, after(['missed', 'kept']))
    expect(await loadCheckins(me)).toMatchObject([{ said: null }])
  })

  it('puts neither the step nor the answer in the address, which ends up in logs', async () => {
    const sent: string[] = []
    const watched = db.client(w.me, async (request) => void sent.push(request.url))
    await saveCheckinPlace(watched, place(answer('kept')))
    await saveCheckinPlace(watched, place(answer('missed', 'kept')))
    await fails(saveCheckinPlace(watched, place(answer('kept', null))), 'changed_since')
    expect(sent.length).toBeGreaterThan(0)
    expect(sent.join(' ')).not.toMatch(/kept|missed|review_promise|said/)
  })

  it('is gone once it is finished, and can’t be set again', async () => {
    await saveCheckinPlace(me, place(answer('missed')))
    await finishCheckin(me, finish())
    expect(await loadCheckins(me)).toMatchObject([{ step: null, said: null, finishedOn: TODAY }])
    await fails(saveCheckinPlace(me, place()), 'already_finished')
  })

  it('is only one of the steps and answers there are, and never an AI’s to change', async () => {
    await fails(saveCheckinPlace(me, place({ step: 'dance' })), 'invalid')
    await fails(saveCheckinPlace(me, place(answer('maybe' as 'kept'))), 'invalid')
    await saveCheckinPlace(me, place())
    const ai = await db.connect(w.me, 'suggest')
    await fails(saveCheckinPlace(db.client(ai), place({ step: 'assign' })), 'not_allowed')
    await fails(saveCheckinPlace(db.client(ai), { ...place(), dueDate: daysAgo(-7) }), 'not_allowed')
    const other = await db.person()
    await saveCheckinPlace(db.client(other), place({ step: 'confirm' }))
    expect(await loadCheckins(me)).toMatchObject([{ step: 'cover' }])
  })
})

describe('finishing a check-in', () => {
  it('counts for the days it covers, so a second one from an older screen is refused', async () => {
    await finishCheckin(me, finish({ dueDate: daysAgo(3) }))
    // The day was changed on another device: a due date passed by then, and one too soon after.
    for (const dueDate of [daysAgo(4), daysAgo(1), TODAY]) await fails(finishCheckin(me, finish({ dueDate })), 'already_finished')
    await refused(mine((sql) => insert(sql, 'checkins', { due_date: daysAgo(1), finished_on: TODAY })), 'already_finished')
    await finishCheckin(me, finish({ dueDate: daysAgo(-4) }))
    expect(await loadCheckins(me)).toHaveLength(2)
  })

  it('never leaves unsaid that a promise was ready to look at', async () => {
    await mine((sql) => insert(sql, 'promises', { kind: 'own_words', text: 'Call', made_on: TODAY }))
    await db.owner(`update promises set made_on = made_on - 4, made_at = made_at - interval '4 days' where user_id = $1`, [w.me.sub])
    await fails(finishCheckin(me, finish()), 'changed_since')
    const { id } = (await loadPromises(me))[0]!
    const mark = await loadMark(me)
    await finishCheckin(me, finish({ settled: { promiseId: id, result: 'kept', actual: null, decidedBy: 'user', mark } }))
    expect(await loadPromises(me)).toMatchObject([{ result: 'kept', actual: null, decidedBy: 'user' }])
  })

  it('records a result only for the ledger it was worked out from', async () => {
    await mine((sql) => insert(sql, 'promises', { kind: 'limit', job_id: w.dining, amount: 8_000, text: 'x', made_on: TODAY }))
    await db.owner(`update promises set made_on = made_on - 7, made_at = made_at - interval '7 days' where user_id = $1`, [w.me.sub])
    const { id: promiseId } = (await loadPromises(me))[0]!
    const settled = (mark: string) => finish({ settled: { promiseId, result: 'kept', actual: 0, decidedBy: 'app', mark } })
    const bought = async () => (await loadLedger(me)).txns.find((t) => t.amount === -9_500)!.id

    // Every kind of change to the ledger, by the person or approved from an AI, and each way a row can change.
    const changes: [string, () => Promise<unknown>][] = [
      ['a purchase', () => mine((sql) => addTxn(sql, w.checking, -9_500, {}, [[w.dining, -9_500]]))],
      ['an AI’s purchase', () => approved(db, w, [{ type: 'add_transaction', account_id: w.checking, date: DAY, amount: -100, description: 'Books' }])],
      ['its job', async () => saveSplits(me, { txnId: await bought(), splits: [{ jobId: w.rent, amount: -9_500 }] })],
      ['its date', async () => updateTxn(me, await bought(), { date: daysAgo(1) })],
      ['its removal', async () => deleteTxn(me, (await loadLedger(me)).txns.find((t) => t.amount === -9_500)!)],
      ['a move', () => mine((sql) => insert(sql, 'assignments', { to_job_id: w.dining, amount: 1, date: TODAY }))],
      ['a job', () => mine((sql) => sql("update jobs set name = 'Eating' where id = $1", [w.dining]))],
      ['an account', () => mine((sql) => sql("update accounts set name = 'Bank' where id = $1", [w.checking]))],
      ['a balance', () => mine((sql) => insert(sql, 'balance_snapshots', { account_id: w.fund, date: TODAY, balance: 1 }))],
    ]
    for (const [what, change] of changes) {
      const mark = await loadMark(me)
      expect(await loadMark(me), what).toBe(mark)
      await change()
      expect(await loadMark(me), what).not.toBe(mark)
      await fails(finishCheckin(me, settled(mark)), 'figures_changed')
    }
    await fails(finishCheckin(me, settled('')), 'figures_changed')
    expect(await loadPromises(me)).toMatchObject([{ result: 'open' }])

    // Where the check-in was left, and what someone else does, change no figures.
    const mark = await loadMark(me)
    await saveCheckinPlace(me, place())
    const other = await seed(db)
    await db.as(other.me, (sql) => addTxn(sql, other.checking, -100))
    const done = await finishCheckin(me, { ...settled(mark), key: 'one' })
    expect(await loadPromises(me)).toMatchObject([{ result: 'kept' }])
    // The same key again is the first answer, whatever has changed since.
    await mine((sql) => addTxn(sql, w.checking, -100))
    expect(await finishCheckin(me, { ...settled(await loadMark(me)), key: 'one' })).toEqual(done)
  })

  it('has one mark for one ledger, whatever formats a session uses', async () => {
    const settings = [{}, { TimeZone: 'Asia/Tokyo' }, { TimeZone: 'America/Chicago' }, { DateStyle: 'German' }, { extra_float_digits: '-5' }]
    const marks = await Promise.all(
      settings.map((s) =>
        mine(async (sql) => {
          for (const [name, value] of Object.entries(s)) await sql('select set_config($1, $2, true)', [name, value])
          return (await sql('select ledger_mark() as mark'))[0]!.mark
        }),
      ),
    )
    expect(new Set(marks).size).toBe(1)
  })

  it('promises to pay only what the screen said, whatever was charged since', async () => {
    const next = { kind: 'pay_debt' as const, targetId: w.visa, amount: 15_000, text: '', payTold: 15_000 }
    await mine((sql) => addTxn(sql, w.visa, -20_000))
    await fails(finishCheckin(me, finish({ next })), 'figures_changed')
    expect(await loadCheckins(me)).toEqual([])
    await finishCheckin(me, finish({ next: { ...next, payTold: 35_000 } }))
    expect(await loadPromises(me)).toMatchObject([{ payTold: 35_000, result: 'open', decidedBy: null }])
  })
})

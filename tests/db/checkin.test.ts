import { randomUUID } from 'node:crypto'
import { beforeEach, beforeAll, describe, expect, it } from 'vitest'
import { loadCheckins } from '../../data/profile.js'
import { loadPromises } from '../../data/promises.js'
import { saveCheckinPlace } from '../../data/checkins.js'
import { finishCheckin, WriteError, type FinishCheckin, type WriteErrorCode } from '../../data/writes.js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addTxn, daysAgo, insert, refused, seed, TODAY, type World } from './fixtures.js'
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
const place = (over: object = {}) => ({ dueDate: TODAY, step: 'cover' as const, said: null, ...over })

describe('where a check-in was left', () => {
  it('is kept once for each check-in, whichever device says so, with when it was started', async () => {
    await saveCheckinPlace(me, place())
    const [first] = await loadCheckins(me)
    expect(first).toMatchObject({ dueDate: TODAY, step: 'cover', said: null, finishedOn: null })
    expect(Date.parse(first!.startedAt!)).toBeGreaterThan(Date.now() - 60_000)
    await saveCheckinPlace(db.client(w.me), place({ step: 'review_promise', said: 'kept' }))
    expect(await loadCheckins(me)).toEqual([{ ...first, step: 'review_promise', said: 'kept' }])
  })

  it('is gone once it is finished, and can’t be set again', async () => {
    await saveCheckinPlace(me, place({ said: 'missed' }))
    await finishCheckin(me, finish())
    expect(await loadCheckins(me)).toMatchObject([{ step: null, said: null, finishedOn: TODAY }])
    await fails(saveCheckinPlace(me, place()), 'already_finished')
  })

  it('is only one of the steps and answers there are, and never an AI’s to change', async () => {
    await fails(saveCheckinPlace(me, place({ step: 'dance' })), 'invalid')
    await fails(saveCheckinPlace(me, place({ said: 'maybe' })), 'invalid')
    await saveCheckinPlace(me, place())
    const ai = await db.connect(w.me, 'edit')
    await expect(saveCheckinPlace(db.client(ai), place({ step: 'assign' }))).rejects.toBeInstanceOf(WriteError)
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
    await finishCheckin(me, finish({ settled: { promiseId: id, result: 'kept', actual: null, decidedBy: 'user' } }))
    expect(await loadPromises(me)).toMatchObject([{ result: 'kept', actual: null, decidedBy: 'user' }])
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

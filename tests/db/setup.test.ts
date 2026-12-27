import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { accountBalance } from '../../core/src/ledger.js'
import { addAccount, enterBalance, removeAccount, updateAccount, type NewAccount } from '../../data/accounts.js'
import { addJob, removeJob, type NewJob } from '../../data/jobs.js'
import { loadLedger, LoadError } from '../../data/loadLedger.js'
import { changeProfile, loadCheckins, loadProfile, saveProfile } from '../../data/profile.js'
import { assignMoney, finishCheckin, WriteError, type WriteErrorCode } from '../../data/writes.js'
import { refused, START, TODAY } from './fixtures.js'
import { createDb, type Caller, type TestDb } from './harness.js'

let db: TestDb
let person: Caller
let me: SupabaseClient

const card: NewAccount = { name: 'Visa', kind: 'card', startDate: START, startBalance: -200_000, startCarriedDebt: 50_000 }
const rent: NewJob = { name: 'Rent', kind: 'bill', target: 140_000, dueDate: '2026-02-01', repeat: 'monthly', accountId: null }

const fails = (call: Promise<unknown>, code: WriteErrorCode) =>
  expect(call).rejects.toSatisfy((e) => e instanceof WriteError && e.code === code)

beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  person = await db.person()
  me = db.client(person)
})

describe('accounts', () => {
  it('adds one account for one key, and refuses the key with other details', async () => {
    const first = await addAccount(me, card, 'k')
    expect(first).toMatchObject({ ...card, archived: false, apr: null })
    expect(await addAccount(me, card, 'k')).toEqual(first)
    await fails(addAccount(me, { ...card, startBalance: -100_000 }, 'k'), 'key_reused')
    expect((await loadLedger(me)).accounts).toEqual([first])
  })

  it("keeps one person's key and accounts apart from another's", async () => {
    const mine = await addAccount(me, card, 'k')
    const other = db.client(await db.person())
    expect((await addAccount(other, card, 'k')).id).not.toBe(mine.id)
    await fails(updateAccount(other, mine.id, { name: 'Taken' }), 'not_found')
    await fails(removeAccount(other, mine.id), 'not_found')
    expect((await loadLedger(me)).accounts).toEqual([mine])
  })

  it('changes a name and starting figures, and archives only at zero', async () => {
    const { id } = await addAccount(me, card, 'k')
    await fails(updateAccount(me, id, { archived: true }), 'balance_not_zero')
    expect(await updateAccount(me, id, { name: 'Blue card', startBalance: 0, startCarriedDebt: 0 })).toMatchObject({
      name: 'Blue card',
      startBalance: 0,
    })
    expect(await updateAccount(me, id, { archived: true })).toMatchObject({ archived: true })
  })

  it('records a new balance on a tracked account', async () => {
    const { id } = await addAccount(me, { name: 'House', kind: 'property', startDate: START, startBalance: 100, startCarriedDebt: 0 }, 'k')
    await enterBalance(me, { accountId: id, date: TODAY, balance: 250 })
    expect(accountBalance(await loadLedger(me), id)).toBe(250)
  })

  it('removes an account nothing uses', async () => {
    const { id } = await addAccount(me, card, 'k')
    const debt = await addJob(me, { ...rent, name: 'Visa debt', kind: 'debt', target: null, dueDate: null, repeat: null, accountId: id }, 'j')
    await fails(removeAccount(me, id), 'in_use')
    await removeJob(me, debt.id)
    await removeAccount(me, id)
    expect((await loadLedger(me)).accounts).toEqual([])
  })
})

describe('jobs', () => {
  it('adds one job for one key, and removes it only while it holds nothing', async () => {
    await addAccount(me, { name: 'Checking', kind: 'checking', startDate: START, startBalance: 10_000, startCarriedDebt: 0 }, 'k')
    const first = await addJob(me, rent, 'j')
    expect(first).toMatchObject(rent)
    expect(await addJob(me, rent, 'j')).toEqual(first)
    await fails(addJob(me, { ...rent, target: 1 }, 'j'), 'key_reused')
    await assignMoney(me, { fromJobId: null, toJobId: first.id, amount: 100, date: START, key: 'a' })
    await fails(removeJob(me, first.id), 'in_use')
  })
})

describe('profile and check-ins', () => {
  it('is null before setup, then holds what was saved last', async () => {
    expect(await loadProfile(me)).toBeNull()
    await saveProfile(me, person.sub, { timezone: 'America/Chicago', checkinDay: 0 })
    await saveProfile(me, person.sub, { timezone: 'America/Denver', checkinDay: 3 })
    const saved = await loadProfile(me)
    expect(saved).toEqual({ timezone: 'America/Denver', checkinDay: 3, calendarId: expect.stringMatching(/^[0-9a-f-]{36}$/) })
    // It stays the same whatever is changed, is not the person's own id, and can't be set.
    expect(saved!.calendarId).not.toBe(person.sub)
    await saveProfile(me, person.sub, { timezone: 'America/Denver', checkinDay: 4 })
    expect((await loadProfile(me))!.calendarId).toBe(saved!.calendarId)
    const other = await db.person()
    await saveProfile(db.client(other), other.sub, { timezone: 'America/Denver', checkinDay: 4 })
    expect((await loadProfile(db.client(other)))!.calendarId).not.toBe(saved!.calendarId)
    await refused(db.as(person, (sql) => sql('update profiles set calendar_id = gen_random_uuid()')), 'permission denied')
    await saveProfile(me, person.sub, { timezone: 'America/Denver', checkinDay: 3 })
    expect(await loadProfile(db.client(await db.person()))).toBeNull()
  })

  it('changes the timezone or the day and leaves the other as another device made it', async () => {
    await fails(changeProfile(me, person.sub, { timezone: 'Asia/Tokyo' }), 'not_found')
    await saveProfile(me, person.sub, { timezone: 'America/Chicago', checkinDay: 0 })
    await changeProfile(me, person.sub, { checkinDay: 4 })
    await changeProfile(me, person.sub, { timezone: 'Asia/Tokyo' })
    expect(await loadProfile(me)).toMatchObject({ timezone: 'Asia/Tokyo', checkinDay: 4 })
  })

  it('loads finished check-ins', async () => {
    expect(await loadCheckins(me)).toEqual([])
    const done = await finishCheckin(me, { dueDate: TODAY, finishedOn: TODAY, settled: null, next: null, key: 'setup' })
    expect(await loadCheckins(me)).toEqual([done])
  })

  it('is an error, not an empty answer, for a caller without access', async () => {
    const cutOff = db.client({ ...person, client_id: 'never-connected' })
    await expect(loadProfile(cutOff)).rejects.toBeInstanceOf(LoadError)
    await expect(loadCheckins(cutOff)).rejects.toBeInstanceOf(LoadError)
  })
})

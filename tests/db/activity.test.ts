import type { SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CsvMap, DraftTxn } from '../../core/src/csv.js'
import { fingerprinter } from '../../core/src/dedupe.js'
import { accountBalance, jobAvailable, summary } from '../../core/src/ledger.js'
import type { Txn } from '../../core/src/types.js'
import { loadForImport, loadImports } from '../../data/imports.js'
import { loadLedger } from '../../data/loadLedger.js'
import { loadRules, removeRule, setRule } from '../../data/rules.js'
import { settleWrite } from '../../data/settle.js'
import { acceptBill, dismiss, loadDismissals } from '../../data/suggestions.js'
import {
  addTxns, correctBalance, deleteTxn, giveJobs, importTxns, removeTransfer, saveTransfer, undoImport, updateTransfer, updateTxn, WriteError,
  type NewTxn, type WriteErrorCode,
} from '../../data/writes.js'
import { DENIED, DAY, seed, START, type World } from './fixtures.js'
import { createDb, type Sql, type TestDb } from './harness.js'

// What the Activity screen writes: edits that a second device can't overwrite unseen, transfers changed
// whole, many rows given their jobs at once, imports that can't happen twice, rules and turned-down suggestions.

let db: TestDb
let w: World
let me: SupabaseClient
const mine = <T>(run: (sql: Sql) => Promise<T>) => db.as(w.me, run)
const load = () => loadLedger(me)
const find = async (id: string): Promise<Txn> => (await load()).txns.find((t) => t.id === id)!
const add = async (over: Partial<NewTxn> = {}): Promise<Txn> => {
  const row = { accountId: w.checking, date: DAY, amount: -1_000, description: 'SQ *CAFE', merchant: 'Cafe', confirmed: true, ...over }
  return find((await addTxns(me, [row], randomUUID()))[0]!)
}
const fails = (call: Promise<unknown>, code: WriteErrorCode) =>
  expect(call).rejects.toSatisfy((e) => e instanceof WriteError && e.code === code)
const suggester = async () => db.client(await db.connect(w.me, 'suggest'))

beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  w = await seed(db)
  me = db.client(w.me)
})

describe('changing a row that someone was looking at', () => {
  it('is refused once anything about it is different, and leaves the other change alone', async () => {
    const changes = [
      { date: '2026-01-06' }, { amount: -900, splits: [{ jobId: null, amount: -900 }] }, { description: 'x' }, { merchant: 'x' },
      { confirmed: false }, { splits: [{ jobId: w.dining, amount: -1_000 }] },
    ]
    for (const change of changes) {
      const seen = await add()
      await updateTxn(me, seen.id, change)
      const now = await find(seen.id)
      await fails(updateTxn(me, seen.id, { merchant: 'Mine' }, seen), 'changed_since')
      await fails(deleteTxn(me, seen), 'changed_since')
      await fails(giveJobs(me, [{ txn: seen, splits: seen.splits }]), 'changed_since')
      expect(await find(seen.id)).toEqual(now)
      await updateTxn(me, seen.id, { merchant: 'Mine' }, now)
    }
  })

  it('goes ahead when it is the same, in whatever order its parts arrive', async () => {
    const seen = await add({ splits: [{ jobId: w.dining, amount: -400 }, { jobId: null, amount: -600 }] })
    await updateTxn(me, seen.id, { merchant: 'Mine' }, { ...seen, splits: seen.splits.toReversed() })
    await deleteTxn(me, await find(seen.id))
    expect((await load()).txns).toEqual([])
    await fails(deleteTxn(me, seen), 'not_found')
    await fails(updateTxn(me, seen.id, { merchant: 'x' }, seen), 'not_found')
  })

  it('deletes only an ordinary row, and only for its owner', async () => {
    await saveTransfer(me, { fromAccountId: w.checking, toAccountId: w.savings, amount: 5, date: DAY, description: 'x', key: 'k' })
    const [half] = (await load()).txns
    await fails(deleteTxn(me, half!), 'invalid_transfer')
    const row = await add()
    await fails(deleteTxn(await suggester(), row), 'not_allowed')
    await fails(deleteTxn(db.client(await db.person()), row), 'not_found')
  })
})

describe('transfers', () => {
  const pay = { amount: 20_000, date: DAY, description: 'Card payment' }
  const halves = async (id: string): Promise<[Txn, Txn]> => {
    const rows = (await load()).txns.filter((t) => t.transferId === id)
    return [rows.find((t) => t.amount < 0)!, rows.find((t) => t.amount > 0)!]
  }
  const make = async (over = {}) => {
    const id = await saveTransfer(me, {
      ...pay, fromAccountId: w.checking, toAccountId: w.visa, inDebtPortion: 20_000, splits: [{ jobId: w.visaDebt, amount: -20_000 }], key: randomUUID(), ...over,
    })
    return halves(id)
  }

  it('change on both sides together', async () => {
    const seen = await make()
    await updateTransfer(me, seen, { amount: 5_000, date: '2026-01-07', outDebtPortion: 0, inDebtPortion: 4_000, splits: [{ jobId: w.visaDebt, amount: -4_000 }, { jobId: null, amount: -1_000 }] })
    const [out, back] = await halves(seen[0].transferId!)
    expect([out.amount, back.amount, out.date, back.date, back.debtPortion]).toEqual([-5_000, 5_000, '2026-01-07', '2026-01-07', 4_000])
    expect([out.description, back.splits]).toEqual(['Card payment', []])
    await fails(updateTransfer(me, seen, { description: 'x' }), 'changed_since')
    await fails(updateTransfer(me, [out, back], { splits: [{ jobId: w.rent, amount: -5_000 }] }), 'job_not_allowed')
    await fails(updateTransfer(await suggester(), [out, back], { description: 'x' }), 'not_allowed')
    await updateTransfer(me, [out, back], { description: 'Visa' })
    expect((await halves(out.transferId!)).map((t) => [t.description, t.merchant])).toEqual([['Visa', 'Visa'], ['Visa', 'Visa']])
  })

  it('are joined and taken apart only as they were seen', async () => {
    const [out, back] = [await add({ amount: -700 }), await add({ accountId: w.savings, amount: 700 })]
    await updateTxn(me, back.id, { date: '2026-01-06' })
    await fails(saveTransfer(me, { outTxnId: out.id, inTxnId: back.id, seen: [out, back] }), 'changed_since')
    const id = await saveTransfer(me, { outTxnId: out.id, inTxnId: back.id, seen: [out, await find(back.id)] })
    const seen = await halves(id)
    await updateTransfer(me, seen, { description: 'To savings' })
    await fails(removeTransfer(me, id, { keepRows: false, seen }), 'changed_since')
    await removeTransfer(me, id, { keepRows: false, seen: await halves(id) })
    expect((await load()).txns).toEqual([])
  })

  it('count on the day an account starts only if the person says so', async () => {
    const on = { fromAccountId: w.checking, toAccountId: w.savings, amount: 5, date: START, description: '' }
    const counted = async (id: string) => (await halves(id)).map((t) => t.counted)
    const id = await saveTransfer(me, { ...on, key: 'a' })
    expect(await counted(id)).toEqual([false, false])
    expect(await counted(await saveTransfer(me, { ...on, counted: true, key: 'b' }))).toEqual([true, true])
    await updateTransfer(me, await halves(id), { outCounted: true, inCounted: true })
    expect(await counted(id)).toEqual([true, true])
    await fails(saveTransfer(me, { ...on, key: 'b' }), 'key_reused')
  })
})

describe('giving many rows their jobs', () => {
  it('saves all of them, confirmed, or none', async () => {
    const rows = [await add({ confirmed: false }), await add({ confirmed: false, amount: -2_000 })]
    const refund = await add({ accountId: w.visa, amount: 900, confirmed: false })
    const to = (jobId: string) => rows.map((txn) => ({ txn, splits: [{ jobId, amount: txn.amount }] }))
    await giveJobs(me, [...to(w.dining), { txn: refund, splits: [{ jobId: null, amount: 900 }], debtPortion: 900 }])
    const l = await load()
    expect(l.txns.every((t) => t.confirmed)).toBe(true)
    expect(jobAvailable(l, w.dining)).toBe(-3_000)
    expect((await find(refund.id)).debtPortion).toBe(900)

    const [first, second] = l.txns.filter((t) => t.accountId === w.checking)
    await updateTxn(me, second!.id, { merchant: 'x' })
    await fails(giveJobs(me, [first!, second!].map((txn) => ({ txn, splits: [{ jobId: w.rent, amount: txn.amount }] }))), 'changed_since')
    expect(jobAvailable(await load(), w.rent)).toBe(0)
  })

  it('is for the person', async () => {
    const txn = await add()
    await fails(giveJobs(await suggester(), [{ txn, splits: txn.splits }]), 'not_allowed')
    await fails(giveJobs(me, []), 'invalid')
  })
})

describe('an import', () => {
  const map: CsvMap = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: false }
  const rows = (...amounts: number[]): DraftTxn[] => {
    const fingerprint = fingerprinter(w.checking)
    return amounts.map((amount) => ({ date: DAY, amount, description: 'Shop', merchant: 'Shop', fingerprint: fingerprint(DAY, amount, 'Shop') }))
  }

  it('happens once for one key, and its answer can be found out', async () => {
    const first = await importTxns(me, w.checking, rows(-5, -6), map, 'k')
    expect(first.added).toBe(2)
    expect(await importTxns(me, w.checking, rows(-5, -6), map, 'k')).toEqual(first)
    await fails(importTxns(me, w.checking, rows(-5), map, 'k'), 'key_reused')
    expect(await settleWrite(me, 'k')).toBe('saved')
    expect(await settleWrite(me, 'lost')).toBe('cancelled')
    await fails(importTxns(me, w.checking, rows(-7), map, 'lost'), 'cancelled')
    expect((await load()).txns.map((t) => t.importBatchId)).toEqual([first.batchId, first.batchId])
    expect(await loadImports(me)).toMatchObject([{ id: first.batchId, accountId: w.checking, key: 'k' }])
  })

  it('starts purchases with the job a rule says, and money in with none, to be looked at', async () => {
    await setRule(me, { merchant: 'Shop', jobId: w.dining })
    const { batchId } = await importTxns(me, w.visa, rows(-500, 5_000), map, 'k')
    const l = await load()
    expect(l.txns.filter((t) => t.importBatchId === batchId).toSorted((a, b) => a.amount - b.amount).map((t) => [t.splits, t.confirmed])).toEqual([
      [[{ jobId: w.dining, amount: -500 }], false], [[{ jobId: null, amount: 5_000 }], false],
    ])
  })

  it('remembers what the bank called each merchant, whatever it is called since', async () => {
    await importTxns(me, w.checking, rows(-5), map, 'k')
    const [row] = (await load()).txns
    await updateTxn(me, row!.id, { merchant: 'My shop' })
    expect(await find(row!.id)).toMatchObject({ merchant: 'My shop', importedAs: 'Shop' })
    expect((await add()).importedAs).toBe(null)
    // Only an import says so: a made-up name would send a rule to the wrong merchant.
    await expect(mine((sql) => sql('insert into transactions (account_id, date, amount, imported_as) values ($1, $2, -5, $3)', [w.checking, DAY, 'x']))).rejects.toThrow('imported_as_for_imports')
    await expect(mine((sql) => sql("update transactions set imported_as = 'x'"))).rejects.toThrow('permission denied')
  })

  it('is undone only while it is as the confirmation showed it', async () => {
    const { batchId } = await importTxns(me, w.checking, rows(-5, -700), map, 'k')
    const ofBatch = async () => (await load()).txns.filter((t) => t.importBatchId === batchId)
    const seen = await ofBatch()
    const changes: ((t: Txn) => Promise<unknown>)[] = [
      (t) => giveJobs(me, [{ txn: t, splits: [{ jobId: w.dining, amount: t.amount }] }]),
      async (t) => saveTransfer(me, { outTxnId: t.id, inTxnId: (await add({ accountId: w.savings, amount: -t.amount })).id }),
      async () => deleteTxn(me, (await ofBatch()).find((t) => t.transferId === null)!),
    ]
    let last = seen
    const edit = async (patch: { description?: string; confirmed?: boolean }) => {
      await updateTxn(me, last.find((t) => t.amount === -700)!.id, patch)
      await fails(undoImport(me, batchId, last), 'figures_changed')
      last = await ofBatch()
    }
    await edit({ description: 'Gift for Sam' })
    await edit({ confirmed: true })
    for (const change of changes) {
      await change(last.find((t) => t.amount === -700)!)
      await fails(undoImport(me, batchId, last), 'figures_changed')
      last = await ofBatch()
    }
    expect(last).toHaveLength(1)
    await undoImport(me, batchId, last)
    expect(await ofBatch()).toEqual([])
    expect(await loadImports(me)).toEqual([])
  })

  it('leaves behind what the next one needs, and undoing it takes that away', async () => {
    expect(await loadForImport(me, w.checking)).toEqual({ taken: new Set(), map: null })
    const eight = rows(-1, -2, -3, -4, -5, -6, -7, -8)
    const { batchId } = await importTxns(me, w.checking, eight, map, 'k')
    expect(await loadForImport(me, w.checking)).toEqual({ taken: new Set(eight.map((r) => r.fingerprint)), map })
    expect((await loadForImport(me, w.savings)).taken.size).toBe(0)
    await undoImport(me, batchId)
    expect((await loadForImport(me, w.checking)).taken.size).toBe(0)
    expect(await loadImports(me)).toEqual([])
  })
})

it('a corrected balance is marked as an adjustment, and nothing else is', async () => {
  await add()
  await correctBalance(me, { accountId: w.checking, balance: 5, date: DAY, key: 'k' })
  const l = await load()
  expect(accountBalance(l, w.checking)).toBe(5)
  expect(l.txns.map((t) => [t.description, t.adjustment]).toSorted()).toEqual([['Balance adjustment', true], ['SQ *CAFE', false]])
})

it('a row can only be called an adjustment by correcting a balance, whoever says so', async () => {
  const row = await add()
  const says = `insert into transactions (account_id, date, amount, adjustment) values ('${w.checking}', '${DAY}', -5, true)`
  const ai = await db.connect(w.me, 'suggest')
  for (const [who, reason] of [[w.me, 'not_allowed'], [ai, DENIED]] as const) {
    await expect(db.as(who, (sql) => sql(says))).rejects.toThrow(reason)
    await expect(db.as(who, (sql) => sql(`update transactions set adjustment = true where id = '${row.id}'`))).rejects.toThrow('permission denied')
    // Not in the same request as a real one either.
    await expect(db.as(who, async (sql) => {
      await sql(`select correct_balance('${w.checking}', 5, '${DAY}', '${randomUUID()}')`)
      await sql(says)
    })).rejects.toThrow('not_allowed')
  }
  await correctBalance(me, { accountId: w.checking, balance: 7, date: DAY, key: randomUUID() })
  expect((await load()).txns.map((t) => t.adjustment).toSorted()).toEqual([false, true])
})

it('joining two rows of history changes no balance and no job', async () => {
  const past = { date: '2025-12-20', amount: -50_000 }
  const [out, back] = [await add(past), await add({ ...past, accountId: w.visa, amount: 50_000 })]
  const figures = async () => {
    const l = await load()
    return [w.checking, w.visa].map((id) => accountBalance(l, id)).concat(summary(l).noJobYet)
  }
  const before = await figures()
  await saveTransfer(me, { outTxnId: out.id, inTxnId: back.id, seen: [out, back] })
  expect((await load()).txns.every((t) => t.transferId !== null && !t.counted)).toBe(true)
  expect(await figures()).toEqual(before)
})

describe('merchant rules', () => {
  it('are set, changed and removed by the person', async () => {
    await setRule(me, { merchant: 'Corner Cafe', jobId: w.dining })
    await setRule(me, { merchant: 'CORNER CAFE', jobId: w.rent })
    const rules = await loadRules(me)
    expect(rules).toMatchObject([{ merchant: 'Corner Cafe', jobId: w.rent }])
    await fails(setRule(await suggester(), { merchant: 'Gym', jobId: w.rent }), 'not_allowed')
    await fails(setRule(me, { merchant: 'Gym', jobId: randomUUID() }), 'in_use')
    await removeRule(me, rules[0]!.id)
    await removeRule(me, rules[0]!.id)
    expect(await loadRules(me)).toEqual([])
  })
})

describe('a repeating payment made a bill', () => {
  const suggestion = { kind: 'repeat', about: 'monthly cedar gym', amount: 5_000 } as const
  const job = { name: 'Gym', kind: 'bill', target: 5_200, dueDate: '2026-04-15', repeat: 'monthly', accountId: null } as const
  const bills = async () => (await load()).jobs.filter((j) => j.name === 'Gym')
  const accept = (key: string, over = {}) => acceptBill(me, { job, suggestion, rule: null, ...over }, key)

  it('is saved with its answer and its rule, together and once', async () => {
    await setRule(me, { merchant: 'CEDAR GYM', jobId: w.dining })
    const id = await accept('k', { rule: 'Cedar Gym' })
    expect(await accept('k', { rule: 'Cedar Gym' })).toBe(id)
    await fails(accept('k', { job: { ...job, target: 1 } }), 'key_reused')
    expect(await bills()).toMatchObject([{ id, ...job }])
    expect(await loadDismissals(me)).toEqual([suggestion])
    expect(await loadRules(me)).toMatchObject([{ merchant: 'CEDAR GYM', jobId: id }])
    expect(await settleWrite(me, 'k')).toBe('saved')
    expect(await settleWrite(me, 'lost')).toBe('cancelled')
    await fails(accept('lost', { suggestion: { ...suggestion, about: 'x' } }), 'cancelled')
  })

  it('is refused once that suggestion has an answer, from any device, though its price has drifted', async () => {
    await accept('k')
    await fails(accept('j'), 'already_answered')
    await fails(accept('j', { suggestion: { ...suggestion, amount: 5_400 } }), 'already_answered')
    expect(await bills()).toHaveLength(1)
    // Another payment to the same merchant is another suggestion.
    await accept('j', { suggestion: { ...suggestion, amount: 900 } })
    await dismiss(me, { ...suggestion, about: 'weekly cedar gym' })
    await fails(accept('l', { suggestion: { ...suggestion, about: 'weekly cedar gym' } }), 'already_answered')
    expect(await bills()).toHaveLength(2)
  })

  it('leaves nothing behind when any of it fails, and is for the person', async () => {
    await fails(accept('k', { rule: ' ' }), 'invalid')
    await fails(accept('k', { job: { ...job, name: ' ' } }), 'invalid')
    expect([await bills(), await loadDismissals(me)]).toEqual([[], []])
    await fails(acceptBill(await suggester(), { job, suggestion, rule: null }, 'k'), 'not_allowed')
  })
})

describe('a suggestion turned down', () => {
  it('stays down, once, for this person only', async () => {
    const no = { kind: 'repeat', about: 'monthly cedar gym', amount: 5_000 } as const
    await dismiss(me, no)
    await dismiss(me, no)
    await dismiss(me, { kind: 'transfer', about: 'a b', amount: null })
    expect((await loadDismissals(me)).toSorted((a, b) => a.kind.localeCompare(b.kind))).toEqual([no, { kind: 'transfer', about: 'a b', amount: null }])
    expect(await loadDismissals(db.client(await db.person()))).toEqual([])
    await fails(dismiss(await suggester(), { ...no, about: 'x' }), 'not_allowed')
    await expect(mine((sql) => sql('update dismissed_suggestions set amount = 1'))).rejects.toThrow('permission denied')
  })
})

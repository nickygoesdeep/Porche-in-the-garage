import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { accountBalance, summary } from '../../core/src/ledger.js'
import type { AccountKind, Cents, Ledger, Txn } from '../../core/src/types.js'
import { loadLedger } from '../../data/loadLedger.js'
import { addTxns, correctBalance, importTxns, removeTransfer, saveTransfer, updateTransfer } from '../../data/writes.js'
import { asTransfer, emptyTransferFields, fieldsOfTransfer, joinPlan, readTransferFields, transferPatch, withTransfer } from '../../web/src/lib/transferFields.js'
import { addAccount, TODAY } from './fixtures.js'
import { createDb, type Caller, type TestDb } from './harness.js'

// On an account's first day a row can be in the starting balance already. Whatever adds or joins rows that day must
// leave net worth as it is, unless the person says that money came or went since.

let db: TestDb
let person: Caller
let me: SupabaseClient
let id: Record<'checking' | 'savings' | 'visa' | 'amex' | 'loan', string>
beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  person = await db.person()
  me = db.client(person)
  id = await db.as(person, async (sql) => {
    const add = async (kind: AccountKind, balance: Cents, over: object = {}) => (await addAccount(sql, kind, balance, { start_date: TODAY, ...over })).id as string
    return {
      checking: await add('checking', 100_000),
      savings: await add('savings', 50_000),
      visa: await add('card', -50_000, { start_carried_debt: 30_000 }),
      amex: await add('card', -20_000, { start_carried_debt: 20_000 }),
      loan: await add('loan', -900_000),
    }
  })
})

const removeRows = () => db.as(person, (sql) => sql('delete from transactions'))
const load = () => loadLedger(me)
const START_WORTH = 100_000 + 50_000 - 50_000 - 20_000 - 900_000
const worth = (l: Ledger) => summary(l).netWorth
const row = (accountId: string, amount: number, counted: boolean) => ({ accountId, date: TODAY, amount, description: 'Moved', merchant: 'Moved', counted })
const add = async (...rows: ReturnType<typeof row>[]): Promise<Txn[]> => {
  const ids = await addTxns(me, rows, randomUUID())
  const { txns } = await load()
  return ids.map((one) => txns.find((t) => t.id === one)!)
}
const PAIRS = [['checking', 'savings'], ['checking', 'visa'], ['checking', 'loan'], ['visa', 'amex'], ['visa', 'checking']] as const

describe('on the day accounts start', () => {
  for (const [from, to] of PAIRS) {
    it(`joining two rows from ${from} to ${to} changes no balance, whichever of them count, nor does separating them`, async () => {
      for (const [outCounts, backCounts] of [[true, true], [true, false], [false, true], [false, false]] as const) {
        const [out, back] = await add(row(id[from], -20_000, outCounts), row(id[to], 20_000, backCounts))
        const before = await load()
        const { outDebtPortion, inDebtPortion, splits } = joinPlan(before, out!, back!, 'none')
        const transfer = await saveTransfer(me, { outTxnId: out!.id, inTxnId: back!.id, outDebtPortion, inDebtPortion, splits, seen: [out!, back!] })
        const joined = await load()
        for (const a of before.accounts) expect(accountBalance(joined, a.id)).toBe(accountBalance(before, a.id))
        await removeTransfer(me, transfer, { keepRows: true })
        expect(worth(await load())).toBe(worth(before))
        await removeRows()
      }
    })

    it(`adding the other half of a move from ${from} to ${to} leaves net worth right, whichever half was there`, async () => {
      for (const counted of [true, false]) {
        for (const isOut of [true, false]) {
          const [there] = await add(isOut ? row(id[from], -20_000, counted) : row(id[to], 20_000, counted))
          const l = await load()
          const move = asTransfer(l, there!, isOut ? id[to] : id[from], 'none')
          expect(move.asksIfInStart).toBe(true)
          const [half] = await add(row(isOut ? id[to] : id[from], -there!.amount, move.otherCounts))
          const [out, back] = isOut ? [there!, half!] : [half!, there!]
          await saveTransfer(me, { outTxnId: out.id, inTxnId: back.id, outDebtPortion: move.outDebtPortion, inDebtPortion: move.inDebtPortion, splits: move.splits, seen: [out, back] })
          const after = await load()
          expect(worth(after)).toBe(START_WORTH)
          if (!counted) expect(summary(after)).toEqual(summary({ ...after, txns: [] }))
          await removeRows()
        }
      }
    })

    it(`a new transfer from ${from} to ${to} leaves net worth right, in the starting balances or not`, async () => {
      for (const inStart of [true, false]) {
        const fields = { ...emptyTransferFields(TODAY), from: id[from], to: id[to], amount: '200', fromInStart: inStart, toInStart: inStart, choice: 'none' }
        const read = readTransferFields(await load(), fields, TODAY)
        if (!('value' in read)) throw new Error('not read')
        await saveTransfer(me, { ...read.value, key: randomUUID() })
        const after = await load()
        expect(worth(after)).toBe(START_WORTH)
        if (inStart) expect(summary(after)).toEqual(summary({ ...after, txns: [] }))
        await removeRows()
      }
    })
  }

  it('changing the amount of a transfer keeps what counts on each side, and does what the form says it will', async () => {
    for (const [from, to] of PAIRS) {
      for (const [outCounts, backCounts] of [[true, true], [true, false], [false, true], [false, false]] as const) {
        const [out, back] = await add(row(id[from], -20_000, outCounts), row(id[to], 20_000, backCounts))
        const { outDebtPortion, inDebtPortion, splits } = joinPlan(await load(), out!, back!, 'none')
        const transferId = await saveTransfer(me, { outTxnId: out!.id, inTxnId: back!.id, outDebtPortion, inDebtPortion, splits, seen: [out!, back!] })
        const l = await load()
        const rows = l.txns.filter((t) => t.transferId === transferId)
        const seen: [Txn, Txn] = [rows.find((t) => t.amount < 0)!, rows.find((t) => t.amount > 0)!]
        const fields = { ...fieldsOfTransfer(l, seen), amount: '150' }
        const read = readTransferFields(l, fields, TODAY, seen)
        if (!('value' in read)) throw new Error('not read')
        const shown = withTransfer(l, fields, read.value, seen)
        await updateTransfer(me, seen, transferPatch(l, seen, fields, read.value))
        const after = await load()
        const countedOn = (one: Txn) => after.txns.find((t) => t.id === one.id)!.counted
        expect([countedOn(seen[0]), countedOn(seen[1])]).toEqual([outCounts, backCounts])
        expect(summary(after)).toEqual(summary(shown))
        for (const a of l.accounts) expect(accountBalance(after, a.id)).toBe(accountBalance(shown, a.id))
        await removeRows()
      }
    }
  })

  it('each side of a transfer can be put right by itself, in one save', async () => {
    const pairs = [[true, true], [true, false], [false, true], [false, false]] as const
    const id0 = await saveTransfer(me, { fromAccountId: id.checking, toAccountId: id.visa, amount: 20_000, date: TODAY, description: 'Moved', counted: true, key: randomUUID() })
    for (const [outCounts, backCounts] of [...pairs, ...pairs.toReversed()]) {
      const l = await load()
      const rows = l.txns.filter((t) => t.transferId === id0)
      const seen: [Txn, Txn] = [rows.find((t) => t.amount < 0)!, rows.find((t) => t.amount > 0)!]
      const fields = { ...fieldsOfTransfer(l, seen), fromInStart: !outCounts, toInStart: !backCounts }
      const read = readTransferFields(l, fields, TODAY, seen)
      if (!('value' in read)) throw new Error('not read')
      const shown = withTransfer(l, fields, read.value, seen)
      await updateTransfer(me, seen, transferPatch(l, seen, fields, read.value))
      const after = await load()
      expect(after.txns.map((t) => [t.accountId, t.counted]).toSorted()).toEqual([[id.checking, outCounts], [id.visa, backCounts]].toSorted())
      expect(summary(after)).toEqual(summary(shown))
      expect(worth(after)).toBe(START_WORTH + (outCounts ? -20_000 : 0) + (backCounts ? 20_000 : 0))
    }
  })

  it('an import counts nothing, and a corrected balance is what it was corrected to', async () => {
    const map = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: false } as const
    for (const [account, balance] of [['checking', 100_000], ['visa', -50_000]] as const) {
      const file = [{ date: TODAY, amount: -20_000, description: 'Moved', merchant: 'Moved', fingerprint: account }]
      await importTxns(me, id[account], file, map, randomUUID())
      expect(accountBalance(await load(), id[account])).toBe(balance)
      await correctBalance(me, { accountId: id[account], balance: balance + 700, date: TODAY, key: randomUUID() })
      expect(accountBalance(await load(), id[account])).toBe(balance + 700)
    }
    expect(worth(await load())).toBe(START_WORTH + 1_400)
  })
})

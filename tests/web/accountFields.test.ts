import { describe, expect, it } from 'vitest'
import { fieldsOf, readAccountFields, type AccountFields } from '../../web/src/lib/accountFields.js'
import { account } from '../core/build.js'

const typed = (over: Partial<AccountFields>): AccountFields => ({
  kind: 'checking', name: 'Everyday', amount: '3000', reversed: false, paying: null, payingNow: '', ...over,
})
const balances = (over: Partial<AccountFields>) => {
  const read = readAccountFields(typed(over))
  return 'value' in read ? [read.value.startBalance, read.value.startCarriedDebt] : read.errors
}

describe('readAccountFields', () => {
  it('stores what is owned as positive and what is owed as negative', () => {
    expect(balances({})).toEqual([300_000, 0])
    expect(balances({ reversed: true })).toEqual([-300_000, 0])
    expect(balances({ kind: 'loan' })).toEqual([-300_000, 0])
    expect(balances({ kind: 'card', paying: 'now' })).toEqual([-300_000, 0])
    expect(balances({ kind: 'card', reversed: true })).toEqual([300_000, 0])
    expect(Object.is((balances({ kind: 'card', amount: '0' }) as number[])[0], 0)).toBe(true)
  })

  it('splits a card between now and over time', () => {
    expect(balances({ kind: 'card', paying: 'over_time' })).toEqual([-300_000, 300_000])
    expect(balances({ kind: 'card', paying: 'some', payingNow: '500' })).toEqual([-300_000, 250_000])
  })

  it('asks for what is missing instead of assuming', () => {
    expect(balances({ name: ' ', amount: '' })).toEqual({ name: expect.any(String), amount: expect.any(String) })
    expect(balances({ kind: 'card' })).toEqual({ paying: expect.any(String) })
    for (const payingNow of ['', '0', '3000', '3001']) {
      expect(balances({ kind: 'card', paying: 'some', payingNow })).toEqual({ payingNow: expect.any(String) })
    }
  })

  it('ignores answers that belong to another kind of account', () => {
    expect(balances({ kind: 'cash', reversed: true, paying: 'over_time' })).toEqual([300_000, 0])
  })

  it('reads back what it wrote', () => {
    for (const [balance, carried] of [[-300_000, 0], [-300_000, 300_000], [-300_000, 100_000], [500, 0], [0, 0]] as const) {
      const read = readAccountFields(fieldsOf(account('Visa', 'card', balance, carried)))
      expect(read).toEqual({ value: { name: 'Visa', kind: 'card', startBalance: balance, startCarriedDebt: carried } })
    }
  })
})

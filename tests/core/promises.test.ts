import { describe, expect, it } from 'vitest'
import { payNeeded, promiseProgress, type Promise_, promiseWindow } from '../../core/src/promises.js'
import type { Assignment, Ledger, Txn } from '../../core/src/types.js'
import { account, assign, job, jobTxn, ledger, transfer, txn, usd, withAssignments, withTxns } from './build.js'

// Made on Sunday 2026-01-04 at 18:00 UTC; the next check-in is Sunday 2026-01-11.
const MADE_ON = '2026-01-04'
const MADE_AT = '2026-01-04T18:00:00.000Z'
const REVIEW = '2026-01-11'

const promise = (over: Partial<Promise_>): Promise_ => ({
  id: 'p',
  kind: 'limit',
  targetId: 'dining',
  amount: usd(80),
  text: '',
  madeOn: MADE_ON,
  madeAt: MADE_AT,
  result: 'open',
  actual: null,
  ...over,
})

const at = (date: string, createdAt = `${date}T20:00:00.000Z`) => ({ date, createdAt })

const start = ledger({
  accounts: [
    account('checking', 'checking', usd(5000)),
    account('visa', 'card', usd(-5000), usd(5000)),
    account('amex', 'card', usd(-1000), usd(1000)),
    account('car', 'loan', usd(-9000)),
  ],
  jobs: [job('dining'), job('fund', { kind: 'goal' })],
})

describe('promiseWindow', () => {
  const p = promise({})
  it.each([
    ['a week later', '2026-01-11', '2026-01-10'],
    ['three weeks later, still only that week', '2026-01-25', '2026-01-10'],
    ['early', '2026-01-09', '2026-01-08'],
    ['the next day', '2026-01-05', '2026-01-04'],
    ['the same day', '2026-01-04', '2026-01-04'],
  ])('reviewed %s', (_name, reviewDate, to) => {
    expect(promiseWindow(p, reviewDate)).toEqual({ from: MADE_ON, to })
  })
})

describe('limit', () => {
  const p = promise({})
  const spend = (dollars: number, date = '2026-01-07', createdAt?: string): Txn =>
    jobTxn('checking', 'dining', usd(-dollars), at(date, createdAt))
  const result = (txns: Txn[], reviewDate = REVIEW, final = true) =>
    promiseProgress(p, withTxns(start, ...txns), reviewDate, final)

  it.each([
    [79.99, 'kept'],
    [80, 'kept'],
    [80.01, 'missed'],
  ])('spending %d of 80 is %s', (dollars, expected) => {
    expect(result([spend(dollars)])).toEqual({ actual: usd(dollars), result: expected })
  })

  it('is open until the review, or missed once it is passed', () => {
    expect(result([spend(80)], REVIEW, false)).toEqual({ actual: usd(80), result: 'open' })
    expect(promiseProgress(p, withTxns(start, spend(80.01)), REVIEW).result).toBe('missed')
  })

  it('counts its own week only', () => {
    const outside = [spend(500, '2026-01-03'), spend(500, '2026-01-11'), spend(500, '2026-01-20')]
    const inside = [spend(10, '2026-01-04'), spend(20, '2026-01-10')]
    expect(result([...outside, ...inside], '2026-01-25')).toEqual({ actual: usd(30), result: 'kept' })
  })

  it('leaves out what was already entered when promising, compared as moments and not as text', () => {
    const before = spend(500, MADE_ON, '2026-01-04T12:59:00.000-05:00')
    const after = spend(30, MADE_ON, '2026-01-04T13:01:00.000-05:00')
    expect(result([before, after])).toEqual({ actual: usd(30), result: 'kept' })
  })

  it('takes off refunds, never below zero, and ignores history and other jobs', () => {
    expect(result([spend(100), spend(-25)])).toEqual({ actual: usd(75), result: 'kept' })
    expect(result([spend(-25)])).toEqual({ actual: 0, result: 'kept' })
    const split = txn('checking', usd(-90), {
      ...at('2026-01-07'),
      splits: [
        { jobId: 'dining', amount: usd(-60) },
        { jobId: 'fund', amount: usd(-30) },
      ],
    })
    expect(result([split, { ...spend(500), counted: false }]).actual).toBe(usd(60))
  })
})

describe('pay_debt on a card', () => {
  const p = promise({ kind: 'pay_debt', targetId: 'visa', amount: usd(150) })
  const pay = (dollars: number, debt: number, date = '2026-01-07', createdAt?: string): Txn[] =>
    transfer('checking', 'visa', usd(dollars), { toDebtPortion: usd(debt) }).map((t) => ({ ...t, ...at(date, createdAt) }))
  const result = (l: Ledger, reviewDate = REVIEW, final = true) => promiseProgress(p, l, reviewDate, final)
  const charge = (dollars: number, date: string) => jobTxn('visa', 'dining', usd(-dollars), at(date))

  it('with 200 of new charges, needs 350: paying only 150 is missed with nothing off the debt', () => {
    const l = withTxns(start, charge(200, '2026-01-03'))
    expect(payNeeded(p, l)).toBe(usd(350))
    expect(result(withTxns(l, ...pay(150, 0)))).toEqual({ actual: 0, result: 'missed' })
    expect(result(withTxns(l, ...pay(350, 150)))).toEqual({ actual: usd(150), result: 'kept' })
  })

  it('stays kept when more is charged afterwards', () => {
    const l = withTxns(start, ...pay(150, 150), charge(100, '2026-01-08'))
    expect(result(l)).toEqual({ actual: usd(150), result: 'kept' })
  })

  it('is kept as soon as the amount is reached, and open until then', () => {
    expect(promiseProgress(p, withTxns(start, ...pay(100, 100)), REVIEW)).toEqual({ actual: usd(100), result: 'open' })
    const both = withTxns(start, ...pay(100, 100), ...pay(50, 50, '2026-01-09'))
    expect(promiseProgress(p, both, REVIEW)).toEqual({ actual: usd(150), result: 'kept' })
    expect(result(withTxns(start, ...pay(149.99, 149.99)))).toEqual({ actual: usd(149.99), result: 'missed' })
  })

  it.each([
    ['the day before promising', '2026-01-03', REVIEW, 0],
    ['the review day', '2026-01-11', REVIEW, 150],
    ['after an early review', '2026-01-09', '2026-01-08', 0],
    ['more than 7 days after promising, reviewed late', '2026-01-12', '2026-01-25', 0],
    ['7 days after promising, reviewed late', '2026-01-11', '2026-01-25', 150],
  ])('a payment dated %s', (_name, date, reviewDate, dollars) => {
    expect(result(withTxns(start, ...pay(150, 150, date)), reviewDate).actual).toBe(usd(dollars))
  })

  it('leaves out a payment already entered when promising', () => {
    expect(result(withTxns(start, ...pay(150, 150, MADE_ON, '2026-01-04T17:59:00.000Z'))).actual).toBe(0)
    expect(result(withTxns(start, ...pay(150, 150, MADE_ON, '2026-01-04T18:01:00.000Z'))).actual).toBe(usd(150))
  })

  it('is not lowered by a cash advance added to the debt', () => {
    const advance = transfer('visa', 'checking', usd(40), { fromDebtPortion: usd(-40) }).map((t) => ({ ...t, ...at('2026-01-08') }))
    expect(result(withTxns(start, ...pay(150, 150), ...advance)).actual).toBe(usd(150))
  })

  it('does not count a balance transfer, a refund, another card or history', () => {
    const over = at('2026-01-07')
    const moved = transfer('amex', 'visa', usd(150), { toDebtPortion: usd(150), fromDebtPortion: usd(-150) })
    const l = withTxns(
      start,
      ...moved.map((t) => ({ ...t, ...over })),
      txn('visa', usd(150), { ...over, debtPortion: usd(150) }),
      ...transfer('checking', 'amex', usd(150), { toDebtPortion: usd(150) }).map((t) => ({ ...t, ...over })),
      ...pay(150, 150).map((t) => ({ ...t, counted: false })),
    )
    expect(result(l)).toEqual({ actual: 0, result: 'missed' })
  })
})

describe('pay_debt on a loan', () => {
  const p = promise({ kind: 'pay_debt', targetId: 'car', amount: usd(300) })
  it('counts payments into the loan over the same dates', () => {
    const pay = (dollars: number, date: string) =>
      transfer('checking', 'car', usd(dollars)).map((t) => ({ ...t, ...at(date) }))
    const l = withTxns(start, ...pay(100, '2026-01-03'), ...pay(200, '2026-01-05'), ...pay(100, REVIEW), ...pay(100, '2026-01-12'))
    expect(promiseProgress(p, l, '2026-01-25', true)).toEqual({ actual: usd(300), result: 'kept' })
    const drawn = transfer('car', 'checking', usd(50)).map((t) => ({ ...t, ...at('2026-01-06') }))
    expect(promiseProgress(p, withTxns(l, ...drawn), '2026-01-25', true).actual).toBe(usd(300))
    const notPaid = withTxns(start, txn('car', usd(300), at('2026-01-05')), ...transfer('car', 'checking', usd(300)))
    expect(promiseProgress(p, notPaid, REVIEW, true)).toEqual({ actual: 0, result: 'missed' })
  })
})

describe('save', () => {
  const p = promise({ kind: 'save', targetId: 'fund', amount: usd(100) })
  const move = (from: string | null, to: string | null, dollars: number, date: string, createdAt?: string): Assignment => ({
    ...assign(from, to, usd(dollars)),
    ...at(date, createdAt),
  })
  const result = (moves: Assignment[], final = true, reviewDate = REVIEW) =>
    promiseProgress(p, withAssignments(start, ...moves), reviewDate, final)

  it('counts money assigned after promising, including during the review, net of money moved out', () => {
    expect(result([move(null, 'fund', 70, '2026-01-06'), move(null, 'fund', 30, REVIEW)])).toEqual({
      actual: usd(100),
      result: 'kept',
    })
    expect(result([move(null, 'fund', 100, '2026-01-06'), move('fund', 'dining', 1, '2026-01-08')])).toEqual({
      actual: usd(99),
      result: 'missed',
    })
    expect(result([move('fund', null, 20, '2026-01-06')]).actual).toBe(usd(-20))
  })

  it('leaves out what was assigned before promising, even earlier in the same check-in', () => {
    expect(result([move(null, 'fund', 100, MADE_ON, '2026-01-04T17:59:59.000Z')]).actual).toBe(0)
    expect(result([move(null, 'fund', 100, MADE_ON, MADE_AT)]).actual).toBe(0)
    expect(result([move(null, 'fund', 100, MADE_ON, '2026-01-04T18:00:01.000Z')]).actual).toBe(usd(100))
  })

  it('stops at the review date', () => {
    expect(result([move(null, 'fund', 100, '2026-01-12')]).actual).toBe(0)
    expect(result([move(null, 'fund', 100, '2026-01-20')], true, '2026-01-25').result).toBe('kept')
  })

  it('is kept as soon as it is reached and open again if the money is moved back out', () => {
    const saved = [move(null, 'fund', 100, '2026-01-06')]
    expect(result(saved, false).result).toBe('kept')
    expect(result([...saved, move('fund', null, 40, '2026-01-07')], false)).toEqual({ actual: usd(60), result: 'open' })
  })
})

describe('promises the app cannot judge', () => {
  it.each([
    ['own words', promise({ kind: 'own_words', targetId: null, amount: null })],
    ['a deleted job, limit', promise({ targetId: 'gone' })],
    ['a deleted job, save', promise({ kind: 'save', targetId: 'gone' })],
    ['a deleted card', promise({ kind: 'pay_debt', targetId: 'gone' })],
  ])('%s stays open, even at the end', (_name, p) => {
    expect(promiseProgress(p, start, REVIEW)).toEqual({ actual: 0, result: 'open' })
    expect(promiseProgress(p, start, REVIEW, true)).toEqual({ actual: 0, result: 'open' })
    expect(payNeeded(p, start)).toBe(0)
  })

  it('still judges an archived job', () => {
    const l = { ...start, jobs: [job('dining', { archived: true })] }
    expect(promiseProgress(promise({}), l, REVIEW, true)).toEqual({ actual: 0, result: 'kept' })
  })
})

describe('payNeeded', () => {
  const p = promise({ kind: 'pay_debt', targetId: 'visa', amount: usd(150) })
  it('is just the amount with no new charges, on a card in credit, or for a loan', () => {
    expect(payNeeded(p, start)).toBe(usd(150))
    expect(payNeeded({ ...p, targetId: 'car' }, start)).toBe(usd(150))
    const inCredit = { ...start, accounts: [account('visa', 'card', usd(50))] }
    expect(payNeeded(p, inCredit)).toBe(usd(150))
  })

  it('is nothing for other kinds of promise', () => {
    expect(payNeeded(promise({}), start)).toBe(0)
    expect(payNeeded(promise({ kind: 'save', targetId: 'fund' }), start)).toBe(0)
  })
})

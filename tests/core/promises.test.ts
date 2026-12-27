import { describe, expect, it } from 'vitest'
import {
  changedSince, gapOf, howItWent, newChargesOn, isReadyForReview, judgedPeriod, payNeeded, promiseProgress, type Promise_, promiseWindow, settlement,
} from '../../core/src/promises.js'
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
  payTold: null,
  result: 'open',
  actual: null,
  decidedBy: null,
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

describe('a promise made late on Saturday Jan 9, 2027', () => {
  const p = promise({ madeOn: '2027-01-09', madeAt: '2027-01-09T18:00:00.000Z' })

  it('is ready for review once it is 4 days old', () => {
    expect(['2027-01-09', '2027-01-10', '2027-01-12'].map((day) => isReadyForReview(p, day))).toEqual([false, false, false])
    expect(['2027-01-13', '2027-01-17'].map((day) => isReadyForReview(p, day))).toEqual([true, true])
  })

  it('is judged on its own seven days at the Jan 17 check-in', () => {
    expect(promiseWindow(p, '2027-01-17')).toEqual({ from: '2027-01-09', to: '2027-01-15' })
    const l = withTxns(start, jobTxn('checking', 'dining', usd(-300), at('2027-01-11')))
    expect(promiseProgress(p, l, '2027-01-17', true)).toEqual({ actual: usd(300), result: 'missed' })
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

  it('leaves out a payment entered after an early review', () => {
    const paid = withTxns(start, ...pay(150, 150, '2026-01-09'))
    expect(howItWent(p, paid, '2026-01-08', {}, '2026-01-08T18:00:00Z')).toMatchObject({ actual: 0, result: 'missed' })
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
    expect(result(withTxns(start, ...pay(150, 150), ...pay(10, -10))).actual).toBe(usd(150))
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

describe('pay_debt on a card: other ways to keep it', () => {
  const p = promise({ kind: 'pay_debt', targetId: 'visa', amount: usd(150) })
  const during = at('2026-01-07')
  const pay = (dollars: number, debt: number, from = 'checking'): Txn[] =>
    transfer(from, 'visa', usd(dollars), { toDebtPortion: usd(debt) }).map((t) => ({ ...t, ...during }))
  const owing = (owed: number, carried: number): Ledger => ({
    ...start,
    accounts: start.accounts.map((a) => (a.id === 'visa' ? account('visa', 'card', usd(-owed), usd(carried)) : a)),
  })

  describe('nothing left to pay off', () => {
    it('is kept when a payment clears less debt than was promised', () => {
      const l = withTxns(owing(100, 100), ...pay(150, 100))
      expect(promiseProgress(p, l, REVIEW)).toEqual({ actual: usd(100), result: 'kept' })
      expect(promiseProgress(p, l, REVIEW, true)).toEqual({ actual: usd(100), result: 'kept' })
    })

    it('is still kept when something new is bought on the card', () => {
      const l = withTxns(owing(100, 100), ...pay(100, 100), jobTxn('visa', 'dining', usd(-30), at('2026-01-08')))
      expect(promiseProgress(p, l, REVIEW, true)).toEqual({ actual: usd(100), result: 'kept' })
    })

    it('is not kept without a payment in its dates', () => {
      const earlier = pay(150, 100).map((t) => ({ ...t, ...at('2026-01-03') }))
      for (const l of [owing(0, 0), withTxns(owing(100, 100), ...earlier)]) {
        expect(promiseProgress(p, l, REVIEW)).toEqual({ actual: 0, result: 'open' })
        expect(promiseProgress(p, l, REVIEW, true)).toEqual({ actual: 0, result: 'missed' })
      }
    })

    it('is not kept while a cent is left', () => {
      const l = withTxns(owing(100, 100), ...pay(99.99, 99.99))
      expect(promiseProgress(p, l, REVIEW, true)).toEqual({ actual: usd(99.99), result: 'missed' })
    })
  })

  describe('debt moved to another card is not paid off', () => {
    const move = (dollars: number, date: string): Txn[] =>
      transfer('amex', 'visa', usd(dollars), { toDebtPortion: usd(dollars), fromDebtPortion: usd(-dollars) }).map((t) => ({
        ...t,
        ...at(date),
      }))

    it.each([MADE_ON, '2026-01-08', '2026-01-20'])('is not kept by clearing the card with a move on %s', (date) => {
      const l = withTxns(owing(2000, 2000), ...pay(20, 20), ...move(1980, date))
      expect(promiseProgress(p, l, '2026-01-25', true)).toEqual({ actual: usd(20), result: 'missed' })
    })

    it('is still kept by clearing the card when the move was between other cards, or was a refund', () => {
      const l = { ...owing(20, 20), accounts: [...owing(20, 20).accounts, account('store', 'card', usd(-500), usd(500))] }
      const others = transfer('amex', 'store', usd(500), { toDebtPortion: usd(500), fromDebtPortion: usd(-500) })
      const cleared = withTxns(l, ...pay(20, 20), ...others.map((t) => ({ ...t, ...during })))
      expect(promiseProgress(p, cleared, REVIEW, true)).toEqual({ actual: usd(20), result: 'kept' })
      const refund = txn('visa', usd(5), { ...during, debtPortion: usd(5) })
      const refunded = withTxns(owing(25, 25), ...pay(20, 20), refund, jobTxn('amex', 'dining', usd(-9), during))
      expect(promiseProgress(p, refunded, REVIEW, true)).toEqual({ actual: usd(20), result: 'kept' })
    })

    it('is still kept by paying the amount', () => {
      const l = withTxns(owing(2000, 2000), ...pay(150, 150), ...move(1850, '2026-01-08'))
      expect(promiseProgress(p, l, REVIEW, true)).toEqual({ actual: usd(150), result: 'kept' })
    })

    it('does not matter when the move came before the promise, was history, or moved only new charges', () => {
      const before = withTxns(owing(2000, 2000), ...move(1980, '2026-01-03'), ...pay(20, 20))
      expect(promiseProgress(p, before, REVIEW, true)).toEqual({ actual: usd(20), result: 'kept' })
      const history = move(1980, '2026-01-08').map((t) => ({ ...t, counted: false }))
      expect(promiseProgress(p, withTxns(owing(20, 20), ...pay(20, 20), ...history), REVIEW, true).result).toBe('kept')
      const onlyNewCharges = move(30, '2026-01-08').map((t) => ({ ...t, debtPortion: 0 }))
      expect(promiseProgress(p, withTxns(owing(50, 20), ...pay(20, 20), ...onlyNewCharges), REVIEW, true).result).toBe('kept')
    })
  })

  describe('paying what the app said to pay', () => {
    // 200 of new charges when promising, and 45 more afterwards.
    const told = { ...p, payTold: payNeeded(p, owing(5200, 5000)) }
    const l = withTxns(owing(5200, 5000), jobTxn('visa', 'dining', usd(-45), at('2026-01-05')))

    it('is kept, showing what really came off the debt', () => {
      expect(told.payTold).toBe(usd(350))
      expect(promiseProgress(told, withTxns(l, ...pay(350, 105)), REVIEW)).toEqual({ actual: usd(105), result: 'kept' })
    })

    it('is not kept a dollar short', () => {
      const short = withTxns(l, ...pay(349, 104))
      expect(promiseProgress(told, short, REVIEW)).toEqual({ actual: usd(104), result: 'open' })
      expect(promiseProgress(told, short, REVIEW, true)).toEqual({ actual: usd(104), result: 'missed' })
    })

    it('adds up several payments', () => {
      const both = withTxns(l, ...pay(200, 0), ...pay(150, 105))
      expect(promiseProgress(told, both, REVIEW)).toEqual({ actual: usd(105), result: 'kept' })
    })

    it('does not count a balance transfer, a refund or a payment outside its dates', () => {
      const others = withTxns(
        l,
        ...pay(350, 0, 'amex'),
        txn('visa', usd(350), during),
        ...pay(350, 105).map((t) => ({ ...t, ...at('2026-01-12') })),
      )
      expect(promiseProgress(told, others, REVIEW, true)).toEqual({ actual: 0, result: 'missed' })
    })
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

describe('pay_debt on a loan that is paid off', () => {
  const p = promise({ kind: 'pay_debt', targetId: 'car', amount: usd(300), payTold: usd(300) })
  const owing = (dollars: number): Ledger => ({ ...start, accounts: [account('checking', 'checking', usd(5000)), account('car', 'loan', usd(-dollars))] })
  const pay = (dollars: number) => transfer('checking', 'car', usd(dollars)).map((t) => ({ ...t, ...at('2026-01-07') }))

  it('is kept when the last payment is smaller than promised, but not without one', () => {
    expect(promiseProgress(p, withTxns(owing(120), ...pay(120)), REVIEW, true)).toEqual({ actual: usd(120), result: 'kept' })
    expect(promiseProgress(p, withTxns(owing(121), ...pay(120)), REVIEW, true)).toEqual({ actual: usd(120), result: 'missed' })
    expect(promiseProgress(p, owing(0), REVIEW, true)).toEqual({ actual: 0, result: 'missed' })
  })
})

describe('debt moved between cards and loans is not paid off', () => {
  const owed = ledger({
    accounts: [
      account('checking', 'checking', usd(5000)),
      account('visa', 'card', usd(-2000), usd(2000)),
      account('car', 'loan', usd(-9000)),
      account('personal', 'loan', 0),
    ],
  })
  const move = (from: string, to: string, dollars: number, debt = 0): Txn[] =>
    transfer(from, to, usd(dollars), { toDebtPortion: usd(debt) }).map((t) => ({ ...t, ...at('2026-01-07') }))
  const result = (targetId: string, ...txns: Txn[]) =>
    promiseProgress(promise({ kind: 'pay_debt', targetId, amount: usd(150), payTold: usd(150) }), withTxns(owed, ...txns), REVIEW, true)

  it('a loan that pays off the card', () => {
    expect(result('visa', ...move('personal', 'visa', 2000, 2000))).toEqual({ actual: 0, result: 'missed' })
    const small = move('checking', 'visa', 20, 20)
    expect(result('visa', ...small, ...move('personal', 'visa', 1980, 1980))).toEqual({ actual: usd(20), result: 'missed' })
  })

  it('a card that pays the loan', () => {
    expect(result('car', ...move('visa', 'car', 150))).toEqual({ actual: 0, result: 'missed' })
  })

  it('a loan that refinances another', () => {
    expect(result('car', ...move('personal', 'car', 9000))).toEqual({ actual: 0, result: 'missed' })
    const small = move('checking', 'car', 20)
    expect(result('car', ...small, ...move('personal', 'car', 8980))).toEqual({ actual: usd(20), result: 'missed' })
  })

  it('money from checking still counts, for the amount and for clearing the loan', () => {
    expect(result('car', ...move('checking', 'car', 150))).toEqual({ actual: usd(150), result: 'kept' })
    const nearly = { ...owed, accounts: [account('checking', 'checking', usd(500)), account('car', 'loan', usd(-20))] }
    const p = promise({ kind: 'pay_debt', targetId: 'car', amount: usd(150), payTold: usd(150) })
    expect(promiseProgress(p, withTxns(nearly, ...move('checking', 'car', 20)), REVIEW, true).result).toBe('kept')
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

  it('stops at the review', () => {
    const later = withAssignments(start, move(null, 'fund', 100, '2026-01-12'))
    expect(howItWent(p, later, REVIEW, {}, `${REVIEW}T18:00:00Z`)!.actual).toBe(0)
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

describe('howItWent', () => {
  const p = promise({ kind: 'pay_debt', targetId: 'visa', amount: usd(150), payTold: usd(350) })
  /** The Visa owes $5,200 with $5,000 of it old. `dollars` are paid, and `off` of that comes off the old balance. */
  const owing = ledger({ ...start, accounts: [account('checking', 'checking', usd(9000)), account('visa', 'card', usd(-5200), usd(5000))] })
  const pay = (dollars: number, off: number) => transfer('checking', 'visa', usd(dollars), { toDebtPortion: usd(off) }).map((t) => ({ ...t, ...at('2026-01-06') }))

  it('says why a debt promise was kept', () => {
    expect(howItWent(p, withTxns(owing, ...pay(350, 150)), REVIEW)).toEqual({ actual: usd(150), result: 'kept', because: 'amount' })
    const spentMore = withTxns(owing, jobTxn('visa', 'dining', usd(-150), at('2026-01-05')), ...pay(350, 0))
    expect(howItWent(p, spentMore, REVIEW)).toEqual({ actual: 0, result: 'kept', because: 'paid_as_told' })
    const small = ledger({ ...start, accounts: [account('checking', 'checking', usd(9000)), account('visa', 'card', usd(-90), usd(90))] })
    expect(howItWent(p, withTxns(small, ...pay(90, 90)), REVIEW)).toEqual({ actual: usd(90), result: 'kept', because: 'cleared' })
  })

  it('gives no reason for a miss, and no answer where only the person knows', () => {
    expect(howItWent(p, withTxns(owing, ...pay(290, 90)), REVIEW)).toEqual({ actual: usd(90), result: 'missed', because: null })
    expect(howItWent(promise({ kind: 'own_words', targetId: null, amount: null, text: 'Call' }), start, REVIEW)).toBeNull()
    expect(howItWent(promise({ targetId: 'gone' }), start, REVIEW)).toBeNull()
  })
})

describe('settlement', () => {
  const over = withTxns(start, jobTxn('checking', 'dining', usd(-95), at('2026-01-06')))
  const under = withTxns(start, jobTxn('checking', 'dining', usd(-79), at('2026-01-06')))
  const own = promise({ kind: 'own_words', targetId: null, amount: null, text: 'Call' })

  it('is the app’s answer, unless the person says they kept what the app counts as missed', () => {
    expect(settlement(promise({}), under, REVIEW, null, null)).toEqual({ result: 'kept', actual: usd(79), decidedBy: 'app' })
    expect(settlement(promise({}), over, REVIEW, null, null)).toEqual({ result: 'missed', actual: usd(95), decidedBy: 'app' })
    expect(settlement(promise({}), over, REVIEW, 'kept', null)).toEqual({ result: 'kept', actual: usd(95), decidedBy: 'user' })
    // A late change made it kept anyway, and the person's word can only help.
    expect(settlement(promise({}), under, REVIEW, 'kept', null)).toEqual({ result: 'kept', actual: usd(79), decidedBy: 'app' })
    expect(settlement(promise({}), under, REVIEW, 'missed', null)).toEqual({ result: 'kept', actual: usd(79), decidedBy: 'app' })
  })

  it('waits for the person where only they know', () => {
    expect(settlement(own, start, REVIEW, null, null)).toBeNull()
    expect(settlement(own, start, REVIEW, 'kept', null)).toEqual({ result: 'kept', actual: null, decidedBy: 'user' })
    expect(settlement(own, start, REVIEW, 'missed', null)).toEqual({ result: 'missed', actual: null, decidedBy: 'user' })
  })
})

describe('judgedPeriod', () => {
  it('is the days that count for each kind, however late the review', () => {
    const late = '2026-01-25'
    expect(judgedPeriod(promise({}), late)).toEqual({ from: MADE_ON, to: '2026-01-10' })
    expect(judgedPeriod(promise({ kind: 'pay_debt', targetId: 'visa' }), late)).toEqual({ from: MADE_ON, to: '2026-01-11' })
    expect(judgedPeriod(promise({ kind: 'save', targetId: 'fund' }), late)).toEqual({ from: MADE_ON, to: late })
    expect(judgedPeriod(promise({ kind: 'pay_debt', targetId: 'visa' }), '2026-01-09')).toEqual({ from: MADE_ON, to: '2026-01-09' })
  })
})

describe('changedSince', () => {
  const settled = promise({ result: 'kept', actual: usd(79), decidedBy: 'app' })
  const review = { on: REVIEW, at: `${REVIEW}T18:00:00Z` }
  const later = `${REVIEW}T20:00:00Z`
  const spent = (dollars: number) => withTxns(start, jobTxn('checking', 'dining', usd(-dollars), at('2026-01-06')))
  it('gives the number a settled promise would have now, when that is different', () => {
    expect(changedSince(settled, spent(79), review, { before: null, next: null })).toBeNull()
    expect(changedSince(settled, spent(95), review, { before: null, next: null })).toBe(usd(95))
    expect(changedSince(promise({}), spent(95), review, { before: null, next: null })).toBeNull()
  })

  describe('for saving', () => {
    const saving = promise({ kind: 'save', targetId: 'fund', result: 'kept', actual: usd(50), decidedBy: 'app' })
    const made = { madeOn: REVIEW, madeAt: review.at, id: 'next' }
    const setAside = { ...assign(null, 'fund', usd(50)), ...at('2026-01-06') }
    const move = (from: string | null, to: string | null, dollars: number, createdAt = later, date = REVIEW) => ({ ...assign(from, to, usd(dollars)), date, createdAt })
    const now = (moves: Assignment[], next: Promise_ | null = null) => changedSince(saving, withAssignments(start, setAside, ...moves), review, { before: null, next })

    it('says when money was moved back out that day, but not when more was set aside', () => {
      expect(now([])).toBeNull()
      expect(now([move('fund', null, 30)])).toBe(usd(20))
      expect(now([move('fund', 'dining', 50)])).toBe(0)
      // Money set aside after the check-in is not a late entry, and only makes up for what was taken out.
      expect(now([move(null, 'fund', 25)])).toBeNull()
      expect(now([move('fund', null, 30), move(null, 'fund', 30)])).toBeNull()
      // A later day is another week's business.
      expect(now([move('fund', null, 50, '2026-01-12T18:00:00Z', '2026-01-12')])).toBeNull()
    })

    it('leaves those moves to a new promise for the same job', () => {
      expect(now([move('fund', null, 30)], promise({ ...saving, ...made, result: 'open', actual: null }))).toBeNull()
      expect(now([move('fund', null, 30)], promise({ ...made }))).toBe(usd(20))
    })

    it('says when a move from that week is gone', () => {
      expect(changedSince(saving, start, review, { before: null, next: null })).toBe(0)
    })
  })

  describe('for a debt', () => {
    const last = promise({ kind: 'pay_debt', targetId: 'visa', amount: usd(150), payTold: usd(150), result: 'missed', actual: 0, decidedBy: 'app' })
    const next = (over: Partial<Promise_> = {}): Promise_ => ({ ...last, id: 'next', madeOn: REVIEW, madeAt: review.at, result: 'open', actual: null, ...over })
    const paid = (createdAt: string, date = REVIEW) =>
      withTxns(start, ...transfer('checking', 'visa', usd(150), { toDebtPortion: usd(150) }).map((t) => ({ ...t, date, createdAt })))

    it('counts a payment made after the check-in toward the new promise for it, and no other', () => {
      const l = paid(later)
      expect(changedSince(last, l, review, { before: null, next: next() })).toBeNull()
      expect(promiseProgress(next(), l, '2026-01-18').actual).toBe(usd(150))
    })

    it('is a late entry for the old one when no new promise covers that account', () => {
      for (const other of [null, next({ targetId: 'amex' }), promise({ madeOn: REVIEW, madeAt: review.at })]) expect(changedSince(last, paid(later), review, { before: null, next: other })).toBe(usd(150))
    })

    it('is still the old one’s when it was made before the check-in, or on an earlier day', () => {
      for (const l of [paid(`${REVIEW}T12:00:00Z`), paid(later, '2026-01-09')]) {
        expect(changedSince(last, l, review, { before: null, next: next() })).toBe(usd(150))
        expect(promiseProgress(next(), l, '2026-01-18').actual).toBe(0)
      }
    })

    it('counts every payment toward exactly one, even when the new promise came later that day', () => {
      const evening = next({ madeAt: `${REVIEW}T23:00:00Z` })
      expect(changedSince(last, paid(later), review, { before: null, next: evening })).toBe(usd(150))
      expect(promiseProgress(evening, paid(later), '2026-01-18').actual).toBe(0)
    })
  })
})

describe('gapOf', () => {
  it('is how far off the amount it was, never below zero', () => {
    expect(gapOf(promise({}), usd(95))).toBe(usd(15))
    expect(gapOf(promise({ kind: 'save' }), usd(-10))).toBe(usd(90))
    expect(gapOf(promise({ kind: 'pay_debt' }), usd(80))).toBe(0)
    expect(gapOf(promise({ kind: 'own_words', amount: null }), 0)).toBe(0)
  })
})

it('newChargesOn is what a card owes beyond the old balance', () => {
  const l = { ...start, accounts: [account('visa', 'card', usd(-5200), usd(5000)), account('credit', 'card', usd(20)), account('car', 'loan', usd(-90))] }
  expect(['visa', 'credit', 'car', 'gone'].map((id) => newChargesOn(l, id))).toEqual([usd(200), 0, 0, 0])
})

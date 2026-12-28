import { describe, expect, it } from 'vitest'
import type { Promise_ } from '../../core/src/promises.js'
import { endWords, payWords, settledWords } from '../../web/src/lib/promiseWords.js'
import { account, job, ledger, transfer, txn, usd, withTxns } from '../core/build.js'

const l = ledger({
  accounts: [account('checking', 'checking', usd(5000)), account('Visa', 'card', usd(-2000), usd(2000)), account('Loan', 'loan', usd(-900))],
  jobs: [job('Dining')],
})
const promise = (over: Partial<Promise_>): Promise_ => ({
  id: 'p', kind: 'limit', targetId: 'Dining', amount: usd(80), text: 'Dining under $80', madeOn: '2026-01-04', madeAt: '2026-01-04T18:00:00Z',
  payTold: null, result: 'open', actual: null, decidedBy: null, ...over,
})
const debt = promise({ kind: 'pay_debt', targetId: 'Visa', amount: usd(150), payTold: usd(350) })
const app = (result: 'kept' | 'missed') => ({ result, decidedBy: 'app' }) as const

describe('endWords', () => {
  it('gives the number when it was kept, and the gap when it was not', () => {
    expect(endWords(promise({}), { actual: usd(79), result: 'kept', because: 'amount' }, app('kept'))).toEqual({
      line: { text: 'Kept: $79 of $80', tone: 'good' },
    })
    expect(endWords(promise({}), { actual: usd(95), result: 'missed', because: null }, app('missed')).line).toEqual({
      text: '$95 of $80, $15 over', tone: 'plain',
    })
    expect(endWords(debt, { actual: usd(100), result: 'missed', because: null }, app('missed')).line.text).toBe('$100 of $150, $50 short')
  })

  it("keeps the app's number beside the person's answer", () => {
    const went = { actual: usd(95), result: 'missed', because: null } as const
    expect(endWords(promise({}), went, { result: 'kept', decidedBy: 'user' })).toEqual({
      line: { text: 'Kept, as you said', tone: 'good' }, more: 'The app counted $95 of $80.',
    })
  })

  it('never calls what came off the old balance the whole payment', () => {
    // $300 was paid, $200 of it for new purchases, and the last $100 of old debt is gone.
    const said = endWords(debt, { actual: usd(100), result: 'kept', because: 'cleared' }, app('kept'))
    expect(said).toEqual({ line: { text: "Kept: it's all paid off", tone: 'good' }, more: '$100 came off the old balance.' })
  })

  it('says what happened when paying as planned took nothing, or only part, off the debt', () => {
    expect(endWords(debt, { actual: 0, result: 'kept', because: 'paid_as_told' }, app('kept')).more).toBe(
      'You paid the $350 you planned; new purchases used it up.',
    )
    expect(endWords(debt, { actual: usd(40), result: 'kept', because: 'paid_as_told' }, app('kept')).more).toBe(
      'You paid the $350 you planned. $40 of it came off the old balance. New purchases used the rest.',
    )
  })
})

describe('settledWords', () => {
  const review = { on: '2026-01-11', at: '2026-01-11T18:00:00Z' }

  it('uses the number recorded then, not the one it would be now', () => {
    expect(settledWords(promise({ result: 'kept', actual: usd(79), decidedBy: 'app' }), l, review, { before: null, next: null }).line.text).toBe('Kept: $79 of $80')
    expect(settledWords(promise({ result: 'missed', actual: usd(95), decidedBy: 'app' }), l, review, { before: null, next: null }).line.text).toBe('$95 of $80, $15 over')
  })

  it('is not changed by a payment that belongs to the next promise', () => {
    // Paid as planned last week, all of it for new purchases. This week's payment is recorded the day that was settled.
    const pay = (date: string, dollars: number, off: number) =>
      transfer('checking', 'Visa', usd(dollars), { toDebtPortion: usd(off) }).map((t) => ({ ...t, date, createdAt: `${date}T20:00:00Z` }))
    const paid = withTxns(l, ...pay('2026-01-06', 350, 0), ...pay('2026-01-11', 150, 150))
    const last = { ...debt, result: 'kept', actual: 0, decidedBy: 'app' } as const
    const next = { ...debt, id: 'next', madeOn: '2026-01-11', madeAt: '2026-01-11T18:00:00Z' }
    expect(settledWords(last, paid, review, { before: null, next }).more).toBe('You paid the $350 you planned; new purchases used it up.')
  })

  it('claims no reason it can no longer see, when what was entered since has changed the figures', () => {
    // No payment is there now, so neither "you paid the $350" nor "it's all paid off" can be said.
    expect(settledWords({ ...debt, result: 'kept', actual: usd(100), decidedBy: 'app' }, l, review, { before: null, next: null })).toEqual({ line: { text: 'Kept', tone: 'good' } })
  })
})

describe('payWords', () => {
  it('says what to pay, and why it is more than the promise when there are new purchases', () => {
    expect(payWords(debt, l)).toBe('That means paying $150 to Visa.')
    expect(payWords(debt, withTxns(l, txn('Visa', usd(-200))))).toBe(
      '$150 off the old balance means paying $350 to Visa, because $200 is new purchases.',
    )
    expect(payWords({ ...debt, targetId: 'Loan' }, l)).toBe('That means paying $150 to Loan.')
  })
})

import { describe, expect, it } from 'vitest'
import { asTransfer, emptyTransferFields, fieldsOfTransfer, joinPlan, outlineOf, readTransferFields, transferPatch, type TransferFields } from '../../web/src/lib/transferFields.js'
import type { Txn } from '../../core/src/types.js'
import { account, job, ledger, transfer, txn, usd, withTxns } from '../core/build.js'

const TODAY = '2026-01-20'
const l = ledger({
  accounts: [
    account('checking', 'checking', usd(1000)), account('savings', 'savings', 0), account('visa', 'card', usd(-500), usd(300)),
    account('loan', 'loan', usd(-900)),
  ],
  jobs: [job('visaDebt', { kind: 'debt', accountId: 'visa' }), job('loanDebt', { kind: 'debt', accountId: 'loan' }), job('dining')],
})
const read = (over: Partial<TransferFields> = {}) => readTransferFields(l, { ...emptyTransferFields(TODAY), from: 'checking', to: 'savings', amount: '350', ...over }, TODAY)
const value = (over: Partial<TransferFields> = {}) => (read(over) as { value: object }).value
const errors = (over: Partial<TransferFields> = {}) => (read(over) as { errors: object }).errors

describe('readTransferFields', () => {
  it('reads a move between everyday accounts', () => {
    expect(value()).toEqual({
      fromAccountId: 'checking', toAccountId: 'savings', amount: usd(350), date: TODAY, description: 'Transfer', counted: true,
      outDebtPortion: 0, inDebtPortion: 0, splits: [{ jobId: null, amount: usd(-350) }],
    })
  })

  it('works out the part of a card payment that comes off the old balance, unless they say', () => {
    expect(value({ to: 'visa' })).toMatchObject({ description: 'Card payment', inDebtPortion: usd(150), splits: [{ jobId: 'visaDebt', amount: usd(-150) }, { jobId: null, amount: usd(-200) }] })
    expect(value({ to: 'visa', debtPart: '300' })).toMatchObject({ inDebtPortion: usd(300) })
    expect(errors({ to: 'visa', debtPart: '301' })).toEqual({ debtPart: 'It can be at most $300.' })
    expect(errors({ to: 'visa', amount: '100', debtPart: '101' })).toEqual({ debtPart: 'It can be at most $100.' })
  })

  it('never saves a part of the old balance that is not on screen', () => {
    // The old balance came over from another card on the 10th. Before that there was none.
    const moved = withTxns(
      ledger({
        accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', 0), account('amex', 'card', usd(-300), usd(300))],
        jobs: l.jobs,
      }),
      ...transfer('visa', 'amex', usd(300), { fromDebtPortion: usd(-300), toDebtPortion: usd(300) }).map((t) => ({ ...t, date: '2026-01-10' })),
    )
    const typed: TransferFields = { ...emptyTransferFields(TODAY), from: 'checking', to: 'visa', amount: '100', debtPart: '60' }
    const saved = (f: TransferFields) => (readTransferFields(moved, f, TODAY) as { value: object }).value
    expect(saved(typed)).toMatchObject({ inDebtPortion: usd(60), splits: [{ jobId: 'visaDebt', amount: usd(-60) }, { jobId: null, amount: usd(-40) }] })
    const earlier = { ...typed, date: '2026-01-05' }
    expect(outlineOf(moved, earlier).mostDebt).toBe(0)
    expect(saved(earlier)).toMatchObject({ inDebtPortion: 0, splits: [{ jobId: null, amount: usd(-100) }] })
    // Not something typed and then left behind by another choice either.
    expect(saved({ ...earlier, debtPart: 'x' })).toMatchObject({ inDebtPortion: 0 })
  })

  it('shows the part an old transfer was saved with, however little is old now', () => {
    const [out, back] = transfer('checking', 'visa', usd(350), { toDebtPortion: usd(300), fromSplits: [{ jobId: 'visaDebt', amount: usd(-300) }, { jobId: null, amount: usd(-50) }] })
    const less = withTxns({ ...l, accounts: l.accounts.map((a) => (a.id === 'visa' ? { ...a, startCarriedDebt: 0 } : a)) }, out!, back!)
    const seen = [out!, back!] as [NonNullable<typeof out>, NonNullable<typeof back>]
    expect(outlineOf(less, fieldsOfTransfer(less, seen), seen)).toMatchObject({ mostDebt: usd(300), plan: { inDebtPortion: usd(300) } })
  })

  it('takes back what came off the old balance, and out of its job, once it is said to be in the starting balance', () => {
    const [out, back] = transfer('checking', 'visa', usd(350), { toDebtPortion: usd(150), fromSplits: [{ jobId: 'visaDebt', amount: usd(-150) }, { jobId: null, amount: usd(-200) }] })
      .map((t) => ({ ...t, date: '2026-01-01' }))
    const all = withTxns(l, out!, back!)
    const seen = [out!, back!] as [NonNullable<typeof out>, NonNullable<typeof back>]
    const now = { ...fieldsOfTransfer(all, seen), fromInStart: true, toInStart: true }
    expect((readTransferFields(all, now, TODAY, seen) as { value: object }).value).toMatchObject({ counted: false, inDebtPortion: 0, splits: [{ jobId: null, amount: usd(-350) }] })
  })

  it('counts a transfer moved off the first day, even if it was said to be in the starting balance', () => {
    const first = { fromInStart: true, toInStart: true, date: '2026-01-01' }
    expect(value(first)).toMatchObject({ counted: false })
    expect(value({ ...first, date: '2026-01-05' })).toMatchObject({ counted: true })
  })

  it('takes money for a loan from the job they choose, which starts as the loan’s own', () => {
    expect(value({ to: 'loan' })).toMatchObject({ description: 'Loan payment', splits: [{ jobId: 'loanDebt', amount: usd(-350) }] })
    expect(value({ to: 'loan', choice: 'dining' })).toMatchObject({ splits: [{ jobId: 'dining', amount: usd(-350) }] })
    expect(errors({ to: 'loan', choice: 'gone' })).toEqual({ choice: 'Choose a job, or "No job yet".' })
    expect(value({ to: 'loan', choice: 'none' })).toMatchObject({ splits: [{ jobId: null, amount: usd(-350) }] })
  })

  it('refuses one account, blanks, and a date to come', () => {
    expect(errors({ from: '', to: '', amount: '' })).toEqual({ from: 'Choose where it came from.', to: 'Choose where it went.', amount: 'Type an amount.' })
    expect(errors({ to: 'checking', date: '2026-02-01' })).toEqual({ to: 'Choose a different account.', date: "That's in the future. Choose today or earlier." })
  })

  it('fills a form in with a transfer as it is, and reads back the same', () => {
    const [out, back] = transfer('checking', 'visa', usd(350), { toDebtPortion: usd(150), fromSplits: [{ jobId: 'visaDebt', amount: usd(-150) }, { jobId: null, amount: usd(-200) }] })
    const all = withTxns(l, out!, back!)
    const seen = [out!, back!] as [typeof out & {}, typeof back & {}]
    expect((readTransferFields(all, fieldsOfTransfer(all, seen), TODAY, seen) as { value: object }).value).toMatchObject({
      amount: usd(350), date: out!.date, description: out!.description, inDebtPortion: usd(150), splits: out!.splits,
    })
  })
})

describe('changing a transfer whose rows differ', () => {
  const START = '2026-01-01'
  /** $350 to the Visa, $150 of it off the old balance, with each row's own day and whether it counts. */
  const of = (outDate: string, outCounts: boolean, backDate: string, backCounts: boolean) => {
    const [out, back] = transfer('checking', 'visa', usd(350), { toDebtPortion: backCounts ? usd(150) : 0 })
    const seen: [Txn, Txn] = [{ ...out!, date: outDate, counted: outCounts }, { ...back!, date: backDate, counted: backCounts }]
    const all = withTxns(l, ...seen)
    return (over: Partial<TransferFields> = {}) => {
      const fields = { ...fieldsOfTransfer(all, seen), ...over }
      const { value } = readTransferFields(all, fields, TODAY, seen) as { value: Parameters<typeof transferPatch>[3] }
      return { value, asks: outlineOf(all, fields, seen).asksIfInStart, inStart: { from: fields.fromInStart, to: fields.toInStart }, patch: transferPatch(all, seen, fields, value) }
    }
  }

  it.each([
    ['only the money out was in a starting balance', of(START, false, '2026-01-02', true), [true, false], [true, false]],
    ['only the money in was in a starting balance', of('2026-01-02', true, START, false), [false, true], [false, true]],
    ['one side of the same day counts', of(START, false, START, true), [true, true], [true, false]],
    ['the other side of the same day counts', of(START, true, START, false), [true, true], [false, true]],
    ['the money left before its account started', of('2025-12-31', false, START, true), [false, true], [false, false]],
  ])('keeps both days and what counts when %s', (_, edit, asks, inStart) => {
    expect(edit()).toMatchObject({ asks: { from: asks[0], to: asks[1] }, inStart: { from: inStart[0], to: inStart[1] } })
    const { patch } = edit({ amount: '400', description: 'Paid the card' })
    expect(patch).toMatchObject({ amount: usd(400), description: 'Paid the card' })
    expect(patch).not.toHaveProperty('date')
    expect(patch).not.toHaveProperty('outCounted')
    expect(patch).not.toHaveProperty('inCounted')
  })

  it('works out the old balance from the row on the card, and the job from the row that left', () => {
    expect(of(START, false, '2026-01-02', true)({ amount: '400' }).value).toMatchObject({ inDebtPortion: usd(200), splits: [{ jobId: null, amount: usd(-400) }] })
    expect(of('2025-12-31', false, START, true)({ amount: '400' }).value).toMatchObject({ inDebtPortion: usd(200), splits: [{ jobId: null, amount: usd(-400) }] })
    expect(of('2026-01-02', true, START, false)({ amount: '400' }).value).toMatchObject({ inDebtPortion: 0, splits: [{ jobId: null, amount: usd(-400) }] })
    expect(of(START, true, START, true)({ amount: '400' }).value).toMatchObject({ inDebtPortion: usd(200), splits: [{ jobId: 'visaDebt', amount: usd(-200) }, { jobId: null, amount: usd(-200) }] })
  })

  it('gives each row its own answer, both in one save', () => {
    const both = of(START, false, START, true)
    expect(both({ fromInStart: false })).toMatchObject({ patch: { outCounted: true, inCounted: true }, value: { inDebtPortion: usd(150), splits: [{ jobId: 'visaDebt' }, { jobId: null }] } })
    expect(both({ toInStart: true })).toMatchObject({ patch: { outCounted: false, inCounted: false }, value: { inDebtPortion: 0, splits: [{ jobId: null }] } })
    expect(both({ fromInStart: false, toInStart: true })).toMatchObject({ patch: { outCounted: true, inCounted: false }, value: { inDebtPortion: 0, splits: [{ jobId: null }] } })
    expect(of(START, false, '2026-01-02', true)({ fromInStart: false })).toMatchObject({ patch: { outCounted: true, inCounted: true } })
  })

  it('gives both rows a new day', () => {
    expect(of(START, false, '2026-01-02', true)({ date: '2026-01-05' }).patch).toMatchObject({ date: '2026-01-05', outCounted: true, inCounted: true })
  })
})

describe('joinPlan', () => {
  it('takes nothing from a job for money that left before its account started', () => {
    const left = txn('checking', usd(-350), { id: 'left', date: '2026-01-01', counted: false })
    const arrived = txn('visa', usd(350), { id: 'arrived', date: '2026-01-02' })
    expect(joinPlan(withTxns(l, left, arrived), left, arrived)).toMatchObject({ inDebtPortion: usd(150), plan: { jobs: 'none' }, splits: [{ jobId: null, amount: usd(-350) }] })
    const lent = txn('loan', usd(350), { id: 'lent', date: '2026-01-02' })
    expect(joinPlan(withTxns(l, left, lent), left, lent).plan.jobs).toBe('none')
  })
})

describe('asTransfer', () => {
  it('finds the row that is already there on the other side, or says what to add', () => {
    const out = txn('checking', usd(-350), { id: 'out', date: '2026-01-12' })
    const near = txn('visa', usd(350), { id: 'near', date: '2026-01-14' })
    expect(asTransfer(withTxns(l, out), out, 'visa')).toMatchObject({ partner: null, inDebtPortion: usd(150), splits: [{ jobId: 'visaDebt' }, { jobId: null }] })
    expect(asTransfer(withTxns(l, out, near, txn('visa', usd(350), { date: '2026-01-19' })), out, 'visa')).toMatchObject({ partner: { id: 'near' }, inDebtPortion: usd(150) })
    // On the other account's first day the answer decides, and to begin with it is what this row's own is.
    const first = (counted: boolean) => txn('checking', usd(-350), { id: 'first', date: '2026-01-01', counted })
    for (const counted of [true, false]) {
      const seen = first(counted)
      expect(asTransfer(withTxns(l, seen), seen, 'visa')).toMatchObject({ asksIfInStart: true, otherCounts: counted })
      expect(asTransfer(withTxns(l, seen), seen, 'visa', undefined, false)).toMatchObject({ otherCounts: true, inDebtPortion: usd(150), plan: { spending: counted ? usd(150) : 0 } })
      expect(asTransfer(withTxns(l, seen), seen, 'visa', undefined, true)).toMatchObject({ otherCounts: false, inDebtPortion: 0, splits: [{ jobId: null }] })
    }
    // Money that came from an account whose starting balance is without it already was never in a job.
    const into = txn('visa', usd(350), { id: 'into', date: '2026-01-01' })
    expect(asTransfer(withTxns(l, into), into, 'checking', undefined, true)).toMatchObject({ otherCounts: false, inDebtPortion: usd(150), plan: { jobs: 'none' }, splits: [{ jobId: null }] })
    expect(asTransfer(withTxns(l, out), out, 'visa')).toMatchObject({ asksIfInStart: false, otherCounts: true })
    // From the other side: this row is the money that arrived.
    expect(asTransfer(withTxns(l, near), near, 'checking')).toMatchObject({ partner: null, inDebtPortion: usd(150), splits: [{ jobId: 'visaDebt' }, { jobId: null }] })
  })
})

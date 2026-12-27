import { describe, expect, it } from 'vitest'
import { asTransfer, emptyTransferFields, fieldsOfTransfer, readTransferFields, type TransferFields } from '../../web/src/lib/transferFields.js'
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

  it('takes money for a loan from the job they choose, which starts as the loan’s own', () => {
    expect(value({ to: 'loan' })).toMatchObject({ description: 'Loan payment', splits: [{ jobId: 'loanDebt', amount: usd(-350) }] })
    expect(value({ to: 'loan', choice: 'dining' })).toMatchObject({ splits: [{ jobId: 'dining', amount: usd(-350) }] })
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

describe('asTransfer', () => {
  it('finds the row that is already there on the other side, or says what to add', () => {
    const out = txn('checking', usd(-350), { id: 'out', date: '2026-01-12' })
    const near = txn('visa', usd(350), { id: 'near', date: '2026-01-14' })
    expect(asTransfer(withTxns(l, out), out, 'visa')).toMatchObject({ partner: null, inDebtPortion: usd(150), splits: [{ jobId: 'visaDebt' }, { jobId: null }] })
    expect(asTransfer(withTxns(l, out, near, txn('visa', usd(350), { date: '2026-01-19' })), out, 'visa')).toMatchObject({ partner: { id: 'near' }, inDebtPortion: usd(150) })
    // From the other side: this row is the money that arrived.
    expect(asTransfer(withTxns(l, near), near, 'checking')).toMatchObject({ partner: null, inDebtPortion: usd(150), splits: [{ jobId: 'visaDebt' }, { jobId: null }] })
  })
})

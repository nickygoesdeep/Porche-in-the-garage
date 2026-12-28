import { describe, expect, it } from 'vitest'
import { draftFrom, noDraft, NONE, OWN, readPromise, type PromiseDraft } from '../../web/src/lib/promiseDraft.js'
import { account, job, ledger, txn, usd, withTxns } from '../core/build.js'

const l = ledger({
  accounts: [account('checking', 'checking', usd(5000)), account('Visa', 'card', usd(-2000), usd(2000))],
  jobs: [job('Dining'), job('Old', { archived: true })],
})
const own = (over: Partial<PromiseDraft>): PromiseDraft => ({ ...noDraft, choice: OWN, ...over })

describe('readPromise', () => {
  it('needs a choice, and none this week is one', () => {
    expect(readPromise(noDraft, l)).toHaveProperty('errors.choice')
    expect(readPromise({ ...noDraft, choice: NONE }, l)).toEqual({ next: null })
  })

  it('saves the amount as typed over the one suggested, in cents', () => {
    const draft = draftFrom({ kind: 'limit', targetId: 'Dining', amount: usd(90), reason: '' })
    expect(draft.amount).toBe('90')
    expect(readPromise({ ...draft, amount: '72.50' }, l)).toEqual({
      next: { kind: 'limit', targetId: 'Dining', amount: 7250, text: 'Dining under $72.50', payTold: null },
    })
  })

  it('records what a debt promise says to pay', () => {
    const charged = withTxns(l, txn('Visa', usd(-200)))
    expect(readPromise(own({ kind: 'pay_debt', targetId: 'Visa', amount: '150' }), charged)).toMatchObject({ next: { amount: usd(150), payTold: usd(350) } })
    expect(readPromise(own({ kind: 'pay_debt', targetId: 'Visa', amount: '2000.01' }), charged)).toEqual({
      errors: { amount: 'There is $2,000 to pay off.' },
    })
  })

  it('refuses nothing, zero, and a job that is gone', () => {
    expect(readPromise(own({ targetId: 'Old', amount: '' }), l)).toMatchObject({ errors: { target: expect.any(String), amount: expect.any(String) } })
    expect(readPromise(own({ targetId: 'Dining', amount: '0' }), l)).toHaveProperty('errors.amount')
    expect(readPromise(own({ kind: 'own_words', text: '  ' }), l)).toHaveProperty('errors.text')
    expect(readPromise(own({ kind: 'own_words', text: ' Call them ', amount: '5' }), l)).toEqual({
      next: { kind: 'own_words', targetId: null, amount: null, text: 'Call them', payTold: null },
    })
  })
})

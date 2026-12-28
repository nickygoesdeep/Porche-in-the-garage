import { describe, expect, it } from 'vitest'
import type { Promise_ } from '../../core/src/promises.js'
import { ideasFor, promiseIdeas, promiseTargets, smallerPromise } from '../../core/src/suggestPromise.js'
import { account, assign, job, jobTxn, ledger, usd, withTxns } from './build.js'

// A Sunday. February is 14 days off, so there are two weeks left in the month.
const TODAY = '2026-01-18'
const start = ledger({
  accounts: [account('checking', 'checking', usd(5000)), account('Visa', 'card', usd(-2000), usd(2000)), account('Amex', 'card', usd(-300))],
  jobs: [
    job('Dining', { target: usd(400) }), job('Groceries', { target: usd(500) }), job('Fund', { kind: 'goal', target: usd(1000) }),
    job('Visa debt', { kind: 'debt', accountId: 'Visa' }), job('Rent', { kind: 'bill', target: usd(900) }), job('Old', { archived: true }),
  ],
})
const holding = (sums: Record<string, number>) => ({ ...start, assignments: Object.entries(sums).map(([name, dollars]) => assign(null, name, usd(dollars))) })
const spent = (name: string, dollars: number) => jobTxn('checking', name, usd(-dollars), { date: '2026-01-14' })
const last = (over: Partial<Promise_>): Promise_ => ({
  id: 'p', kind: 'limit', targetId: 'Dining', amount: usd(80), text: '', madeOn: '2026-01-11', madeAt: '2026-01-11T18:00:00Z', payTold: null,
  result: 'open', actual: null, decidedBy: null, ...over,
})

describe('promiseTargets', () => {
  it('is what each kind can be about, leaving out what is archived or owes nothing over time', () => {
    expect(promiseTargets(start, 'limit').map((t) => t.id)).toEqual(['Dining', 'Groceries'])
    expect(promiseTargets(start, 'pay_debt').map((t) => t.id)).toEqual(['Visa'])
    expect(promiseTargets(start, 'save').map((t) => t.id)).toEqual(['Fund', 'Rent'])
    expect(promiseTargets(start, 'own_words')).toEqual([])
  })
})

describe('promiseIdeas', () => {
  it('starts with a debt that has money set aside for it, and asks for no more than that', () => {
    const l = withTxns(holding({ 'Visa debt': 150, Dining: 260 }), spent('Dining', 100))
    expect(promiseIdeas(l, TODAY)[0]).toEqual({ kind: 'pay_debt', targetId: 'Visa', amount: usd(150), reason: 'Visa debt has $150 set aside for it.' })
    expect(promiseIdeas(holding({ 'Visa debt': 2500 }), TODAY)[0]!.amount).toBe(usd(2000))
  })

  it('then what was spent on most lately, as an even share of what is left until next month', () => {
    const l = withTxns(holding({ Dining: 263, Groceries: 300 }), spent('Dining', 100), spent('Groceries', 40))
    const ideas = promiseIdeas(l, TODAY)
    expect(ideas[0]).toEqual({ kind: 'limit', targetId: 'Dining', amount: usd(80), reason: 'Dining has $163 to last until Feb 1. This is an even share for one week.' })
    expect(ideas.map((i) => i.targetId)).toEqual(['Dining', 'Groceries', 'Fund'])
  })

  it('then a goal that needs money, and nothing at all when there is nothing to go by', () => {
    expect(promiseIdeas(start, TODAY)).toEqual([{ kind: 'save', targetId: 'Fund', amount: usd(100), reason: 'Fund is $1,000 from its target. $100 a week gets there in 10 weeks.' }])
    expect(promiseIdeas(ledger(), TODAY)).toEqual([])
  })

  it('spreads a goal with a date over the weeks that are left', () => {
    const by = (dueDate: string) => ({ ...start, jobs: [job('Fund', { kind: 'goal', target: usd(1000), dueDate })] })
    expect(ideasFor(by('2026-03-01'), TODAY, 'save', 'Fund')).toMatchObject({ amount: 16_667, reason: 'Fund is $1,000 from its target. This is an even share of the 6 weeks until Mar 1.' })
    expect(ideasFor(by('2026-01-20'), TODAY, 'save', 'Fund')).toMatchObject({ amount: usd(1000), reason: 'Fund is $1,000 from its target, and Jan 20 is less than a week away.' })
    expect(ideasFor(by('2026-01-02'), TODAY, 'save', 'Fund')).toMatchObject({ amount: usd(100) })
  })

  it('is whole cents above zero, whatever is left', () => {
    for (const cents of [1, 99, 499, 501, 12_345]) {
      const l = { ...start, assignments: [assign(null, 'Dining', cents)] }
      const idea = ideasFor(l, TODAY, 'limit', 'Dining')
      if (idea) expect(Number.isSafeInteger(idea.amount) && idea.amount > 0 && idea.amount <= cents).toBe(true)
    }
  })
})

describe('smallerPromise', () => {
  const amounts = (over: Partial<Promise_>, actual: number, l = start) => smallerPromise(last(over), usd(actual), l)?.amount
  it('is a gentler limit, still under what was spent', () => {
    expect(smallerPromise(last({}), usd(95), start)).toEqual({ kind: 'limit', targetId: 'Dining', amount: usd(90), reason: 'Gentler than $80, and still under the $95 you spent.' })
    expect(amounts({}, 80.02)).toBe(usd(80.01))
    expect(amounts({}, 400)).toBe(usd(240))
  })

  it('is what they managed, or half of what they meant to', () => {
    const debt = { kind: 'pay_debt' as const, targetId: 'Visa', amount: usd(150) }
    expect(smallerPromise(last(debt), usd(90), start)).toEqual({ kind: 'pay_debt', targetId: 'Visa', amount: usd(90), reason: 'Smaller than the $150 before.' })
    expect(amounts(debt, 0)).toBe(usd(75))
    expect(amounts({ kind: 'save', targetId: 'Fund', amount: usd(100) }, -40)).toBe(usd(50))
  })

  it('is nothing where there is nothing smaller, or it is gone or paid off', () => {
    expect(smallerPromise(last({ amount: 1, kind: 'save', targetId: 'Fund' }), 0, start)).toBeNull()
    expect(smallerPromise(last({ targetId: 'Old' }), usd(95), start)).toBeNull()
    expect(smallerPromise(last({ kind: 'pay_debt', targetId: 'Amex' }), 0, start)).toBeNull()
    expect(smallerPromise(last({ kind: 'own_words', targetId: null, amount: null, text: 'Call' }), 0, start)).toBeNull()
  })
})

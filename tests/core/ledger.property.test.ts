import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { balanceTransferPortion, carriedDebtRepair, splitCardCredit } from '../../core/src/cards.js'
import { accountBalance, canAssign, carriedDebt, jobAvailable, recordedCarriedDebt, summary } from '../../core/src/ledger.js'
import type { Ledger, Split, Txn } from '../../core/src/types.js'
import { account, assign, job, jobTxn, ledger, repaired, snapshot, transfer, txn } from './build.js'

const CASH = ['checking', 'savings'] as const
const CARDS = ['visa', 'amex'] as const
const JOBS = ['rent', 'dining', 'visa-debt', 'amex-debt'] as const
const RUNS = { seed: 20261226, numRuns: 1000 }

type CardId = (typeof CARDS)[number]
type CashId = (typeof CASH)[number]
type JobId = (typeof JOBS)[number]

/**
 * The same rules written the other way round: running totals changed by each event,
 * with free money tracked directly and never derived from the other numbers.
 */
class Model {
  cash: Record<CashId, number>
  fresh: Record<CardId, number> // new charges; negative when the card is in credit
  carried: Record<CardId, number>
  jobs: Record<JobId, number> = { rent: 0, dining: 0, 'visa-debt': 0, 'amex-debt': 0 }
  fund: number
  free: number

  constructor(s: Start) {
    this.cash = { checking: s.checking, savings: s.savings }
    this.fresh = { visa: s.visa.now, amex: s.amex.now }
    this.carried = { visa: s.visa.later, amex: s.amex.later }
    this.fund = s.fund
    this.free = s.checking + s.savings - s.visa.now - s.amex.now
  }

  /** Spend from a job; whatever its envelope can't cover comes out of free money. */
  spend(jobId: JobId | null, amount: number) {
    if (jobId === null) return void (this.free -= amount)
    const covered = Math.min(amount, Math.max(this.jobs[jobId], 0))
    this.free -= amount - covered
    this.jobs[jobId] -= amount
  }

  /** Put money into a job. Returns how much of it filled an overspent hole, which goes back to free. */
  fill(jobId: JobId, amount: number): number {
    const hole = Math.max(-this.jobs[jobId], 0)
    this.jobs[jobId] += amount
    return Math.min(hole, amount)
  }

  refund(jobId: JobId | null, amount: number) {
    this.free += jobId === null ? amount : this.fill(jobId, amount)
  }

  assign(from: JobId | null, to: JobId | null, amount: number) {
    if (from === null) this.free -= amount
    else this.jobs[from] -= amount
    this.free += to === null ? amount : this.fill(to, amount)
  }

  payCard(card: CardId, amount: number) {
    const newPart = Math.min(amount, Math.max(this.fresh[card], 0))
    const debtPart = Math.min(amount - newPart, this.carried[card])
    const overpaid = amount - newPart - debtPart
    this.fresh[card] -= newPart + overpaid
    this.carried[card] -= debtPart
    return { newPart, debtPart, overpaid }
  }

  /** A credit on a card that still carries debt has really paid off some of that debt. */
  settle(card: CardId) {
    const toDebt = Math.min(Math.max(-this.fresh[card], 0), this.carried[card])
    this.fresh[card] += toDebt
    this.carried[card] -= toDebt
    this.free -= toDebt
  }

  replaceCharge(card: CardId, old: Split[], next: Split[]) {
    for (const s of old) {
      this.fresh[card] += s.amount
      this.refund(s.jobId as JobId | null, -s.amount)
    }
    for (const s of next) {
      this.fresh[card] -= s.amount
      this.spend(s.jobId as JobId | null, -s.amount)
    }
    this.settle(card)
  }
}

const cents = fc.integer({ min: 1, max: 60_000 })
/** `now` below zero is a card in credit, which can't also have debt to pay over time. */
const cardArb = fc
  .record({ now: fc.integer({ min: -30_000, max: 40_000 }), later: fc.integer({ min: 0, max: 80_000 }) })
  .map(({ now, later }) => ({ now, later: now < 0 ? 0 : later }))
const startArb = fc.record({
  checking: fc.integer({ min: 0, max: 200_000 }),
  savings: fc.integer({ min: 0, max: 100_000 }),
  visa: cardArb,
  amex: cardArb,
  fund: fc.integer({ min: 0, max: 100_000 }),
})
type Start = typeof startArb extends fc.Arbitrary<infer T> ? T : never

const jobOrNone = fc.constantFrom<JobId | null>(...JOBS, null)
const eventArb = fc.record({
  type: fc.constantFrom(
    'income', 'cashPurchase', 'cardPurchase', 'splitPurchase', 'cashRefund', 'cardRefund',
    'payCard', 'moveCash', 'moveDebt', 'invest', 'revalue', 'assign', 'history', 'archive',
    'deleteCharge', 'editCharge',
  ),
  amount: cents,
  part: cents,
  cash: fc.constantFrom(...CASH),
  card: fc.constantFrom(...CARDS),
  job: jobOrNone,
  other: jobOrNone,
})
type Event = typeof eventArb extends fc.Arbitrary<infer T> ? T : never

const historyArb = fc.record({ start: startArb, events: fc.array(eventArb, { maxLength: 25 }) })

function begin(s: Start): Ledger {
  return ledger({
    accounts: [
      account('checking', 'checking', s.checking),
      account('savings', 'savings', s.savings),
      account('visa', 'card', -(s.visa.now + s.visa.later), s.visa.later),
      account('amex', 'card', -(s.amex.now + s.amex.later), s.amex.later),
      account('fund', 'investment', s.fund),
    ],
    jobs: JOBS.map((id) => job(id)),
  })
}

/** Records one event in the model and, as the app would, in the ledger. */
function step(l: Ledger, m: Model, e: Event, index: number): Ledger {
  const { amount, cash, card } = e
  const debtJob: JobId = `${card}-debt`
  // One second apart on one date, so snapshots order against transactions by creation time.
  const createdAt = new Date(Date.UTC(2026, 0, 2, 12, 0, index)).toISOString()
  const add = (...txns: Txn[]): Ledger => ({ ...l, txns: [...l.txns, ...txns.map((t) => ({ ...t, createdAt }))] })
  const credit = () => splitCardCredit(amount, -accountBalance(l, card), carriedDebt(l, card))

  switch (e.type) {
    case 'income':
      m.cash[cash] += amount
      m.free += amount
      return add(txn(cash, amount))
    case 'cashPurchase':
      m.cash[cash] -= amount
      m.spend(e.job, amount)
      return add(jobTxn(cash, e.job, -amount))
    case 'cardPurchase':
      m.fresh[card] += amount
      m.spend(e.job, amount)
      return add(jobTxn(card, e.job, -amount))
    case 'splitPurchase': {
      const total = amount + e.part
      m.fresh[card] += total
      m.spend(e.job, amount)
      m.spend(e.other, e.part)
      return add(txn(card, -total, { splits: [{ jobId: e.job, amount: -amount }, { jobId: e.other, amount: -e.part }] }))
    }
    case 'cashRefund':
      m.cash[cash] += amount
      m.refund(e.job, amount)
      return add(jobTxn(cash, e.job, amount))
    case 'cardRefund': {
      const parts = credit()
      expect(parts).toEqual(m.payCard(card, amount))
      const toJob = parts.newPart + parts.overpaid
      m.refund(e.job, toJob)
      return add(
        txn(card, amount, {
          debtPortion: parts.debtPart,
          splits: [{ jobId: e.job, amount: toJob }, { jobId: null, amount: parts.debtPart }],
        }),
      )
    }
    case 'payCard': {
      const parts = credit()
      expect(parts).toEqual(m.payCard(card, amount))
      m.cash[cash] -= amount
      m.spend(debtJob, parts.debtPart)
      const fromSplits: Split[] = [
        { jobId: debtJob, amount: -parts.debtPart },
        { jobId: null, amount: -(parts.newPart + parts.overpaid) },
      ]
      return add(...transfer(cash, card, amount, { fromSplits, toDebtPortion: parts.debtPart }))
    }
    case 'moveCash': {
      const to = cash === 'checking' ? 'savings' : 'checking'
      m.cash[cash] -= amount
      m.cash[to] += amount
      const after = add(...transfer(cash, to, amount))
      expect(summary(after)).toEqual(summary(l))
      return after
    }
    case 'moveDebt': {
      const to: CardId = card === 'visa' ? 'amex' : 'visa'
      const moved = Math.min(amount, m.fresh[card] + m.carried[card])
      if (moved <= 0) return l
      const debt = Math.min(moved, m.carried[card])
      const portion = balanceTransferPortion(moved, carriedDebt(l, card))
      m.carried[card] -= debt
      m.fresh[card] -= moved - debt
      m.carried[to] += debt
      m.fresh[to] += moved - debt
      m.settle(to)
      return add(...transfer(to, card, moved, { fromDebtPortion: -portion, toDebtPortion: portion }))
    }
    case 'invest':
      m.cash[cash] -= amount
      m.fund += amount
      m.spend(e.job, amount)
      return add(...transfer(cash, 'fund', amount, { fromSplits: [{ jobId: e.job, amount: -amount }] }))
    case 'revalue':
      m.fund = amount
      return { ...l, snapshots: [...l.snapshots, snapshot('fund', amount, '2026-01-02', createdAt)] }
    case 'assign': {
      const { job: from, other: to } = e
      const before = m.free
      const trial = structuredClone({ free: m.free, jobs: m.jobs })
      m.assign(from, to, amount)
      const allowed =
        from !== to && (from === null || trial.jobs[from] >= amount) && (m.free >= 0 || m.free >= before)
      expect(canAssign(l, { fromJobId: from, toJobId: to, amount })).toBe(allowed)
      if (allowed) return { ...l, assignments: [...l.assignments, assign(from, to, amount)] }
      Object.assign(m, trial)
      return l
    }
    case 'deleteCharge':
    case 'editCharge': {
      const charges = l.txns.filter((t) => t.accountId === card && t.counted && t.amount < 0 && t.transferId === null)
      const old = charges[e.part % Math.max(1, charges.length)]
      if (!old) return l
      const next = e.type === 'editCharge' ? [{ jobId: e.job, amount: -amount }] : []
      m.replaceCharge(card, old.splits, next)
      const txns = l.txns.flatMap((t) => (t !== old ? [t] : next.map((s) => ({ ...t, amount: s.amount, splits: next }))))
      return { ...l, txns }
    }
    case 'history':
      return add(jobTxn(card, e.job, -amount, { counted: false, date: '2025-12-01', debtPortion: e.part }))
    case 'archive':
      return { ...l, jobs: l.jobs.map((j) => (j.id === e.job ? { ...j, archived: true } : j)) }
  }
}

/** Repairs both cards, checking that free money doesn't move and a second repair finds nothing. */
function repairCards(l: Ledger): Ledger {
  const fixed = CARDS.reduce(repaired, l)
  expect(summary(fixed)).toEqual(summary(l))
  for (const card of CARDS) {
    expect(carriedDebtRepair(fixed, card)).toEqual([])
    expect(recordedCarriedDebt(fixed, card)).toBeLessThanOrEqual(Math.max(0, 0 - accountBalance(fixed, card)))
  }
  return fixed
}

function expectInvariants(l: Ledger) {
  const s = summary(l)
  const held = l.jobs.reduce((sum, j) => sum + Math.max(0, jobAvailable(l, j.id)), 0)
  expect(s.noJobYet + held).toBe(s.spendable)
  let cardCredit = 0
  for (const card of CARDS) {
    const owed = 0 - accountBalance(l, card)
    cardCredit += Math.max(0, -owed)
    expect(carriedDebt(l, card)).toBeGreaterThanOrEqual(0)
    expect(carriedDebt(l, card)).toBeLessThanOrEqual(Math.max(0, owed))
  }
  expect(s.noJobYet).toBeLessThanOrEqual(s.cash + cardCredit - held)
}

function expectMatches(l: Ledger, m: Model) {
  for (const id of CASH) expect(accountBalance(l, id)).toBe(m.cash[id])
  for (const id of CARDS) {
    expect(0 - accountBalance(l, id)).toBe(m.fresh[id] + m.carried[id])
    expect(carriedDebt(l, id)).toBe(m.carried[id])
  }
  for (const id of JOBS) expect(jobAvailable(l, id)).toBe(m.jobs[id])
  expect(accountBalance(l, 'fund')).toBe(m.fund)

  const cash = m.cash.checking + m.cash.savings
  const cardNew = m.fresh.visa + m.fresh.amex
  expect(summary(l)).toEqual({
    cash,
    cardNew,
    spendable: cash - cardNew,
    noJobYet: m.free,
    netWorth: cash - cardNew - m.carried.visa - m.carried.amex + m.fund,
  })
}

describe('random histories', () => {
  it('match an independent running model after every event', async () => {
    await fc.assert(
      fc.property(historyArb, ({ start, events }) => {
        const m = new Model(start)
        let l = begin(start)
        expectMatches(l, m)
        events.forEach((e, i) => {
          const changed = step(l, m, e, i)
          l = repairCards(changed)
          // Only taking back a charge, or moving debt onto a card in credit, can need a repair.
          if (!['deleteCharge', 'editCharge', 'moveDebt'].includes(e.type)) expect(l).toEqual(changed)
          expectMatches(l, m)
          expectInvariants(l)
        })
      }),
      RUNS,
    )
  })

  it('keep the invariants after any transaction is deleted, and the next purchase costs its full amount', async () => {
    await fc.assert(
      fc.property(historyArb, fc.nat(), ({ start, events }, pick) => {
        const m = new Model(start)
        const l = events.reduce((acc, e, i) => repairCards(step(acc, m, e, i)), begin(start))
        const gone = l.txns[pick % Math.max(1, l.txns.length)]
        if (!gone) return
        const same = (t: Txn) => t.id === gone.id || (t.transferId !== null && t.transferId === gone.transferId)
        const left = { ...l, txns: l.txns.filter((t) => !same(t)) }
        expectInvariants(left)
        const fixed = repairCards(left)
        for (const card of CARDS) {
          const bought = { ...fixed, txns: [...fixed.txns, jobTxn(card, null, -1234)] }
          expect(summary(bought).noJobYet).toBe(summary(fixed).noJobYet - 1234)
        }
      }),
      RUNS,
    )
  })
})

it('debt moved onto a card in credit uses up that credit, never adding free money', () => {
  // Amex has a 50 credit; 300 of carried Visa debt moves to it, leaving 250 owed.
  const l = ledger({
    accounts: [account('checking', 'checking', 100_000), account('visa', 'card', -30_000, 30_000), account('amex', 'card', 5_000)],
  })
  expect(summary(l).noJobYet).toBe(105_000)
  const moved = { ...l, txns: transfer('amex', 'visa', 30_000, { fromDebtPortion: -30_000, toDebtPortion: 30_000 }) }
  expect(carriedDebt(moved, 'amex')).toBe(25_000)
  expect(summary(moved).noJobYet).toBe(100_000)
})

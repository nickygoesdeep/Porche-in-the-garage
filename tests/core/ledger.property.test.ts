import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { balanceTransferPortion, splitCardCredit } from '../../core/src/cards.js'
import { accountBalance, canAssign, carriedDebt, jobAvailable, summary } from '../../core/src/ledger.js'
import type { Ledger, Split, Txn } from '../../core/src/types.js'
import { account, assign, job, ledger, snapshot, transfer, txn } from './build.js'

const CASH = ['checking', 'savings'] as const
const CARDS = ['visa', 'amex'] as const
const JOBS = ['rent', 'dining', 'visa-debt', 'amex-debt'] as const
const RUNS = { seed: 20261226, numRuns: 1000 }

type CardId = (typeof CARDS)[number]
type CashId = (typeof CASH)[number]
type JobId = (typeof JOBS)[number]
interface Share {
  job: JobId | null
  amount: number
}

/** What happened, as a person would say it. Amounts are positive. */
type Entry = { seq: number; day: number; amount: number } & (
  | { kind: 'income'; cash: CashId }
  | { kind: 'purchase' | 'refund'; from: CashId | CardId; shares: Share[]; debt: number }
  | { kind: 'payCard'; cash: CashId; card: CardId; debt: number }
  | { kind: 'moveCash'; cash: CashId; to: CashId }
  | { kind: 'moveDebt'; card: CardId; to: CardId; debt: number }
  | { kind: 'invest'; cash: CashId; job: JobId | null }
  | { kind: 'revalue' }
  | { kind: 'history'; card: CardId; job: JobId | null; debt: number }
)
interface Move {
  from: JobId | null
  to: JobId | null
  amount: number
}
interface World {
  start: Start
  entries: Entry[]
  moves: Move[]
  archived: JobId[]
}

const isCard = (id: string): id is CardId => (CARDS as readonly string[]).includes(id)

/**
 * The same rules written the other way round. Cards are two piles (new charges and carried debt),
 * and free money is a running total that is never derived from the other numbers.
 * Always built from scratch, one card at a time and one day at a time.
 */
class Model {
  cash: Record<CashId, number>
  fresh: Record<CardId, number> // negative when the card is in credit
  carried: Record<CardId, number>
  jobs: Record<JobId, number> = { rent: 0, dining: 0, 'visa-debt': 0, 'amex-debt': 0 }
  fund: number
  free: number

  constructor({ start, entries, moves }: World) {
    this.cash = { checking: start.checking, savings: start.savings }
    this.fresh = { visa: start.visa.now, amex: start.amex.now }
    this.carried = { visa: start.visa.later, amex: start.amex.later }
    this.free = start.checking + start.savings - start.visa.now - start.amex.now

    for (const m of moves) {
      if (m.from) this.takeFrom(m.from, m.amount)
      if (m.to) this.putInto(m.to, m.amount)
    }
    for (const e of entries) this.cashAndJobs(e)
    for (const card of CARDS) for (let day = 1; day <= DAYS; day++) this.cardDay(card, entries.filter((e) => e.day === day))

    const later = (a: Entry, b: Entry) => a.day > b.day || (a.day === b.day && a.seq > b.seq)
    const revalued = entries.filter((e) => e.kind === 'revalue').reduce<Entry | null>((a, b) => (a && later(a, b) ? a : b), null)
    this.fund = revalued?.amount ?? start.fund
    for (const e of entries) if (e.kind === 'invest' && (!revalued || later(e, revalued))) this.fund += e.amount
  }

  moveCash(id: CashId, change: number) {
    this.cash[id] += change
    this.free += change
  }
  addFresh(card: CardId, change: number) {
    this.fresh[card] += change
    this.free -= change
  }
  /** What an envelope held is released to free; what it lacked leaves it overspent. */
  takeFrom(id: JobId, amount: number) {
    this.free += Math.min(amount, Math.max(this.jobs[id], 0))
    this.jobs[id] -= amount
  }
  /** Filling an overspent hole ties up no money; the rest is held. */
  putInto(id: JobId, amount: number) {
    this.free -= amount - Math.min(amount, Math.max(-this.jobs[id], 0))
    this.jobs[id] += amount
  }

  cashAndJobs(e: Entry) {
    switch (e.kind) {
      case 'income':
        return this.moveCash(e.cash, e.amount)
      case 'purchase':
        if (!isCard(e.from)) this.moveCash(e.from, -e.amount)
        for (const s of e.shares) if (s.job) this.takeFrom(s.job, s.amount)
        return
      case 'refund':
        if (!isCard(e.from)) this.moveCash(e.from, e.amount)
        for (const s of e.shares) if (s.job) this.putInto(s.job, s.amount)
        return
      case 'payCard':
        this.moveCash(e.cash, -e.amount)
        return this.takeFrom(`${e.card}-debt`, e.debt)
      case 'moveCash':
        this.moveCash(e.cash, -e.amount)
        return this.moveCash(e.to, e.amount)
      case 'invest':
        this.moveCash(e.cash, -e.amount)
        if (e.job) this.takeFrom(e.job, e.amount)
    }
  }

  cardDay(card: CardId, today: Entry[]) {
    // Debt moved in, biggest debt first, then purchases, then whatever lowers the balance.
    const movedIn = today.flatMap((e) => (e.kind === 'moveDebt' && e.to === card ? [e] : []))
    movedIn.sort((a, b) => b.debt - a.debt || b.amount - a.amount)
    for (const e of movedIn) {
      this.addFresh(card, e.amount - e.debt)
      this.carried[card] += e.debt
      this.useCredit(card)
    }
    for (const e of today) if (e.kind === 'purchase' && e.from === card) this.addFresh(card, e.amount)
    for (const e of today) {
      const lowers =
        (e.kind === 'refund' && e.from === card) || ((e.kind === 'payCard' || e.kind === 'moveDebt') && e.card === card)
      if (!lowers) continue
      const paid = Math.min(e.debt, this.carried[card])
      this.carried[card] -= paid
      this.addFresh(card, paid - e.amount)
      this.useCredit(card)
    }
  }

  /** A credit on a card that still carries debt has really paid off some of that debt. */
  useCredit(card: CardId) {
    const paid = Math.min(Math.max(-this.fresh[card], 0), this.carried[card])
    this.carried[card] -= paid
    this.addFresh(card, paid)
  }

  /** How a payment or refund recorded now would be used. */
  creditParts(card: CardId, amount: number) {
    const newPart = Math.min(amount, Math.max(this.fresh[card], 0))
    const debtPart = Math.min(amount - newPart, this.carried[card])
    return { newPart, debtPart, overpaid: amount - newPart - debtPart }
  }
}

/** The transaction rows the app would store for one entry. */
function rowsFor(e: Entry): Txn[] {
  const stamp = {
    date: `2026-01-0${e.day}`,
    createdAt: new Date(Date.UTC(2026, 0, 10, 12, 0, e.seq)).toISOString(),
  }
  const shares = (sign: 1 | -1, list: Share[]): Split[] => list.map((s) => ({ jobId: s.job, amount: sign * s.amount }))
  const rows = (): Txn[] => {
    switch (e.kind) {
      case 'income':
        return [txn(e.cash, e.amount)]
      case 'purchase':
        return [txn(e.from, -e.amount, { splits: shares(-1, e.shares) })]
      case 'refund':
        return [txn(e.from, e.amount, { splits: shares(1, [...e.shares, { job: null, amount: e.debt }]), debtPortion: e.debt })]
      case 'payCard': {
        const fromSplits = shares(-1, [
          { job: `${e.card}-debt`, amount: e.debt },
          { job: null, amount: e.amount - e.debt },
        ])
        return transfer(e.cash, e.card, e.amount, { fromSplits, toDebtPortion: e.debt })
      }
      case 'moveCash':
        return transfer(e.cash, e.to, e.amount)
      case 'moveDebt':
        return transfer(e.to, e.card, e.amount, { fromDebtPortion: -e.debt, toDebtPortion: e.debt })
      case 'invest':
        return transfer(e.cash, 'fund', e.amount, { fromSplits: shares(-1, [{ job: e.job, amount: e.amount }]) })
      case 'history':
        return [txn(e.card, -e.amount, { counted: false, debtPortion: e.debt, splits: shares(-1, [{ job: e.job, amount: e.amount }]) })]
      case 'revalue':
        return []
    }
  }
  return rows().map((t) => ({ ...t, ...stamp }))
}

function ledgerFor({ start, entries, moves, archived }: World): Ledger {
  return ledger({
    accounts: [
      account('checking', 'checking', start.checking),
      account('savings', 'savings', start.savings),
      account('visa', 'card', -(start.visa.now + start.visa.later), start.visa.later),
      account('amex', 'card', -(start.amex.now + start.amex.later), start.amex.later),
      account('fund', 'investment', start.fund),
    ],
    jobs: JOBS.map((id) => job(id, { archived: archived.includes(id) })),
    txns: entries.flatMap(rowsFor),
    assignments: moves.map((m) => assign(m.from, m.to, m.amount)),
    snapshots: entries
      .filter((e) => e.kind === 'revalue')
      .map((e) => snapshot('fund', e.amount, `2026-01-0${e.day}`, new Date(Date.UTC(2026, 0, 10, 12, 0, e.seq)).toISOString())),
  })
}

const DAYS = 5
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
const stepArb = fc.record({
  type: fc.constantFrom(
    'income', 'cashPurchase', 'cardPurchase', 'splitPurchase', 'cashRefund', 'cardRefund', 'payCard', 'moveCash',
    'moveDebt', 'invest', 'revalue', 'assign', 'history', 'archive', 'delete', 'delete', 'edit', 'edit',
  ),
  day: fc.integer({ min: 1, max: DAYS }),
  amount: cents,
  part: cents,
  cash: fc.constantFrom(...CASH),
  card: fc.constantFrom(...CARDS),
  job: jobOrNone,
  other: jobOrNone,
})
type Step = typeof stepArb extends fc.Arbitrary<infer T> ? T : never

/** An earlier entry with a new amount and day. Its recorded debt part stays, as far as the amount allows. */
function edited(e: Entry, s: Step): Entry {
  const next = { ...e, amount: s.amount, day: s.day }
  if ('debt' in next) next.debt = Math.min(next.debt, s.amount)
  if ('shares' in next) next.shares = [{ job: s.job, amount: s.amount - next.debt }]
  return next
}

/** What the person does next, recorded the way the app would, using the figures it shows now. */
function apply(w: World, s: Step, seq: number): World {
  const { amount, cash, card } = s
  const l = ledgerFor(w)
  const m = new Model(w)
  const other: CardId = card === 'visa' ? 'amex' : 'visa'
  const base = { seq, day: s.day, amount }
  const add = (e: Entry): World => ({ ...w, entries: [...w.entries, e] })
  const parts = () => {
    const found = splitCardCredit(amount, 0 - accountBalance(l, card), carriedDebt(l, card))
    expect(found).toEqual(m.creditParts(card, amount))
    return found
  }

  switch (s.type) {
    case 'income':
      return add({ ...base, kind: 'income', cash })
    case 'cashPurchase':
      return add({ ...base, kind: 'purchase', from: cash, debt: 0, shares: [{ job: s.job, amount }] })
    case 'cardPurchase':
      return add({ ...base, kind: 'purchase', from: card, debt: 0, shares: [{ job: s.job, amount }] })
    case 'splitPurchase': {
      const shares = [{ job: s.job, amount }, { job: s.other, amount: s.part }]
      return add({ ...base, kind: 'purchase', from: card, debt: 0, amount: amount + s.part, shares })
    }
    case 'cashRefund':
      return add({ ...base, kind: 'refund', from: cash, debt: 0, shares: [{ job: s.job, amount }] })
    case 'cardRefund': {
      const { debtPart } = parts()
      return add({ ...base, kind: 'refund', from: card, debt: debtPart, shares: [{ job: s.job, amount: amount - debtPart }] })
    }
    case 'payCard':
      return add({ ...base, kind: 'payCard', cash, card, debt: parts().debtPart })
    case 'moveCash': {
      const next = add({ ...base, kind: 'moveCash', cash, to: cash === 'checking' ? 'savings' : 'checking' })
      expect(summary(ledgerFor(next))).toEqual(summary(l))
      return next
    }
    case 'moveDebt': {
      const moved = Math.min(amount, 0 - accountBalance(l, card))
      if (moved <= 0) return w
      const debt = balanceTransferPortion(moved, carriedDebt(l, card))
      return add({ ...base, kind: 'moveDebt', card, to: other, amount: moved, debt })
    }
    case 'invest':
      return add({ ...base, kind: 'invest', cash, job: s.job })
    case 'revalue':
      return add({ ...base, kind: 'revalue' })
    case 'history':
      return add({ ...base, kind: 'history', card, job: s.job, debt: s.part })
    case 'archive':
      return s.job ? { ...w, archived: [...w.archived, s.job] } : w
    case 'assign': {
      const move = { from: s.job, to: s.other, amount }
      const next = { ...w, moves: [...w.moves, move] }
      const after = new Model(next).free
      const allowed = move.from !== move.to && (!move.from || m.jobs[move.from] >= amount) && (after >= 0 || after >= m.free)
      expect(canAssign(l, { fromJobId: move.from, toJobId: move.to, amount })).toBe(allowed)
      return allowed ? next : w
    }
    case 'delete':
    case 'edit': {
      const target = w.entries[s.part % Math.max(1, w.entries.length)]
      if (!target) return w
      const changed = s.type === 'edit' ? [edited(target, s)] : []
      return { ...w, entries: w.entries.flatMap((e) => (e === target ? changed : [e])) }
    }
  }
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
    // A purchase on a later day always costs its full amount.
    const bought = { ...l, txns: [...l.txns, txn(card, -1234, { date: '2026-01-09' })] }
    expect(summary(bought).noJobYet).toBe(s.noJobYet - 1234)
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

const orderFor = (keys: number[]) => (t: Txn, i: number) => ({ t, key: keys[i % keys.length]! * (i + 1) % 101 })

describe('random histories, with earlier entries deleted, edited and backdated', () => {
  it('match an independent model rebuilt from what remains, in any row order', async () => {
    const keysArb = fc.array(fc.integer({ min: 1, max: 100 }), { minLength: 5, maxLength: 5 })
    await fc.assert(
      fc.property(startArb, fc.array(stepArb, { maxLength: 25 }), keysArb, (start, steps, keys) => {
        let w: World = { start, entries: [], moves: [], archived: [] }
        steps.forEach((s, i) => {
          w = apply(w, s, i)
          const l = ledgerFor(w)
          expectMatches(l, new Model(w))
          expectInvariants(l)
          const shuffled = l.txns.map(orderFor(keys)).sort((a, b) => a.key - b.key).map(({ t }) => t)
          expect(summary({ ...l, txns: shuffled })).toEqual(summary(l))
        })
      }),
      RUNS,
    )
  })
})

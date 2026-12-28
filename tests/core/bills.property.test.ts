import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import { addDays, addMonths, daysBetween } from '../../core/src/dates.js'
import { billStatus } from '../../core/src/shortfall.js'
import type { Job } from '../../core/src/types.js'
import { job, jobTxn, ledger } from './build.js'

const RUNS = { seed: 20261226, numRuns: 2000 }
const TARGET = 1000

interface Payment {
  date: string
  amount: number
}

/** The due dates around a first one, by name of repeat. Index 0 is the first; some come before it. */
const STEP = {
  weekly: (first: string, n: number) => addDays(first, 7 * n),
  biweekly: (first: string, n: number) => addDays(first, 14 * n),
  monthly: (first: string, n: number) => addMonths(first, n),
  quarterly: (first: string, n: number) => addMonths(first, 3 * n),
  yearly: (first: string, n: number) => addMonths(first, 12 * n),
}

/** Each return strikes out the latest payment of exactly that amount made by then. */
function withoutReturned(payments: Payment[], returns: Payment[]): Payment[] {
  const struck = new Set<Payment>()
  for (const r of returns.toSorted((a, b) => daysBetween(b.date, a.date))) {
    const matches = payments.filter((p) => p.amount === r.amount && p.date <= r.date && !struck.has(p))
    if (matches.length > 0) struck.add(matches.reduce((a, b) => (b.date > a.date ? b : a)))
  }
  return payments.filter((p) => !struck.has(p))
}

/** The rule as written: find the nearest due date in the whole series, then the earliest unpaid one up to it. */
function expected(first: string, repeat: keyof typeof STEP, paidThrough: string | null, payments: Payment[]) {
  const numbers = Array.from({ length: 120 }, (_, i) => i - 60)
  const dates = numbers.map((n) => ({ n, date: STEP[repeat](first, n) }))
  const received = new Map<number, number>()
  const closed = new Set<number>()
  const settled = ({ n, date }: { n: number; date: string }) =>
    (paidThrough !== null && date <= paidThrough) || closed.has(n) || (received.get(n) ?? 0) * 10 >= TARGET * 9
  const ours = dates.filter(({ n }) => n >= 0)

  for (const p of payments.toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount))) {
    const far = (d: string) => Math.abs(daysBetween(d, p.date))
    const nearest = dates.reduce((best, d) => (far(d.date) < far(best.date) ? d : best))
    for (;;) {
      const open = ours.find((d) => d.n <= nearest.n && !settled(d))
      if (!open) break
      const had = received.get(open.n) ?? 0
      const lowBill = open.n < nearest.n && had * 100 >= TARGET * 75 && p.amount * 10 > (TARGET - had) * 15
      if (!lowBill) {
        received.set(open.n, had + p.amount)
        break
      }
      closed.add(open.n)
    }
  }
  const next = ours.find((d) => !settled(d))!
  const last = ours.findLast((d) => d.n < next.n)
  return { nextDue: next.date, paidToward: received.get(next.n) ?? 0, lastSettled: last?.date ?? null }
}

it('bills follow the written rule, in whatever order payments are listed', async () => {
  const dateArb = fc.integer({ min: 0, max: 200 }).map((days) => addDays('2026-01-01', days))
  const amountArb = fc.constantFrom(200, 375, 376, 500, 749, 750, 751, 899, 900, 1000, 2500)
  const paymentsArb = fc.array(fc.record({ date: dateArb, amount: amountArb }), { maxLength: 14 })
  await fc.assert(
    fc.property(
      dateArb,
      fc.constantFrom(...(Object.keys(STEP) as (keyof typeof STEP)[])),
      fc.option(dateArb),
      fc.option(dateArb),
      fc.array(fc.record({ date: dateArb, amount: amountArb }), { maxLength: 4 }),
      paymentsArb.chain((list) => fc.tuple(fc.constant(list), fc.shuffledSubarray(list, { minLength: list.length }))),
      (dueDate, repeat, paidThrough, paymentsAfter, returns, [payments, shuffled]) => {
        const bill: Job = job('bill', { kind: 'bill', target: TARGET, dueDate, repeat, paidThrough, paymentsAfter })
        const back = returns.map((r) => jobTxn('checking', 'bill', r.amount, { date: r.date }))
        const paid = (list: Payment[]) => list.map((p) => jobTxn('checking', 'bill', -p.amount, { date: p.date }))
        const answer = billStatus(bill, ledger({ jobs: [bill], txns: [...paid(payments), ...back] }))
        expect(answer).toEqual(expected(dueDate, repeat, paidThrough, withoutReturned(payments, returns).filter((p) => p.date > (paymentsAfter ?? ''))))
        expect(billStatus(bill, ledger({ jobs: [bill], txns: [...back.toReversed(), ...paid(shuffled)] }))).toEqual(answer)
      },
    ),
    RUNS,
  )
})

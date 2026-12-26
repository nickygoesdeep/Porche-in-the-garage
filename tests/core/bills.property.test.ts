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

/** The rule as written: find the nearest due date in the whole series, then the earliest unpaid one up to it. */
function expected(first: string, repeat: keyof typeof STEP, paidThrough: string | null, payments: Payment[]) {
  const numbers = Array.from({ length: 120 }, (_, i) => i - 60)
  const dates = numbers.map((n) => ({ n, date: STEP[repeat](first, n) }))
  const received = new Map<number, number>()
  const settled = ({ n, date }: { n: number; date: string }) =>
    (paidThrough !== null && date <= paidThrough) || (received.get(n) ?? 0) * 10 >= TARGET * 9
  const ours = dates.filter(({ n }) => n >= 0)

  for (const p of payments.toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount))) {
    const far = (d: string) => Math.abs(daysBetween(d, p.date))
    const nearest = dates.reduce((best, d) => (far(d.date) < far(best.date) ? d : best))
    const open = ours.find((d) => d.n <= nearest.n && !settled(d))
    if (open) received.set(open.n, (received.get(open.n) ?? 0) + p.amount)
  }
  const next = ours.find((d) => !settled(d))!
  const last = ours.findLast((d) => d.n < next.n)
  return { nextDue: next.date, paidToward: received.get(next.n) ?? 0, lastSettled: last?.date ?? null }
}

it('bills follow the written rule, in whatever order payments are listed', async () => {
  const dateArb = fc.integer({ min: 0, max: 200 }).map((days) => addDays('2026-01-01', days))
  const amountArb = fc.constantFrom(200, 500, 899, 900, 1000, 2500)
  const paymentsArb = fc.array(fc.record({ date: dateArb, amount: amountArb }), { maxLength: 14 })
  await fc.assert(
    fc.property(
      dateArb,
      fc.constantFrom(...(Object.keys(STEP) as (keyof typeof STEP)[])),
      fc.option(dateArb),
      paymentsArb.chain((list) => fc.tuple(fc.constant(list), fc.shuffledSubarray(list, { minLength: list.length }))),
      (dueDate, repeat, paidThrough, [payments, shuffled]) => {
        const bill: Job = job('bill', { kind: 'bill', target: TARGET, dueDate, repeat, paidThrough })
        const answer = (list: Payment[]) =>
          billStatus(bill, ledger({ jobs: [bill], txns: list.map((p) => jobTxn('checking', 'bill', -p.amount, { date: p.date })) }))
        expect(answer(payments)).toEqual(expected(dueDate, repeat, paidThrough, payments))
        expect(answer(shuffled)).toEqual(answer(payments))
      },
    ),
    RUNS,
  )
})

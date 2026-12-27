import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { addDays } from '../../core/src/dates.js'
import { editBill, type BillEdit } from '../../core/src/editBill.js'
import { billStatus } from '../../core/src/shortfall.js'
import type { Job, Ledger } from '../../core/src/types.js'
import { job, jobTxn, ledger, usd } from './build.js'

const bill = (over: Partial<Job> = {}) => job('b', { kind: 'bill', target: usd(50), dueDate: '2026-01-05', repeat: 'monthly', ...over })
const pay = (date: string, dollars: number) => jobTxn('checking', 'b', usd(-dollars), { date })
const back = (date: string, dollars: number) => jobTxn('checking', 'b', usd(dollars), { date })
const having = (j: Job, ...txns: Ledger['txns']) => ledger({ jobs: [j], txns })
const status = (j: Job, ...txns: Ledger['txns']) => billStatus(j, having(j, ...txns))
/** After every date used here, unless a test says otherwise. */
const LATER = '2030-01-01'
const edited = (j: Job, edit: BillEdit, ...txns: Ledger['txns']): Job => ({ ...j, ...editBill(j, having(j, ...txns), edit, LATER) })

describe('editing when a bill is due', () => {
  it('leaves the date on screen unpaid when only the repeat changes after a late payment', () => {
    const gym = bill({ dueDate: '2025-12-22', repeat: 'biweekly' })
    const paid = pay('2025-12-26', 50)
    expect(status(gym, paid).nextDue).toBe('2026-01-05')
    const monthly = edited(gym, { repeat: 'monthly' }, paid)
    expect(monthly).toMatchObject({ dueDate: '2026-01-05', repeat: 'monthly', paymentsAfter: '2025-12-26' })
    expect(status(monthly, paid)).toMatchObject({ nextDue: '2026-01-05', paidToward: 0 })
    // And the next payment pays it.
    expect(status(monthly, paid, pay('2026-01-05', 50)).nextDue).toBe('2026-02-05')
  })

  it('does so when only the due day moves after a late payment', () => {
    const late = pay('2026-01-24', 50)
    expect(status(bill(), late).nextDue).toBe('2026-02-05')
    expect(status(edited(bill(), { dueDate: '2026-02-01' }, late), late).nextDue).toBe('2026-02-01')
  })

  it('does so when a bill was marked paid by hand and its payment then came', () => {
    const marked = bill({ paidThrough: '2026-01-05' })
    const bank = pay('2026-01-06', 50)
    const moved = edited(marked, { dueDate: '2026-01-20' }, bank)
    expect(moved.paymentsAfter).toBe('2026-01-06')
    expect(status(moved, bank).nextDue).toBe('2026-01-20')
  })

  it('does so when a payment was too early to count', () => {
    const early = pay('2025-12-01', 50)
    expect(status(bill(), early).nextDue).toBe('2026-01-05')
    expect(status(edited(bill(), { repeat: null }, early), early).nextDue).toBe('2026-01-05')
    // Nor does it take a part-payment toward that date with it.
    const rows = [early, pay('2026-01-04', 20)]
    expect(status(edited(bill(), { repeat: null }, ...rows), ...rows)).toMatchObject({ nextDue: '2026-01-05', paidToward: usd(20) })
  })

  it('keeps a part-payment toward that date, and later ones finish it', () => {
    const rows = [pay('2026-01-05', 50), pay('2026-02-03', 20)]
    const weekly = edited(bill(), { repeat: 'weekly' }, ...rows)
    expect(weekly.paymentsAfter).toBe('2026-01-05')
    expect(status(weekly, ...rows)).toMatchObject({ nextDue: '2026-02-05', paidToward: usd(20) })
    expect(status(weekly, ...rows, pay('2026-02-05', 30)).nextDue).toBe('2026-02-12')
  })

  it('counts a payment entered after the edit, if it is dated after the ones used up', () => {
    const weekly = edited(bill(), { repeat: 'weekly' }, pay('2026-01-05', 50))
    expect(status(weekly, pay('2026-01-05', 50), pay('2026-02-04', 50)).nextDue).toBe('2026-02-12')
    expect(status(weekly, pay('2026-01-05', 50), pay('2026-01-04', 50)).nextDue).toBe('2026-02-05')
  })

  it('can set the date back to one that was paid', () => {
    const paid = pay('2026-01-05', 50)
    const again = edited(bill({ paidThrough: '2026-01-05' }), { dueDate: '2026-01-05' }, paid)
    expect(again.paidThrough).toBe('2026-01-04')
    expect(status(again, paid).nextDue).toBe('2026-01-05')
  })

  it('puts right in one save a hand-marked payment that came after the edit', () => {
    const moved = edited(bill({ paidThrough: '2026-01-05' }), { dueDate: '2026-01-20' })
    const bank = pay('2026-01-19', 50)
    expect(status(moved, bank).nextDue).toBe('2026-02-20')
    const fixed = edited(moved, { dueDate: '2026-01-20' }, bank)
    expect(status(fixed, bank).nextDue).toBe('2026-01-20')
  })

  it('uses up a part-payment when the same edit cuts the amount to it', () => {
    const part = pay('2026-01-04', 20)
    expect(status(edited(bill(), { repeat: 'weekly', target: usd(20) }, part), part)).toMatchObject({ nextDue: '2026-01-05', paidToward: 0 })
  })

  it('a payment returned after it was used up changes nothing', () => {
    const paid = pay('2026-01-05', 50)
    const weekly = edited(bill(), { repeat: 'weekly' }, paid)
    expect(status(weekly, paid, back('2026-02-01', 50))).toEqual(status(weekly, paid))
    expect(status(weekly, paid, back('2026-02-01', 50))).toMatchObject({ nextDue: '2026-02-05', paidToward: 0 })
  })

  it('takes off the due date, and is unpaid again when given one', () => {
    const paid = pay('2026-01-05', 50)
    const undated = edited(bill(), { dueDate: null }, paid)
    expect(status(undated, paid).nextDue).toBeNull()
    expect(status(edited(undated, { dueDate: '2026-01-10' }, paid), paid).nextDue).toBe('2026-01-10')
  })
})

describe('editing only the amount', () => {
  it('leaves the schedule and what is settled as they are', () => {
    const rows = [pay('2026-01-24', 50), pay('2026-02-03', 20)]
    const dearer = edited(bill(), { target: usd(80) }, ...rows)
    expect(dearer).toMatchObject({ target: usd(80), dueDate: '2026-01-05', paidThrough: '2026-01-05' })
    // The late payment for January does not become February's.
    expect(status(dearer, ...rows)).toMatchObject({ nextDue: '2026-02-05', paidToward: usd(20), lastSettled: '2026-01-05' })
  })

  it('counts a part-payment that now covers it', () => {
    const part = pay('2026-01-04', 20)
    expect(status(edited(bill(), { target: usd(20) }, part), part).nextDue).toBe('2026-02-05')
  })

  it('never uses up payments past today, so one dated years ahead by mistake does not block later ones', () => {
    const [ahead, today] = [pay('2028-01-05', 50), '2026-01-10']
    for (const edit of [{ target: usd(60) }, { dueDate: '2026-01-20' }, { repeat: 'weekly' as const, target: usd(20) }]) {
      const saved = { ...bill(), ...editBill(bill(), having(bill(), ahead), edit, today) }
      expect(saved.paymentsAfter).toBe(today)
      // Once the mistake is put right, the next real payment counts.
      const due = status(saved).nextDue!
      expect(status(saved, pay(due, 60)).lastSettled).toBe(due)
    }
    expect(edited(bill(), { target: usd(60) }, pay('2026-01-05', 50)).paymentsAfter).toBe('2026-01-05')
  })

  it('writes nothing for what is already so', () => {
    expect(editBill(bill(), having(bill()), { target: usd(50), dueDate: '2026-01-05', repeat: 'monthly' }, LATER)).toEqual({})
  })
})

const TARGET = 1000
const REPEATS = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', null] as const
const dateArb = fc.integer({ min: 0, max: 200 }).map((days) => addDays('2026-01-01', days))
const amountArb = fc.constantFrom(200, 375, 376, 500, 749, 750, 751, 899, 900, 1000, 2500)
const rowsArb = fc.array(fc.record({ date: dateArb, amount: amountArb }), { maxLength: 10 })
const billArb = fc.record({ dueDate: dateArb, repeat: fc.constantFrom(...REPEATS), paidThrough: fc.option(dateArb) })
const rowsOf = (payments: { date: string; amount: number }[], sign: 1 | -1) =>
  payments.map((p) => jobTxn('checking', 'b', sign * p.amount, { date: p.date }))

// What the database lets an AI do to a repeating bill's paid dates by themselves (check_ai_job in 0011).
it('nothing looks more paid once the first due date is unpaid and more payments are used up', () => {
  const state = fc.record({
    dueDate: dateArb, repeat: fc.constantFrom(...REPEATS.filter((r) => r !== null)), target: fc.option(fc.constantFrom(200, 1000, 1600)),
    paidThrough: fc.option(dateArb), paymentsAfter: fc.option(dateArb),
  })
  let less = 0
  fc.assert(
    fc.property(state, dateArb, rowsArb, fc.array(fc.record({ date: dateArb, amount: amountArb }), { maxLength: 2 }), (stored, date, payments, returns) => {
      const txns = [...rowsOf(payments, -1), ...rowsOf(returns, 1)]
      const paymentsAfter = stored.paymentsAfter !== null && stored.paymentsAfter > date ? stored.paymentsAfter : date
      const was = status(bill(stored), ...txns)
      for (const after of [paymentsAfter, stored.paymentsAfter]) {
        const now = status(bill({ ...stored, paidThrough: addDays(stored.dueDate, -1), paymentsAfter: after }), ...txns)
        expect(now.nextDue! <= was.nextDue!).toBe(true)
        if (now.nextDue === was.nextDue) expect(now.paidToward).toBeLessThanOrEqual(was.paidToward)
        if (now.nextDue !== was.nextDue) less++
      }
    }),
    { seed: 20261227, numRuns: 20_000 },
  )
  expect(less).toBeGreaterThan(1000)
})

describe.each([1, 2, 3, 20261226])('random edits, seed %i', (seed) => {
  it('leave the next due date just as it was on screen', async () => {
    // Null leaves that field alone.
    const editArb = fc.record({
      due: fc.option(dateArb),
      repeat: fc.option(fc.constantFrom(...REPEATS.map((r) => ({ r })))),
      target: fc.option(fc.constantFrom(200, 400, 1000, 1600)),
      later: rowsArb,
    })
    await fc.assert(
      fc.property(billArb, rowsArb, fc.array(fc.record({ date: dateArb, amount: amountArb }), { maxLength: 2 }), fc.array(editArb, { minLength: 1, maxLength: 4 }), (first, payments, returns, edits) => {
        let now = bill({ target: TARGET, ...first })
        let txns = [...rowsOf(payments, -1), ...rowsOf(returns, 1)]
        for (const { due, repeat, target, later } of edits) {
          const screen = status(now, ...txns).nextDue ?? now.dueDate!
          const changes = (due !== null && due !== screen) || (repeat !== null && repeat.r !== now.repeat)
          const usedBefore = now.paymentsAfter
          now = edited(now, { ...(due !== null && { dueDate: due }), ...(repeat && { repeat: repeat.r }), ...(target !== null && { target }) }, ...txns)
          if (changes) expect(status(now, ...txns).nextDue).toBe(due ?? screen)
          expect((now.paymentsAfter ?? '') >= (usedBefore ?? '')).toBe(true)
          txns = [...txns, ...rowsOf(later, -1)]
        }
      }),
      { seed, numRuns: 1500 },
    )
  })

  it('of the amount alone never undo what is paid, and a higher one pays nothing more', async () => {
    await fc.assert(
      fc.property(billArb, rowsArb, fc.constantFrom(200, 400, 1001, 1600), (first, payments, target) => {
        const before = bill({ target: TARGET, ...first })
        const txns = rowsOf(payments, -1)
        const [was, now] = [status(before, ...txns), status(edited(before, { target }, ...txns), ...txns)]
        if (target > TARGET || was.nextDue === null) expect(now.nextDue).toBe(was.nextDue)
        else if (now.nextDue !== null) expect(now.nextDue >= was.nextDue).toBe(true)
      }),
      { seed, numRuns: 1500 },
    )
  })
})

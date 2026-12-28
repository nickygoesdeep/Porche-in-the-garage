import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { canAssign, jobAvailable, ledgersByJob, overspentJobs, summary } from '../../core/src/ledger.js'
import { nextDue, nextMonthShortfall, shortfall } from '../../core/src/shortfall.js'
import { suggest } from '../../core/src/suggest.js'
import type { Ledger } from '../../core/src/types.js'
import { account, assign, job, jobTxn, ledger, withAssignments } from './build.js'

/** Before and inside the 14 days that lead up to April. */
const todayArb = fc.constantFrom('2026-03-15', '2026-03-20')
const RUNS = { seed: 20261226, numRuns: 3000 }

const dateArb = fc
  .tuple(fc.integer({ min: 1, max: 9 }), fc.integer({ min: 1, max: 28 }))
  .map(([month, day]) => `2026-0${month}-${String(day).padStart(2, '0')}`)
/** Half of what happened was this month, where most of the rules look. */
const pastArb = fc.oneof(
  dateArb.filter((date) => date <= '2026-03-15'),
  fc.integer({ min: 1, max: 15 }).map((day) => `2026-03-${String(day).padStart(2, '0')}`),
)
const cents = fc.integer({ min: 1, max: 90_000 })
const IDS = ['j0', 'j1', 'j2', 'j3', 'j4', 'j5'] as const
const idArb = fc.constantFrom(...IDS)
const debtArb = fc.integer({ min: 0, max: 80_000 })
const aprArb = fc.option(fc.constantFrom(9.5, 24.99))

const ledgerArb: fc.Arbitrary<Ledger> = fc
  .record({
    cash: fc.integer({ min: -20_000, max: 900_000 }),
    fresh: fc.integer({ min: 0, max: 40_000 }),
    carried: debtArb,
    loan: debtArb,
    aprs: fc.tuple(aprArb, aprArb),
    jobs: fc.tuple(
      ...IDS.map((id) =>
        fc
          .record({
            name: fc.constantFrom('Same', 'Other'),
            kind: fc.constantFrom('bill', 'spending', 'spending', 'goal', 'debt'),
            target: fc.option(cents, { freq: 8 }),
            dueDate: fc.option(dateArb, { freq: 3 }),
            repeat: fc.constantFrom('weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', null),
            accountId: fc.constantFrom('visa', 'loan', null),
            paidThrough: fc.option(dateArb, { freq: 1 }),
            paymentsAfter: fc.option(dateArb, { freq: 1 }),
            archived: fc.integer({ min: 0, max: 5 }).map((n) => n === 0),
          })
          .map((over) => job(id, over)),
      ),
    ),
    moves: fc.array(fc.record({ from: fc.option(idArb, { freq: 1 }), to: fc.option(idArb), amount: cents, date: pastArb }), { maxLength: 12 }),
    spends: fc.array(
      fc.record({ from: fc.constantFrom('checking', 'visa'), job: idArb, amount: fc.integer({ min: -90_000, max: 20_000 }), date: pastArb }),
      { maxLength: 10 },
    ),
  })
  .map((w) =>
    ledger({
      accounts: [
        account('checking', 'checking', w.cash),
        { ...account('visa', 'card', -(w.fresh + w.carried), w.carried), apr: w.aprs[0] },
        { ...account('loan', 'loan', -w.loan), apr: w.aprs[1] },
      ],
      jobs: w.jobs,
      assignments: w.moves.filter((m) => m.from !== m.to).map((m) => ({ ...assign(m.from, m.to, m.amount), date: m.date })),
      txns: w.spends.map((s) => jobTxn(s.from, s.job, s.amount, { date: s.date })),
    }),
  )

describe('suggestions over random ledgers', () => {
  it('can all be accepted in turn, use no more than is free, and finish the work', async () => {
    const seen = { giving: 0, partial: 0, leftover: 0, covering: 0, takingBack: 0, nextMonth: 0, bothMonths: 0 }
    await fc.assert(
      fc.property(ledgerArb, todayArb, (l, TODAY) => {
        const before = summary(l).noJobYet
        const held = l.jobs.reduce((sum, j) => sum + Math.max(0, jobAvailable(l, j.id)), 0)
        const suggestions = suggest(l, TODAY)

        let after = l
        for (const s of suggestions) {
          expect(canAssign(after, s)).toBe(true)
          const free = summary(after).noJobYet
          after = withAssignments(after, { ...assign(s.fromJobId, s.toJobId, s.amount), date: TODAY })
          if (before >= 0) expect(free - summary(after).noJobYet).toBe(s.freeUsed)
        }
        const left = summary(after).noJobYet
        const used = suggestions.reduce((sum, s) => sum + s.freeUsed, 0)
        for (const j of l.jobs) expect(shortfall(j, l, TODAY)).toBeGreaterThanOrEqual(0)

        if (before < 0) {
          seen.takingBack++
          expect(suggestions.every((s) => s.fromJobId !== null && s.toJobId === null && s.freeUsed === 0)).toBe(true)
          expect(left).toBe(Math.min(0, before + held))
          return
        }
        expect(suggestions.every((s) => s.fromJobId === null && s.toJobId !== null)).toBe(true)
        expect(used).toBeLessThanOrEqual(before)
        expect(left).toBe(before - used)
        for (const j of l.jobs) expect(jobAvailable(after, j.id)).toBeGreaterThanOrEqual(0)
        // Money is only left over once nothing is short.
        if (left > 0) {
          for (const j of l.jobs) expect([shortfall(j, after, TODAY), nextMonthShortfall(j, after, TODAY)]).toEqual([0, 0])
        }

        const paid = suggestions.filter((s) => s.freeUsed > 0)
        const forNextMonth = paid.filter((s) => s.reason.endsWith(' for April')).map((s) => s.toJobId)
        const forNow = paid.filter((s) => !s.reason.endsWith(' for April')).map((s) => s.toJobId)
        expect(new Set(forNow).size).toBe(forNow.length)
        expect(new Set(forNextMonth).size).toBe(forNextMonth.length)
        if (TODAY === '2026-03-15') expect(forNextMonth).toEqual([])
        if (forNextMonth.length > 0) seen.nextMonth++
        if (forNextMonth.some((id) => forNow.includes(id))) seen.bothMonths++
        if (paid.length > 0) seen.giving++
        if (left > 0) seen.leftover++
        if (left === 0 && l.jobs.some((j) => shortfall(j, after, TODAY) > 0)) seen.partial++
        if (suggestions.some((s) => s.freeUsed === 0)) seen.covering++
      }),
      RUNS,
    )
    // The random ledgers must actually reach every case.
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(50)
  })

  it('ask the same of a job in the ledger with only its own rows', () => {
    fc.assert(
      fc.property(ledgerArb, todayArb, (l, TODAY) => {
        const own = ledgersByJob(l)
        const asked = (j: Ledger['jobs'][number], from: Ledger) => [jobAvailable(from, j.id), nextDue(j, from, TODAY), shortfall(j, from, TODAY), nextMonthShortfall(j, from, TODAY)]
        for (const j of l.jobs) expect(asked(j, own.get(j.id)!)).toEqual(asked(j, l))
        expect(overspentJobs(l)).toEqual(l.jobs.flatMap((j) => (jobAvailable(l, j.id) < 0 ? [{ job: j, by: -jobAvailable(l, j.id) }] : [])))
      }),
      RUNS,
    )
  })

  it('do not depend on the order anything is listed in', async () => {
    await fc.assert(
      fc.property(ledgerArb, todayArb, (l, TODAY) => {
        const reversed: Ledger = {
          ...l,
          jobs: l.jobs.toReversed(),
          txns: l.txns.toReversed(),
          assignments: l.assignments.toReversed(),
        }
        expect(suggest(reversed, TODAY)).toEqual(suggest(l, TODAY))
      }),
      RUNS,
    )
  })
})

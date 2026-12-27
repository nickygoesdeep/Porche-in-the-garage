import { describe, expect, it } from 'vitest'
import { parseCsv, type CsvMap } from '../../core/src/csv.js'
import { giveJob, withJobs } from '../../web/src/lib/giveJob.js'
import { planImport } from '../../web/src/lib/importPlan.js'
import { account, job, ledger, txn, usd, withTxns } from '../core/build.js'

const TODAY = '2026-01-20'
const MAP: CsvMap = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'YMD', flipSign: false }
const read = (...lines: string[]) => parseCsv(['Date,Description,Amount', ...lines].join('\n'), MAP, 'checking').rows
const checking = account('checking', 'checking', usd(100))
const l = ledger({ accounts: [checking] })

describe('planImport', () => {
  const rows = read('2025-12-30,Old,-1', '2026-01-01,First day,-2', '2026-01-05,Cafe,-4', '2026-01-25,Soon,-8')
  const names = rows.map((r) => r.fingerprint)

  it('says what will be added, and what it does to the balance', () => {
    const plan = planImport(l, checking, rows, new Set(), new Set(), TODAY)
    expect(plan).toMatchObject({ history: 2, future: 1, before: usd(100), after: usd(88) })
    expect(plan.rows).toEqual(rows)
  })

  it('adds nothing twice unless a row is ticked, and then under a name of its own', () => {
    expect(planImport(l, checking, rows, new Set(names), new Set(), TODAY).rows).toEqual([])
    const again = planImport(l, checking, rows, new Set(names), new Set([names[2]!]), TODAY)
    expect(again.rows).toMatchObject([{ date: '2026-01-05', amount: usd(-4) }])
    expect(names).not.toContain(again.rows[0]!.fingerprint)
  })

  it('leaves out what was typed by hand, unless it is ticked', () => {
    const typed = withTxns(l, txn('checking', usd(-4), { date: '2026-01-04' }))
    expect(planImport(typed, checking, rows, new Set(), new Set(), TODAY).rows).toHaveLength(3)
    expect(planImport(typed, checking, rows, new Set(), new Set([names[2]!]), TODAY).rows).toHaveLength(4)
  })

  it('never gives two ticked rows, or a new one, the same name', () => {
    const three = read('2026-01-05,Cafe,-4', '2026-01-05,Cafe,-4', '2026-01-05,Cafe,-4')
    const [a, b] = three.map((r) => r.fingerprint)
    const plan = planImport(l, checking, three, new Set([a!, b!]), new Set([a!, b!]), TODAY)
    expect(new Set([a, b, ...plan.rows.map((r) => r.fingerprint)]).size).toBe(5)
  })
})

it('giveJob takes money back on a card off its new charges first, in order', () => {
  const card = ledger({ accounts: [account('visa', 'card', usd(-100), usd(80))], jobs: [job('dining')] })
  const all = withTxns(card, txn('visa', usd(15), { id: 'b', date: '2026-01-09' }), txn('visa', usd(15), { id: 'a', date: '2026-01-05' }))
  const given = giveJob(all, all.txns, 'dining')
  expect(given.map((g) => [g.txn.id, g.debtPortion, g.splits])).toEqual([
    ['a', 0, [{ jobId: 'dining', amount: usd(15) }]],
    ['b', usd(10), [{ jobId: 'dining', amount: usd(5) }, { jobId: null, amount: usd(10) }]],
  ])
  expect(withJobs(all, given).txns.map((t) => t.debtPortion)).toEqual([usd(10), 0])
})

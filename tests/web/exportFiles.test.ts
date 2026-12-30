import { describe, expect, it } from 'vitest'
import { EXPORTED, type ExportedTable } from '../../data/exportRows.js'
import type { Row } from '../../data/loadLedger.js'
import { exportJson, transactionsCsv } from '../../web/src/lib/exportFiles.js'

const none = Object.fromEntries(Object.keys(EXPORTED).map((t) => [t, []])) as unknown as Record<ExportedTable, Row[]>
const rows = {
  ...none,
  accounts: [{ id: 'a', name: 'Everyday' }],
  jobs: [{ id: 'j', name: 'Dining' }, { id: 'k', name: '=cmd|calc' }],
  transactions: [
    { id: 't1', account_id: 'a', date: '2026-12-20', amount: -4_205, merchant: 'Cafe, "Corner"', description: 'line\none', confirmed: true, counted: true, transfer_id: null },
    { id: 't2', account_id: 'a', date: '2026-12-19', amount: 100_000_000_000, merchant: '+1 555', description: '@home', confirmed: false, counted: true, transfer_id: 'x' },
  ],
  transaction_splits: [
    { id: 's1', transaction_id: 't1', job_id: 'j', amount: -4_200 },
    { id: 's2', transaction_id: 't1', job_id: 'k', amount: -5 },
  ],
}

describe('the transactions file', () => {
  const text = transactionsCsv(rows)
  const lines = text.slice(1).split('\r\n')

  it('has a line for each part of each transaction, in order of date', () => {
    expect(text.startsWith('\uFEFF')).toBe(true)
    expect(lines).toEqual([
      'Date,Account,Shop or person,Bank wording,Job,Amount,Transaction total,Transfer,Checked,In your money,Transaction id',
      "2026-12-19,Everyday,'+1 555,'@home,,1000000000.00,1000000000.00,Yes,No,Yes,t2",
      '2026-12-20,Everyday,"Cafe, ""Corner""","line\none",Dining,-42.00,-42.05,No,Yes,Yes,t1',
      '2026-12-20,Everyday,"Cafe, ""Corner""","line\none",\'=cmd|calc,-0.05,-42.05,No,Yes,Yes,t1',
      '',
    ])
  })

  it.each(['=1+1', '+1', '-1', '@x', '\tx', '\rx', '\nx', ' =1', '\uFF1D1'])('never lets %j start a formula', (merchant) => {
    const line = transactionsCsv({ ...rows, transactions: [{ ...rows.transactions[1]!, merchant }] })
    expect(line).toContain(`'${merchant}`)
  })

  it('leaves the minus of an amount alone, so that it still adds up', () => {
    const cents = lines.slice(1, -1).map((line) => Math.round(Number(/,(-?\d+\.\d\d),-?\d+\.\d\d,/.exec(line)![1]) * 100))
    expect(cents.reduce((a, b) => a + b)).toBe(100_000_000_000 - 4_205)
  })
})

describe('the whole file', () => {
  it('says what is in it, and holds every row just as stored', () => {
    const file = JSON.parse(exportJson(rows, new Date('2026-12-26T12:00:00Z')))
    expect(file.data).toEqual(rows)
    expect(file.about.made).toBe('2026-12-26T12:00:00.000Z')
    expect(Object.keys(file.about.contents)).toEqual(Object.keys(EXPORTED))
    expect(file.about.contents.transactions).toMatchObject({ rows: 2, what: expect.any(String) })
    expect(file.about.contents.ai_suggestions.what).toContain('without its changes if it was declined or taken back')
    expect(file.about.contents.agent_actions.what).toContain('Changes that came from connected AIs')
    expect(file.about.notes.join(' ')).toMatch(/cents/)
  })
})

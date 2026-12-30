import { describe, expect, it } from 'vitest'
import type { AgentCall, AgentChange } from '../../data/agentLog.js'
import type { Ledger } from '../../core/src/types.js'
import { changeWords } from '../../web/src/lib/agentWords.js'
import { agentName, plainText } from '../../web/src/lib/plainText.js'
import { account, job, usd } from '../core/build.js'

const l: Ledger = {
  accounts: [account('checking', 'checking', usd(1000))], snapshots: [], txns: [], assignments: [],
  jobs: [job('rent', { name: 'Rent' }), job('dining', { name: 'Dining' })],
}
const TODAY = '2026-12-26'
const call = (...changes: AgentChange[]): AgentCall => ({ id: 'c', agent: 'Helper', at: '2026-12-26T12:00:00Z', undoneAt: null, kept: 'none', group: null, changes })
const say = (...changes: AgentChange[]) => changeWords(call(...changes), l, TODAY)
const JOB = { id: 'j1', name: 'Rent', kind: 'bill', target: 140_000, due_date: '2027-01-01', repeat: 'monthly', archived: false, paid_through: null, payments_after: null, account_id: null }
const TXN = { id: 't1', account_id: 'checking', date: '2026-12-20', amount: -4_250, description: 'POS 123', merchant: 'Corner Cafe', confirmed: false, transfer_id: null }

describe('what an AI changed', () => {
  it('says what a job was and is, and nothing that stayed the same', () => {
    expect(say({ table: 'jobs', before: JOB, after: { ...JOB, name: 'Rent and water', target: null, archived: true } })).toEqual([
      {
        title: 'Changed the job "Rent"',
        facts: [
          { label: 'Name', before: 'Rent', after: 'Rent and water' },
          { label: 'Amount', before: '$1,400', after: 'None' },
          { label: 'Archived', before: 'No', after: 'Yes' },
        ],
      },
    ])
  })

  it('lists what a new job was given', () => {
    expect(say({ table: 'jobs', before: null, after: JOB })).toEqual([
      {
        title: 'Added the job "Rent"',
        facts: [
          { label: 'Kind', before: null, after: 'Bill' },
          { label: 'Amount', before: null, after: '$1,400' },
          { label: 'Due', before: null, after: 'Jan 1, 2027' },
          { label: 'Repeats', before: null, after: 'Every month' },
        ],
      },
    ])
  })

  it('says which card or loan a debt job is for', () => {
    const owed = { ...l, accounts: [account('visa', 'card', -usd(500), usd(500))] }
    const debt = { ...JOB, name: 'Pay off', kind: 'debt', target: null, due_date: null, repeat: null, account_id: 'visa' }
    const facts = (book: Ledger, row: typeof debt) => changeWords(call({ table: 'jobs', before: null, after: row }), book, TODAY)[0]!.facts
    expect(facts(owed, debt)).toEqual([{ label: 'Kind', before: null, after: 'Debt' }, { label: 'Pays off', before: null, after: 'visa' }])
    expect(facts(l, debt).at(-1)).toEqual({ label: 'Pays off', before: null, after: 'A removed account' })
  })

  it('says nothing of a job that a purchase had already', () => {
    const part = (id: string, job_id: string) => ({ id, transaction_id: 't1', job_id, amount: -4_250 })
    const give = (job_id: string) => say(
      { table: 'transaction_splits', before: part('s1', 'dining'), after: null },
      { table: 'transactions', before: TXN, after: { ...TXN, confirmed: true } },
      { table: 'transaction_splits', before: null, after: part('s2', job_id) },
    )[0]!.facts
    const checked = { label: 'Checked', before: 'No', after: 'Yes' }
    expect(give('dining')).toEqual([checked])
    expect(give('rent')).toEqual([checked, { label: 'Job', before: 'Dining', after: 'Rent' }])
    // Two parts, written again the other way round.
    const [a, b] = [part('s1', 'dining'), { ...part('s2', 'rent'), amount: -1 }]
    expect(say(
      { table: 'transaction_splits', before: a, after: null }, { table: 'transaction_splits', before: b, after: null },
      { table: 'transaction_splits', before: null, after: { ...b, id: 's3' } }, { table: 'transaction_splits', before: null, after: { ...a, id: 's4' } },
    )[0]!.facts).toEqual([])
  })

  it('names both ends of moved money', () => {
    const after = { id: 'a', from_job_id: null, to_job_id: 'rent', amount: 5_000, date: '2026-12-24' }
    expect(say({ table: 'assignments', before: null, after })).toEqual([
      { title: 'Moved $50 from no job yet to Rent', facts: [{ label: 'Date', before: null, after: 'Dec 24' }] },
    ])
    expect(say({ table: 'assignments', before: null, after: { ...after, from_job_id: 'gone' } })[0]!.title).toBe('Moved $50 from a removed job to Rent')
  })

  it('tells a transaction and its jobs as one thing', () => {
    const split = (id: string, job_id: string | null, amount: number) => ({ id, transaction_id: 't1', job_id, amount })
    const added = [{ table: 'transactions', before: null, after: TXN }, { table: 'transaction_splits', before: null, after: split('s1', 'dining', -4_250) }]
    expect(say(...added)).toEqual([
      {
        title: 'Added -$42.50 at Corner Cafe',
        facts: [
          { label: 'Date', before: null, after: 'Dec 20' },
          { label: 'Account', before: null, after: 'checking' },
          { label: 'Bank wording', before: null, after: 'POS 123' },
          { label: 'Job', before: null, after: 'Dining' },
        ],
      },
    ])
    const withRow = { ...l, txns: [{ id: 't1', merchant: 'Corner Cafe', description: '', amount: -4_250 }] } as unknown as Ledger
    const moved = [
      { table: 'transaction_splits', before: split('s1', null, -4_250), after: null },
      { table: 'transaction_splits', before: null, after: split('s2', 'dining', -4_000) },
      { table: 'transaction_splits', before: null, after: split('s3', 'rent', -250) },
    ]
    expect(changeWords(call(...moved), withRow, TODAY)).toEqual([
      { title: 'Changed the job of Corner Cafe, -$42.50', facts: [{ label: 'Job', before: 'No job yet', after: 'Dining -$40, Rent -$2.50' }] },
    ])
    expect(say(...moved)[0]!.title).toBe('Changed the job of a transaction')
  })

  it('says what else about a new transaction changes the figures', () => {
    const facts = (over: object) => say({ table: 'transactions', before: null, after: { ...TXN, counted: true, debt_portion: 0, ...over } })[0]!.facts.slice(3)
    expect(facts({})).toEqual([])
    // Money onto a card, some of it for what was owed before.
    expect(facts({ amount: 10_000, debt_portion: 6_000 })).toEqual([{ label: 'Off the old balance', before: null, after: '$60' }])
    expect(facts({ debt_portion: -4_250 })).toEqual([{ label: 'Added to the old balance', before: null, after: '$42.50' }])
    const NOT_COUNTED = { label: 'Counted', before: null, after: 'No, the starting balance already includes it' }
    expect(facts({ date: '2026-01-01', counted: false })).toEqual([NOT_COUNTED])
    expect(facts({ date: '2025-12-30', counted: false })).toEqual([NOT_COUNTED])
    expect(facts({ date: '2026-01-01' })).toEqual([{ label: 'Counted', before: null, after: "Yes, the starting balance doesn't include it" }])
  })

  it('takes several changes to one row as one, from the first to the last', () => {
    const middle = { ...TXN, merchant: 'Cafe' }
    expect(
      say({ table: 'transactions', before: TXN, after: middle }, { table: 'transactions', before: middle, after: { ...middle, confirmed: true } }),
    ).toEqual([
      { title: 'Changed Corner Cafe, -$42.50', facts: [{ label: 'Shop or person', before: 'Corner Cafe', after: 'Cafe' }, { label: 'Checked', before: 'No', after: 'Yes' }] },
    ])
  })

  it('has words for a promise, and for something it does not know', () => {
    expect(say({ table: 'promises', before: null, after: { id: 'p', text: 'Dining under $80' } })).toEqual([{ title: 'Made the promise "Dining under $80"', facts: [] }])
    expect(say({ table: 'something_new', before: null, after: { id: 'x' } })).toEqual([{ title: 'Changed something this version of the app has no words for', facts: [] }])
  })
})

describe('text an app chose', () => {
  it('loses what could disguise it, and its length', () => {
    expect(plainText('Claude\u202Etxt.exe\u0000\n\n  now\u200B', 60)).toBe('Claude txt.exe now')
    expect(plainText('a'.repeat(500), 60)).toHaveLength(60)
    expect(plainText('a'.repeat(500), 60)).toMatch(/…$/)
    expect(plainText(`Z${'\u0301'.repeat(80)}algo`, 60)).toBe('Z\u0301\u0301algo'.normalize('NFC'))
    expect(agentName('<b>Bank</b> & co')).toBe('<b>Bank</b> & co')
  })

  it('is never blank', () => {
    for (const name of ['', '  ', '\u200B\u202E', undefined, null]) expect(agentName(name)).toBe('An app with no name')
  })
})

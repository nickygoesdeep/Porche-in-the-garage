import { describe, expect, it } from 'vitest'
import type { Change } from '../../core/src/aiSuggestions.js'
import { fieldsFor, readFields, type PartFields } from '../../web/src/lib/suggestionFields.js'
import { account, job, jobTxn, ledger, usd } from '../core/build.js'

const TODAY = '2026-03-10'
const l = ledger({
  accounts: [account('Everyday', 'checking', usd(1000)), account('Savings', 'savings', 0)],
  jobs: [job('Rent', { kind: 'bill', target: usd(1000), dueDate: '2026-04-01', repeat: 'monthly' }), job('Dining'), job('Visa debt', { kind: 'debt', accountId: 'Visa' })],
  txns: [jobTxn('Everyday', 'Rent', -4_250, { id: 't1', merchant: '' })],
})
type Now<K extends PartFields['kind']> = Partial<Extract<PartFields, { kind: K }>['now']>
/** Opens the form on a change, types these over it, and reads it back. */
const typed = <K extends PartFields['kind']>(change: Change, over: Now<K>) => {
  const fields = fieldsFor(change, l, TODAY)!
  return readFields(change, { ...fields, now: { ...fields.now, ...over } } as PartFields, l, TODAY, new Map([['waiting', 'Tires']]))
}

const buy: Change = { type: 'add_transaction', accountId: 'Everyday', date: '2026-03-01', amount: -1_250, description: 'CORNER CAFE', jobId: 'Dining', inStart: false }
const tires: Change = { type: 'add_job', name: 'Tires', kind: 'goal', target: usd(600), dueDate: '2027-06-01', repeat: null, accountId: null }
const rent: Change = { type: 'change_job', jobId: 'Rent', patch: { target: usd(1200) } }
const move: Change = { type: 'move', fromJobId: null, toJobId: 'waiting', amount: 100 }
const give: Change = { type: 'give_jobs', txnId: 't1', splits: [{ jobId: 'Dining', amount: -4_000 }, { jobId: null, amount: -250 }] }
const pay: Change = { type: 'promise', kind: 'limit', targetId: 'Dining', amount: usd(40), text: null }
const own: Change = { type: 'promise', kind: 'own_words', targetId: null, amount: null, text: 'Call' }

describe('changing a part of a suggestion', () => {
  it('gives back the very same change when nothing was typed', () => {
    const debt: Change = { ...tires, name: 'Visa debt', kind: 'debt', target: null, dueDate: null, accountId: 'Visa' }
    for (const change of [buy, tires, debt, rent, move, give, pay, own]) expect(typed(change, {})).toEqual({ change })
  })

  it('takes what was typed, and keeps what cannot be typed', () => {
    expect(typed<'txn'>(buy, { amount: '20', parts: [{ choice: 'Rent', amount: '' }] })).toEqual({ change: { ...buy, amount: -2_000, jobId: 'Rent' } })
    expect(typed<'txn'>(buy, { direction: 'in' })).toEqual({ change: { ...buy, amount: 1_250, jobId: null } })
    expect(typed<'job'>(tires, { amount: '', name: ' Winter tires ' })).toEqual({ change: { ...tires, target: null, name: 'Winter tires' } })
    expect(typed<'move'>(move, { from: 'Rent', to: 'none', amount: '3' })).toEqual({ change: { ...move, fromJobId: 'Rent', toJobId: null, amount: 300 } })
    expect(typed<'txn'>(give, { parts: [{ choice: 'Rent', amount: '' }] })).toEqual({ change: { ...give, splits: [{ jobId: 'Rent', amount: -4_250 }] } })
    expect(typed<'promise'>(pay, { amount: '25' })).toEqual({ change: { ...pay, amount: usd(25) } })
    expect(typed<'promise'>(own, { text: 'Write' })).toEqual({ change: { ...own, text: 'Write' } })
  })

  it('asks again about the starting balance once a purchase is on another day or account', () => {
    expect(typed<'txn'>(buy, { date: '2026-01-01' })).toEqual({ change: { ...buy, date: '2026-01-01', inStart: null } })
    expect(typed<'txn'>(buy, { accountId: 'Savings' })).toEqual({ change: { ...buy, accountId: 'Savings', inStart: null } })
  })

  it('changes a job from what it is now', () => {
    expect(fieldsFor(rent, l, TODAY)).toMatchObject({ now: { name: 'Rent', amount: '1,200', due: '2026-04-01', repeat: 'monthly' } })
    expect(typed<'job'>(rent, { amount: '1100' })).toEqual({ change: { ...rent, patch: { target: usd(1100) } } })
    expect(typed<'job'>(rent, { name: 'Home' })).toEqual({ change: { ...rent, patch: { name: 'Home', target: usd(1200) } } })
    expect(typed<'job'>(rent, { amount: '1,000' })).toHaveProperty('errors.name')
  })

  it('says what needs correcting', () => {
    expect(typed<'txn'>(buy, { amount: 'x', date: '2026-03-11' })).toHaveProperty('errors.date')
    expect(typed<'move'>(move, { amount: '0' })).toHaveProperty('errors.amount')
    expect(typed<'move'>(move, { from: 'Rent', to: 'Rent' })).toHaveProperty('errors.to')
    expect(typed<'txn'>(give, { parts: [{ choice: 'Rent', amount: '1' }, { choice: 'Dining', amount: '1' }] })).toHaveProperty('errors.total')
    expect(typed<'promise'>(pay, { amount: '' })).toHaveProperty('errors.amount')
    expect(typed<'promise'>(own, { text: ' ' })).toHaveProperty('errors.text')
  })

  it('needs another job chosen when the one it was for has gone', () => {
    expect(typed<'txn'>({ ...buy, jobId: 'gone' }, {})).toHaveProperty('errors.parts')
    expect(typed<'txn'>({ ...give, splits: [{ jobId: 'gone', amount: -4_250 }] }, {})).toHaveProperty('errors.parts')
    expect(typed<'move'>({ ...move, fromJobId: 'gone' }, {})).toHaveProperty('errors.from')
    expect(typed<'move'>({ ...move, toJobId: 'gone' }, {})).toHaveProperty('errors.to')
    expect(typed<'move'>({ ...move, toJobId: 'gone' }, { to: 'Rent' })).toEqual({ change: { ...move, toJobId: 'Rent' } })
  })

  it('says so when what it is about went while it was typed in', () => {
    const without = { ...l, jobs: l.jobs.filter((j) => j.id !== 'Rent'), txns: [] }
    for (const change of [rent, give]) expect(readFields(change, fieldsFor(change, l, TODAY)!, without, TODAY, new Map())).toHaveProperty('errors.gone')
  })

  it('has nothing to fill in for something that is gone', () => {
    expect(fieldsFor({ ...rent, jobId: 'gone' }, l, TODAY)).toBeNull()
    expect(fieldsFor({ ...give, txnId: 'gone' }, l, TODAY)).toBeNull()
  })
})

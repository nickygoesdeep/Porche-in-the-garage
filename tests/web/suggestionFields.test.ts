import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { workOut, type Change } from '../../core/src/aiSuggestions.js'
import { fieldsFor, readAll, readFields, typedOver, type Draft, type PartFields, type Typed } from '../../web/src/lib/suggestionFields.js'
import { moneyText } from '../../web/src/lib/typedMoney.js'
import { account, job, jobTxn, ledger, usd } from '../core/build.js'

const TODAY = '2026-03-10'
const l = ledger({
  accounts: [account('Everyday', 'checking', usd(1000)), account('Savings', 'savings', 0)],
  jobs: [job('Rent', { kind: 'bill', target: usd(1000), dueDate: '2026-04-01', repeat: 'monthly' }), job('Dining'), job('Visa debt', { kind: 'debt', accountId: 'Visa' })],
  txns: [jobTxn('Everyday', 'Rent', -4_250, { id: 't1', merchant: '' })],
})
type Now<K extends PartFields['kind']> = Partial<Extract<PartFields, { kind: K }>['now']>
/** Opens the form on a change, types these over it, and reads it back. */
const typed = <K extends PartFields['kind']>(change: Change, over: Now<K>) => readFields(change, over, l, TODAY, new Map([['waiting', 'Tires']]))
const context = { today: TODAY, suggestionId: 's', hasOpenPromise: false, waitingJobs: new Map() }
const edit = (patch: object): Change => ({ type: 'change_job', jobId: 'Rent', patch })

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
    for (const change of [rent, give]) expect(readFields(change, {}, without, TODAY, new Map())).toHaveProperty('errors.gone')
  })

  it('goes by what the changes before it leave, so a second one can change the job back', () => {
    const drafts = (typed: Typed) => [{ change: edit({ name: 'Home', target: 1 }), out: false, typed: {} }, { change: edit({ target: usd(9000) }), out: false, typed }]
    const second = (typed: Typed) => readAll(drafts(typed), 1, l, context)[1]!
    expect(second({}).fields).toMatchObject({ now: { name: 'Home', amount: moneyText(usd(9000)) } })
    expect(second({ amount: '1000' }).read).toEqual({ change: edit({ target: usd(1000) }) })
    expect(second({ name: 'Rent' }).read).toEqual({ change: edit({ name: 'Rent', target: usd(9000) }) })
    expect(second({ amount: '0.01' }).read).toHaveProperty('errors.name')
  })

  it("is made on the suggestion's own new job as that now stands, wherever it is in the list", () => {
    const its: Change = { type: 'change_job', jobId: 's', patch: { target: usd(700) } }
    const second = (add: Partial<Draft>, typed: Typed = {}, change: Change = tires) =>
      readAll([{ change: its, out: false, typed }, { change, out: false, typed: {}, ...add }], 0, l, context)[0]!
    expect(second({}).fields).toMatchObject({ now: { name: 'Tires', amount: moneyText(usd(700)), due: '2027-06-01' } })
    expect(second({ typed: { name: 'Wheels', due: '' } }).fields).toMatchObject({ now: { name: 'Wheels', due: '' } })
    expect(second({ typed: { amount: '650' } }, { amount: '600' }).read).toEqual({ change: { ...its, patch: { target: usd(600) } } })
    expect(second({ out: true })).toMatchObject({ fields: null, missing: expect.stringContaining('"Tires" is left out'), read: { change: its } })
    // What was typed isn't dropped without a word.
    expect(second({ out: true }, { amount: '600' }).read).toHaveProperty('errors.gone')
    expect(second({}, {}, { ...tires, kind: 'debt', target: null, dueDate: null, accountId: 'gone' } as Change).missing).toBe('The new job "Tires" can\'t be added, so this can\'t be changed. That account is gone.')
  })

  it('saves for each field what was typed last, whatever was typed, left out or put back in between', () => {
    const NAMES = ['Rent', 'Home', 'Den']
    const AMOUNTS = ['', '1000', '500', '400.50']
    const DUES = ['', '2026-04-01', '2026-05-01', '2027-04-01']
    const REPEATS = ['monthly', 'weekly', 'once']
    const read = { name: (v: string) => v, amount: (v: string) => (v === '' ? null : usd(Number(v))), due: (v: string) => v || null, repeat: (v: string) => (v === 'once' ? null : v) }
    const KEYS = { name: 'name', amount: 'target', due: 'dueDate', repeat: 'repeat' } as const
    type Field = keyof typeof KEYS
    const value: fc.Arbitrary<[Field, string]> = fc.oneof(
      fc.tuple(fc.constant('name' as const), fc.constantFrom(...NAMES)), fc.tuple(fc.constant('amount' as const), fc.constantFrom(...AMOUNTS)),
      fc.tuple(fc.constant('due' as const), fc.constantFrom(...DUES)), fc.tuple(fc.constant('repeat' as const), fc.constantFrom(...REPEATS)),
    )
    const patchOf = (values: [Field, string][]) => Object.fromEntries(values.map(([f, v]) => [KEYS[f], read[f](v)]))
    const step = fc.record({ at: fc.nat(3), does: fc.oneof({ weight: 4, arbitrary: value }, { weight: 1, arbitrary: fc.constant('out' as const) }) })
    const patches = fc.array(fc.array(value, { minLength: 1, maxLength: 3 }), { minLength: 2, maxLength: 3 })
    let [saved, refused] = [0, 0]
    fc.assert(fc.property(fc.boolean(), patches, fc.array(step, { maxLength: 12 }), (isNew, ai, steps) => {
      const jobId = isNew ? 's' : 'Rent'
      const add: Change = { type: 'add_job', name: 'Rent', kind: 'bill', target: usd(1000), dueDate: '2026-04-01', repeat: 'monthly', accountId: null }
      const changes: Change[] = [...(isNew ? [add] : []), ...ai.map((values): Change => ({ type: 'change_job', jobId, patch: patchOf(values) }))]
      let drafts: Draft[] = changes.map((change) => ({ change, out: false, typed: {} }))
      const last = changes.map(() => new Map<Field, string>())
      for (const { at, does } of steps) {
        const i = at % drafts.length
        const set = (over: Partial<Draft>) => (drafts = drafts.map((d, n) => (n === i ? { ...d, ...over } : d)))
        if (does === 'out') set({ out: !drafts[i]!.out })
        else if (!drafts[i]!.out) {
          // As in the form: it shows the part as it now stands, and one of its fields is typed over.
          const { fields } = readAll(drafts, i, l, context)[i]!
          if (!fields) continue
          const [field, typed] = does
          if ((fields.now as unknown as Record<string, unknown>)[field] === typed) continue
          set({ typed: typedOver(drafts[i]!.typed, fields, { ...fields, now: { ...fields.now, [field]: typed } } as PartFields) })
          last[i]!.set(field, typed)
        }
      }
      if (isNew && drafts[0]!.out) return
      const all = readAll(drafts, null, l, context)
      let is: Record<string, unknown> = { name: 'Rent', target: usd(1000), dueDate: '2026-04-01', repeat: 'monthly' }
      let isRefused = false
      const kept = drafts.flatMap((d, i) => {
        if (d.out) return []
        const wanted = { ...(d.change.type === 'change_job' && d.change.patch), ...patchOf([...last[i]!]) }
        const found = all[i]!.read
        if ('errors' in found) {
          // Refused only where it would change nothing.
          expect({ ...is, ...wanted }).toEqual(is)
          isRefused = true
        } else if (found.change !== d.change && d.change.type === 'change_job' && found.change.type === 'change_job') {
          // What the person set is on the card only if it changes something.
          for (const field of last[i]!.keys()) {
            const key = KEYS[field]
            if (key in found.change.patch) expect(found.change.patch[key]).not.toEqual(is[key])
          }
        }
        is = { ...is, ...wanted }
        return 'change' in found ? [found.change] : []
      })
      if (isRefused) return void refused++
      saved++
      const { after, problems } = workOut(kept, l, context)
      expect(problems).toEqual([])
      const job = after.jobs.find((j) => j.id === jobId)!
      expect({ name: job.name, target: job.target, dueDate: job.dueDate, repeat: job.repeat }).toEqual(is)
    }), { seed: 20261229, numRuns: 1500 })
    expect(saved).toBeGreaterThan(700)
    expect(refused).toBeGreaterThan(10)
  })

  it('has nothing to fill in for something that is gone', () => {
    expect(fieldsFor({ ...rent, jobId: 'gone' }, l, TODAY)).toBeNull()
    expect(fieldsFor({ ...give, txnId: 'gone' }, l, TODAY)).toBeNull()
  })
})

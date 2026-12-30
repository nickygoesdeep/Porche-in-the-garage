import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { workOut, type Change } from '../../core/src/aiSuggestions.js'
import { fieldsFor, readPart, type PartFields } from '../../web/src/lib/suggestionFields.js'
import { moneyText } from '../../web/src/lib/typedMoney.js'
import type { Job } from '../../core/src/types.js'
import { account, job, jobTxn, ledger, usd } from '../core/build.js'

const TODAY = '2026-03-10'
const l = ledger({
  accounts: [account('Everyday', 'checking', usd(1000)), account('Savings', 'savings', 0)],
  jobs: [job('Rent', { kind: 'bill', target: usd(1000), dueDate: '2026-04-01', repeat: 'monthly' }), job('Dining'), job('Visa debt', { kind: 'debt', accountId: 'Visa' })],
  txns: [jobTxn('Everyday', 'Rent', -4_250, { id: 't1', merchant: '' })],
})
type Now<K extends PartFields['kind']> = Partial<Extract<PartFields, { kind: K }>['now']>
/** Opens the form on a change, types these over it, and reads it back. */
const typed = <K extends PartFields['kind']>(change: Change, over: Now<K>) => readPart(change, over, l, TODAY, new Map([['waiting', 'Tires']])).read
const context = { today: TODAY, suggestionId: 's', hasOpenPromise: false, waitingJobs: new Map() }
const edit = (patch: object, jobId = 'Rent'): Change => ({ type: 'change_job', jobId, patch })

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
    for (const change of [rent, give]) expect(readPart(change, {}, without, TODAY, new Map())).toMatchObject({ fields: null, missing: expect.stringContaining('has gone'), read: { errors: { gone: expect.any(String) } } })
  })

  it('leaves a change to a job that waits for approval as it came, and says what has to come first', () => {
    const change = edit({ target: 1 }, 'waiting')
    expect(readPart(change, {}, l, TODAY, new Map([['waiting', 'Tires']]))).toEqual({
      read: { change }, fields: null, missing: 'The new job "Tires" has to be approved first. Then you can change this.',
    })
  })

  it("drops what the kind of job can't hold once something is typed, because the form can't show it", () => {
    const dining = edit({ target: usd(60), dueDate: '2026-04-01', repeat: 'weekly' }, 'Dining')
    expect(workOut([dining], l, context).problems).toHaveLength(1)
    expect(typed<'job'>(dining, { amount: '70' })).toEqual({ change: edit({ target: usd(70) }, 'Dining') })
    expect(typed<'job'>(edit({ target: usd(60), name: 'Visa' }, 'Visa debt'), { name: 'Card' })).toEqual({ change: edit({ name: 'Card' }, 'Visa debt') })
    expect(typed<'job'>({ ...tires, repeat: 'weekly', accountId: 'Visa' }, { name: 'Wheels' })).toEqual({ change: { ...tires, name: 'Wheels' } })
  })

  it('follows what the job is by now in every field that nobody typed in', () => {
    const since = { ...l, jobs: l.jobs.map((j) => (j.id === 'Rent' ? { ...j, name: 'Home', dueDate: '2026-05-01' } : j)) }
    const { fields, read } = readPart(rent, { amount: '1100' }, since, TODAY, new Map())
    expect(fields).toMatchObject({ now: { name: 'Home', amount: '1100', due: '2026-05-01' } })
    expect(read).toEqual({ change: edit({ target: usd(1100) }) })
  })

  it('has nothing to fill in for something that is gone', () => {
    expect(fieldsFor({ ...rent, jobId: 'gone' }, l, TODAY)).toBeNull()
    expect(fieldsFor({ ...give, txnId: 'gone' }, l, TODAY)).toBeNull()
  })
})

/** Something typed in one field, and what that should save. */
type Step = readonly [typed: object, saved: object]
const field = (name: string, saves: string, values: [typed: unknown, saved: unknown][]): fc.Arbitrary<Step> =>
  fc.constantFrom(...values).map(([typed, saved]) => [{ [name]: typed }, { [saves]: saved }] as const)
const steps = (...fields: fc.Arbitrary<Step>[]) => fc.array(fc.oneof(...fields), { maxLength: 8 })
/** What was typed last in each field, or what that should save. */
const last = (all: Step[], which: 0 | 1): object => Object.assign({}, ...all.map((step) => step[which]))
const pick = (from: object, keys: string[]) => Object.fromEntries(Object.entries(from).filter(([key]) => keys.includes(key)))

describe('whatever is typed, in whatever order', () => {
  const books = ledger({
    accounts: [account('Everyday', 'checking', usd(1000)), account('Savings', 'savings', 0), account('Visa', 'card', -usd(500), usd(500))],
    jobs: [job('Rent', { kind: 'bill' }), job('Trip', { kind: 'goal' }), job('Dining'), job('Owed', { kind: 'debt', accountId: 'Visa' })],
    txns: [jobTxn('Everyday', null, -4_250, { id: 't1' })],
  })
  const JOB = { name: ['Rent', 'Home', 'Den'], target: [null, usd(1000), usd(500), 40_050], dueDate: [null, '2026-02-01', '2026-04-01', '2027-04-01'], repeat: [null, 'monthly', 'weekly'] as const }
  const jobStep = {
    name: field('name', 'name', JOB.name.map((v) => [v, v])),
    target: field('amount', 'target', JOB.target.map((v) => [v === null ? '' : moneyText(v), v])),
    dueDate: field('due', 'dueDate', JOB.dueDate.map((v) => [v ?? '', v])),
    repeat: field('repeat', 'repeat', JOB.repeat.map((v) => [v ?? 'once', v])),
  }
  const some = { name: fc.constantFrom(...JOB.name), target: fc.constantFrom(...JOB.target), dueDate: fc.constantFrom(...JOB.dueDate), repeat: fc.constantFrom(...JOB.repeat) }
  /** What the form shows for each kind of job, which is also all that such a job can hold. */
  const HOLDS = { bill: ['name', 'target', 'dueDate', 'repeat'], goal: ['name', 'target', 'dueDate'], spending: ['name', 'target'], debt: ['name', 'dueDate'] } as const
  const kind = fc.constantFrom<Job['kind']>('bill', 'goal', 'spending', 'debt')
  const jobSteps = (k: Job['kind']) => steps(...HOLDS[k].map((key) => jobStep[key]))
  const NOTHING = { target: null, dueDate: null, repeat: null }

  it('saves in a changed job what was typed last in each field, what was suggested in the others, and nothing else', async () => {
    const cases = kind.chain((k) => fc.record({
      k: fc.constant(k), is: fc.record(some), all: jobSteps(k),
      patch: fc.record(some, { requiredKeys: [] }).filter((patch) => Object.keys(patch).length > 0),
    }))
    const seen = { same: 0, refused: 0, saved: 0 }
    await fc.assert(fc.property(cases, ({ k, is, patch, all }) => {
      const now = { ...NOTHING, ...pick(is, [...HOLDS[k]]) }
      const jobs = books.jobs.map((j) => (j.kind === k ? { ...j, ...now } : j))
      const on = { ...books, jobs }
      const { id } = jobs.find((j) => j.kind === k)!
      const change = edit(patch, id)
      const { read } = readPart(change, last(all, 0), on, TODAY, new Map())
      const suggested = { ...now, ...pick(patch, [...HOLDS[k]]) }
      const wanted = { ...suggested, ...last(all, 1) }
      if (JSON.stringify(wanted) === JSON.stringify(suggested)) {
        seen.same++
        return void expect(read).toEqual({ change })
      }
      if (JSON.stringify(wanted) === JSON.stringify(now)) {
        seen.refused++
        return void expect(read).toHaveProperty('errors.name')
      }
      seen.saved++
      if (!('change' in read)) throw new Error('refused')
      const { after, problems } = workOut([read.change], on, context)
      expect(problems).toEqual([])
      expect(after.jobs.find((j) => j.id === id)).toMatchObject({ ...wanted, kind: k, archived: false })
      expect({ ...after, jobs: after.jobs.filter((j) => j.id !== id) }).toEqual({ ...on, jobs: jobs.filter((j) => j.id !== id) })
    }), { numRuns: 2000 })
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(20)
  })

  const cents = [100, 2_000, 99_999]
  const amount = field('amount', 'amount', cents.map((v) => [moneyText(v), v]))
  const place = (name: string, saves: string) => field(name, saves, [['Rent', 'Rent'], ['Dining', 'Dining'], ['waiting', 'waiting'], ['none', null]])
  const jobId = fc.constantFrom('Rent', 'Dining', 'waiting', null)
  /** A change, what is typed, and what comes of it: what was suggested, with what the typing should save over it. */
  type Case = { change: Change; all: Step[]; wanted: (saved: Record<string, any>) => Change | null }
  const others: Record<string, fc.Arbitrary<Case>> = {
    'a new job': kind.chain((k) => fc.record({ values: fc.record(some), accountId: fc.constantFrom('Visa', null), all: jobSteps(k) }).map(({ values, accountId, all }) => {
      const change = { type: 'add_job' as const, kind: k, ...values, accountId: k === 'debt' ? 'Visa' : accountId }
      return { change, all, wanted: (saved) => ({ ...change, ...NOTHING, ...pick(change, [...HOLDS[k]]), ...saved, accountId: k === 'debt' ? 'Visa' : null }) }
    })),
    'a purchase': fc.record({
      amount: fc.constantFrom(...cents, ...cents.map((c) => -c)), accountId: fc.constantFrom('Everyday', 'Visa'), date: fc.constantFrom('2026-02-01', '2026-03-01'), jobId, inStart: fc.constantFrom(null, false),
      all: steps(
        amount, field('name', 'description', [['Shop', 'Shop'], [' Book Nook ', 'Book Nook']]), field('date', 'date', [['2026-02-01', '2026-02-01'], ['2026-03-05', '2026-03-05']]),
        field('accountId', 'accountId', [['Everyday', 'Everyday'], ['Savings', 'Savings']]), field('direction', 'direction', [['out', 'out'], ['in', 'in']]),
        place('choice', 'jobId').map(([typed, saved]) => [{ parts: [{ ...typed, amount: '' }] }, saved] as const),
      ),
    }).map(({ all, ...values }) => {
      const isIn = values.amount > 0
      const change = { type: 'add_transaction' as const, description: 'Shop', ...values, jobId: isIn ? null : values.jobId }
      return {
        change, all,
        wanted: ({ direction = isIn ? 'in' : 'out', ...saved }) => {
          const now = { ...change, ...saved }
          const isThere = now.accountId === change.accountId && now.date === change.date
          const size = Math.abs(now.amount)
          return { ...now, amount: direction === 'out' ? -size : size, jobId: direction === 'out' ? now.jobId : null, inStart: isThere ? change.inStart : null }
        },
      }
    }),
    'the jobs of a purchase': fc.record({
      first: jobId,
      all: steps(field('parts', 'splits', [
        [[{ choice: 'Rent', amount: '' }], [{ jobId: 'Rent', amount: -4_250 }]],
        [[{ choice: 'none', amount: '' }], [{ jobId: null, amount: -4_250 }]],
        [[{ choice: 'none', amount: '2.50' }, { choice: 'waiting', amount: '40' }], [{ jobId: 'waiting', amount: -4_000 }, { jobId: null, amount: -250 }]],
      ])),
    }).map(({ first, all }) => {
      const change = { type: 'give_jobs' as const, txnId: 't1', splits: [{ jobId: first, amount: -4_250 }] }
      return { change, all, wanted: (saved) => ({ ...change, ...saved }) }
    }),
    'a move': fc.record({ from: jobId, to: jobId, all: steps(amount, place('from', 'fromJobId'), place('to', 'toJobId')) }).filter(({ from, to }) => from !== to).map(({ from, to, all }) => {
      const change = { type: 'move' as const, fromJobId: from, toJobId: to, amount: 100 }
      return {
        change, all,
        wanted: (saved) => {
          const now = { ...change, ...saved }
          return now.fromJobId === now.toJobId ? null : now
        },
      }
    }),
    'a promise': steps(amount).map((all) => ({ change: pay, all, wanted: (saved) => ({ ...pay, ...saved }) as Change })),
    'a promise in words': steps(field('text', 'text', [['Call', 'Call'], [' Write ', 'Write']])).map((all) => ({ change: own, all, wanted: (saved) => ({ ...own, ...saved }) as Change })),
  }

  it.each(Object.keys(others))('saves in %s what was typed last in each field, and leaves the others as suggested', async (which) => {
    let changed = 0
    await fc.assert(fc.property(others[which]!, ({ change, all, wanted }) => {
      const { read, fields } = readPart(change, last(all, 0), books, TODAY, new Map([['waiting', 'Tires']]))
      const before = fieldsFor(change, books, TODAY)
      // Looked at, or typed back to what it was.
      if (JSON.stringify(fields) === JSON.stringify(before)) return void expect(read).toEqual({ change })
      const expected = wanted(last(all, 1))
      if (expected === null) return void expect(read).toHaveProperty('errors.to')
      changed++
      expect(read).toEqual({ change: expected })
    }), { numRuns: 1000 })
    expect(changed).toBeGreaterThan(100)
  })
})

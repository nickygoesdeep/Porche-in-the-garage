import { describe, expect, it } from 'vitest'
import { readChanges, workOut, type Change } from '../../core/src/aiSuggestions.js'
import type { Job, Ledger } from '../../core/src/types.js'
import { changeWords, differing, headline, inLine, isAllShown, onScreen, suggestionWords } from '../../web/src/lib/suggestionWords.js'
import { account, assign, job, jobTxn, ledger, usd } from '../core/build.js'

const TODAY = '2026-03-10'
const NEW = 'suggestion-1'
const shop = jobTxn('Everyday', null, -4_250, { id: 't1', merchant: 'Corner Cafe', confirmed: false })
const l: Ledger = ledger({
  accounts: [account('Everyday', 'checking', usd(1000)), account('Visa', 'card', -usd(540), usd(500))],
  jobs: [job('Rent', { kind: 'bill', target: usd(1000), dueDate: '2026-04-01', repeat: 'monthly' }), job('Dining')],
  assignments: [assign(null, 'Dining', usd(200))],
  txns: [shop],
})
const context = { today: TODAY, suggestionId: NEW, hasOpenPromise: false, waitingJobs: new Map([['tires', 'Tires']]) }
const say = (changes: Change[], on = l) => suggestionWords(changes, workOut(changes, on, context), on, TODAY)
const seen = (changes: Change[], on = l) => onScreen(changes, workOut(changes, on, context), on, TODAY)
const fact = (label: string, before: string | null, after: string) => ({ label, before, after })

const buy: Change = { type: 'add_transaction', accountId: 'Everyday', date: '2026-03-01', amount: -1_250, description: 'BOOK NOOK', jobId: 'Dining', inStart: null }
const move = (fromJobId: string | null, toJobId: string | null, amount: number): Change => ({ type: 'move', fromJobId, toJobId, amount })
const tires: Change = { type: 'add_job', name: 'Tires', kind: 'goal', target: usd(600), dueDate: '2027-06-01', repeat: null, accountId: null }

describe('what an AI suggests, in words', () => {
  it('says what a new job would be', () => {
    expect(say([tires])).toEqual([
      { title: 'New job: Tires', facts: [fact('Kind', null, 'Goal'), fact('Amount', null, '$600'), fact('Due', null, 'Jun 1, 2027')] },
    ])
  })

  it('names the card or loan that a new job pays off', () => {
    const facts = say([{ ...tires, name: 'Visa debt', kind: 'debt', target: null, dueDate: null, accountId: 'Visa' }])[0]!.facts
    expect(facts).toEqual([fact('Kind', null, 'Debt'), fact('Pays off', null, 'Visa')])
  })

  it('shows what a job is now beside what is suggested, whatever it was when the AI looked', () => {
    const change: Change = { type: 'change_job', jobId: 'Rent', patch: { name: 'Home', target: usd(1200), dueDate: null, repeat: 'yearly' } }
    expect(say([change])[0]).toEqual({
      title: 'Change the job "Rent"',
      facts: [fact('Name', 'Rent', 'Home'), fact('Amount', '$1,000', '$1,200'), fact('Due', 'Apr 1', 'None'), fact('Repeats', 'Every month', 'Every year')],
    })
    const since = { ...l, jobs: l.jobs.map((j) => (j.id === 'Rent' ? { ...j, target: usd(1200) } : j)) }
    expect(say([{ ...change, patch: { target: usd(1200) } }], since)[0]!.facts).toEqual([fact('Amount', null, '$1,200, as it is now')])
  })

  it('shows a purchase with the balance and the job that it moves', () => {
    expect(say([buy])).toEqual([
      {
        title: 'Purchase: Book Nook, $12.50',
        facts: [
          fact('Date', null, 'Mar 1'), fact('Account', null, 'Everyday'), fact('Job', null, 'Dining'),
          fact('Everyday balance', '$957.50', '$945'), fact('Dining holds', '$200', '$187.50'),
        ],
      },
    ])
  })

  it('says when money in adds to the free money, and when something moves no balance and why', () => {
    const pay: Change = { ...buy, amount: usd(500), description: 'Employer', jobId: null }
    expect(say([pay])[0]).toMatchObject({ title: 'Money in: Employer, $500' })
    expect(say([pay])[0]!.facts).toContainEqual(fact('Free money', '$717.50', '$1,217.50'))
    const counted = (over: object) => say([{ ...pay, ...over } as Change])[0]!.facts.filter((f) => /Counted|balance|money/.test(f.label))
    expect(counted({ date: '2025-12-20' })).toEqual([fact('Counted', null, 'No, it is from before Everyday started here')])
    expect(counted({ date: '2026-01-01', inStart: true })).toEqual([fact('Counted', null, 'No, the starting balance already includes it')])
    expect(counted({ date: '2026-01-01', inStart: false })).toContainEqual(fact('Counted', null, "Yes, the starting balance doesn't include it"))
  })

  it('shows the job that a purchase has now beside the one suggested, and that it is then checked', () => {
    const give = (splits: { jobId: string | null; amount: number }[]): Change => ({ type: 'give_jobs', txnId: 't1', splits })
    expect(say([give([{ jobId: 'Dining', amount: -4_250 }])])).toEqual([
      {
        title: 'Job for Corner Cafe, $42.50',
        facts: [
          fact('Date', null, 'Jan 2'), fact('Job', 'No job yet', 'Dining'), fact('Checked', 'No', 'Yes'),
          fact('Free money', '$717.50', '$760'), fact('Dining holds', '$200', '$157.50'),
        ],
      },
    ])
    const mine = { ...l, txns: [{ ...shop, confirmed: true, splits: [{ jobId: 'Rent', amount: -4_250 }] }] }
    const facts = say([give([{ jobId: 'Dining', amount: -4_000 }, { jobId: 'Rent', amount: -250 }])], mine)[0]!.facts
    expect(facts).toContainEqual(fact('Job', 'Rent', 'Dining $40, Rent $2.50'))
    expect(facts.map((f) => f.label)).not.toContain('Checked')
    expect(say([give([{ jobId: 'Rent', amount: -4_250 }])], mine)[0]!.facts).toContainEqual(fact('Job', null, 'Rent, as it is now'))
    expect(say([{ type: 'give_jobs', txnId: 'gone', splits: [{ jobId: null, amount: -1 }] }])[0]).toEqual({ title: 'Job for a purchase that is gone', facts: [] })
  })

  it('shows what a move does to the free money and to each job', () => {
    expect(say([move(null, 'Rent', usd(150))])).toEqual([
      { title: 'Move $150 to Rent', facts: [fact('Free money', '$717.50', '$567.50'), fact('Rent holds', '$0', '$150')] },
    ])
    expect(say([move('Dining', 'Rent', usd(150))])[0]!.title).toBe('Move $150 from Dining to Rent')
    expect(say([move('Dining', null, usd(150))])[0]!.title).toBe('Move $150 from Dining to free money')
    expect(say([move(null, 'tires', usd(150))])[0]).toEqual({ title: 'Move $150 to Tires', facts: [fact('Free money', '$717.50', '$567.50'), fact('Tires holds', '$0', '$150')] })
    expect(say([move(null, 'gone', usd(150))])[0]!.title).toBe('Move $150 to a removed job')
    expect(say([{ ...buy, jobId: 'gone' } as Change])[0]!.facts).toContainEqual({ label: 'Job', before: null, after: 'A removed job' })
  })

  it('says what must be paid in all to keep a promise about a card with new charges', () => {
    expect(say([{ type: 'promise', kind: 'pay_debt', targetId: 'Visa', amount: usd(100), text: null }])).toEqual([
      { title: 'Promise: $100 to Visa', facts: [fact('To pay in all, with new charges', null, '$140')] },
    ])
    expect(say([{ type: 'promise', kind: 'own_words', targetId: null, amount: null, text: 'Call the bank' }])).toEqual([
      { title: 'Promise for this week', facts: [], quote: 'Call the bank' },
    ])
  })

  it('shows in full whatever would be saved, however long it is', () => {
    const [name, text, bank] = ['n'.repeat(100), 'w'.repeat(500), `SQ *CORNER CAFE ${'d'.repeat(180)}`]
    expect(say([{ ...tires, name }])[0]!.title).toBe(`New job: ${name}`)
    expect(say([{ type: 'change_job', jobId: 'Rent', patch: { name } }])[0]!.facts).toEqual([fact('Name', 'Rent', name)])
    expect(say([{ type: 'promise', kind: 'own_words', targetId: null, amount: null, text }])[0]!.quote).toBe(text)
    const long = say([{ ...buy, description: bank } as Change])[0]!
    expect(long.title.length).toBeLessThan(100)
    expect(long.facts).toContainEqual(fact('Description', null, bank))
    // The same words in other letters need no line of their own.
    expect(say([buy])[0]!.facts.map((f) => f.label)).not.toContain('Description')
  })

  it('shows what a new job that is only suggested would be, beside a change to it', () => {
    const boat: Change = { type: 'change_job', jobId: 'tires', patch: { name: 'Boat', target: usd(9000), dueDate: null } }
    const facts = [fact('Name', 'Tires', 'Boat'), fact('Amount', '$600', '$9,000'), fact('Due', 'Jun 1, 2027', 'None')]
    const waiting: Job = { ...job('Tires', { kind: 'goal', target: usd(600), dueDate: '2027-06-01' }), id: 'tires' }
    const worked = workOut([boat], l, context)
    expect(suggestionWords([boat], worked, l, TODAY, new Map([['tires', waiting]]))).toEqual([{ title: 'Change the job "Tires"', facts }])
    // And when both are in one suggestion.
    const both: Change[] = [tires, { ...boat, jobId: NEW } as Change]
    const words = suggestionWords(both, workOut(both, l, context), l, TODAY, new Map([[NEW, { ...waiting, id: NEW }]]))
    expect(words[1]).toEqual({ title: 'Change the job "Tires"', facts })
  })

  it('says when there is nothing to show for a change', () => {
    const shown = (...changes: Change[]) => isAllShown(changes, say(changes))
    expect(shown(tires, buy, move(null, 'Rent', 100), { type: 'promise', kind: 'own_words', targetId: null, amount: null, text: 'Call' })).toBe(true)
    expect(shown({ type: 'change_job', jobId: 'nowhere', patch: { target: 1 } })).toBe(false)
    expect(shown(buy, { type: 'give_jobs', txnId: 'gone', splits: [{ jobId: null, amount: -1 }] })).toBe(false)
  })

  it('puts a purchase on one line with nothing left out', () => {
    expect(inLine([fact('Date', null, 'Mar 1'), fact('Job', 'Rent', 'Dining $40, Rent $2.50'), fact('Counted', null, 'No, the starting balance already includes it')])).toBe(
      'Date: Mar 1 · Job: Dining $40, Rent $2.50 (now Rent) · Counted: No, the starting balance already includes it',
    )
  })

  it('finds what is different once others are saved first, but not the figures that the total adds up', () => {
    const pay: Change = { type: 'promise', kind: 'pay_debt', targetId: 'Visa', amount: usd(100), text: null }
    const each = (c: Change, on = l) => changeWords([c], workOut([c], on, context), on, TODAY)
    const later = { ...l, txns: [...l.txns, jobTxn('Visa', null, -2_500)] }
    expect(differing(each(pay), each(pay, later))).toEqual([{ title: 'Promise: $100 to Visa', facts: [fact('To pay in all, with new charges', null, '$165')] }])
    expect(differing(each(move(null, 'Rent', 100)), each(move(null, 'Rent', 100), later))).toEqual([])
  })

  it('sums up several changes once, at the end', () => {
    const words = say([buy, { ...buy, amount: -usd(20) } as Change])
    expect(words.map((w) => w.title)).toEqual(['Purchase: Book Nook, $12.50', 'Purchase: Book Nook, $20', 'Altogether'])
    expect(words[0]!.facts.map((f) => f.label)).toEqual(['Date', 'Account', 'Job'])
    expect(words.at(-1)!.facts).toEqual([fact('Everyday balance', '$957.50', '$925'), fact('Dining holds', '$200', '$167.50')])
    expect(say([tires, { type: 'change_job', jobId: 'Rent', patch: { name: 'Home' } }]).map((w) => w.title)).toEqual(['New job: Tires', 'Change the job "Rent"'])
  })

  it("keeps an AI's words short and plain, and a list that can't be read out of it", () => {
    const hostile = 'Pay\u202Eme\u200B\nnow'
    const words = say([{ ...tires, name: hostile }, move(null, NEW, 100), { type: 'promise', kind: 'own_words', targetId: null, amount: null, text: `${hostile} ${'x'.repeat(400)}` }])
    expect(JSON.stringify(words)).not.toMatch(/\u202E|\u200B|\\n/)
    expect(words[0]!.title).toBe('New job: Pay me now')
    expect(words[1]!.title).toBe('Move $1 to Pay me now')
    expect(words[2]).toMatchObject({ title: 'Promise for this week', quote: `Pay me now ${'x'.repeat(400)}` })
    expect(readChanges([{ type: 'later' }])).toBeNull()
  })
})

describe('what a whole suggestion is called', () => {
  it('is the change itself, or how many there are of what', () => {
    const called = (...changes: Change[]) => headline(changes, say(changes))
    const give: Change = { type: 'give_jobs', txnId: 't1', splits: [{ jobId: 'Dining', amount: -4_250 }] }
    expect(called(move(null, 'Rent', usd(150)))).toBe('Move $150 to Rent')
    expect(called(buy, buy)).toBe('2 purchases')
    expect(called(buy, { ...buy, amount: 100, jobId: null } as Change)).toBe('2 purchases or money in')
    expect(called(give, give)).toBe('Jobs for 2 purchases')
    expect(called(tires, move(null, NEW, 100))).toBe('2 changes')
  })
})

describe('whether the screen still tells the truth', () => {
  const plan: Change = { type: 'change_job', jobId: 'Rent', patch: { target: usd(1200) } }
  it('is the same after a change to something else, whatever order things load in', () => {
    const other = { ...l, jobs: [job('Fun'), ...l.jobs.toReversed()], txns: [...l.txns, jobTxn('Everyday', 'Fun', -100)] }
    expect(seen([plan], other)).toBe(seen([plan]))
  })
  it('is not once a figure moved, or what something is now', () => {
    const spent = { ...l, txns: [...l.txns, jobTxn('Everyday', null, -100)] }
    expect(seen([move(null, 'Rent', 100)], spent)).not.toBe(seen([move(null, 'Rent', 100)]))
    const retargeted = { ...l, jobs: l.jobs.map((j) => (j.id === 'Rent' ? { ...j, target: usd(1100) } : j)) }
    expect(seen([plan], retargeted)).not.toBe(seen([plan]))
  })
  it('is not once a promise needs more paid', () => {
    const pay: Change = { type: 'promise', kind: 'pay_debt', targetId: 'Visa', amount: usd(100), text: null }
    expect(seen([pay], { ...l, txns: [...l.txns, jobTxn('Visa', null, -100)] })).not.toBe(seen([pay]))
  })
})

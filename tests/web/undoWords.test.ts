import { describe, expect, it } from 'vitest'
import type { Ledger, Txn } from '../../core/src/types.js'
import type { AgentCall, AgentChange } from '../../data/agentLog.js'
import type { Row } from '../../data/loadLedger.js'
import type { Conflict } from '../../data/undo.js'
import { toBlocks } from '../../web/src/lib/logBlocks.js'
import { askedWords, choiceWords, type Asked } from '../../web/src/lib/undoWords.js'
import { account, job, jobTxn, ledger, usd } from '../core/build.js'

const TODAY = '2026-12-29'
const l = ledger({ accounts: [account('Everyday', 'checking', usd(1000))], jobs: [job('Rent'), job('Dining')] })
const call = (...changes: AgentChange[]): AgentCall => ({ id: 'c', agent: 'Helper', at: '2026-12-29T12:00:00Z', undoneAt: null, kept: 'none', group: null, changes })
const ask = (table: Conflict['table'], leftAs: Row, now: Row, canPutBack: boolean, log: AgentCall, on: Ledger = l, isFresh = true) =>
  plain(askedWords([{ table, id: now.id, leftAs, now, canPutBack, isOnlyChecked: false }], log, on, TODAY, isFresh)[0]!)
const plain = (a: Asked) => ({ ...a, now: a.now.map((said) => said.text) })

const JOB = { id: 'Rent', name: 'Rent', kind: 'bill', target: 140_000, due_date: '2026-06-01', repeat: 'monthly', account_id: null, archived: false, paid_through: null, payments_after: null }
const part = (id: string, job_id: string | null, amount: number) => ({ id, transaction_id: 't', job_id, amount })
const TXN = { id: 't', account_id: 'Everyday', date: '2026-12-20', amount: -500, description: 'CAFE', merchant: 'Cafe', confirmed: false, counted: true, debt_portion: 0, transfer_id: null }
const free = [{ job_id: null, amount: -500 }]
const dining = [{ job_id: 'Dining', amount: -500 }]
const rent = [{ job_id: 'Rent', amount: -500 }]
/** Given to Dining, and checked, by the call. */
const given = call(
  { table: 'transactions', before: TXN, after: { ...TXN, confirmed: true } },
  { table: 'transaction_splits', before: part('a', null, -500), after: null }, { table: 'transaction_splits', before: null, after: part('b', 'Dining', -500) },
)
const added = call({ table: 'transactions', before: null, after: TXN }, { table: 'transaction_splits', before: null, after: part('b', 'Dining', -500) })
const checked = { ...TXN, confirmed: true }

describe('what is asked before undoing', () => {
  it('says what a job is now, and what it was before the AI, with years that tell dates apart', () => {
    const left = { ...JOB, name: 'Rent and water', due_date: '2027-03-01' }
    const log = call({ table: 'jobs', before: JOB, after: left })
    expect(ask('jobs', left, { ...left, name: 'Ho\u202Eme\n', due_date: '2027-06-01' }, true, log)).toMatchObject({
      title: 'The job "Ho me"', now: ['Name: Ho me', 'Due: Jun 1, 2027'], back: ['Name: Rent', 'Due: Jun 1, 2026'], whyNot: null,
    })
    // They have put it back by hand already.
    expect(ask('jobs', left, JOB, true, log)).toMatchObject({ now: [], back: ["It's the same either way."] })
  })

  it("says a purchase's job by name, now and before", () => {
    const [left, now] = [{ ...checked, splits: dining }, { ...checked, splits: [{ job_id: 'Rent', amount: -300 }, { job_id: null, amount: -200 }] }]
    expect(ask('transactions', left, now, true, given)).toMatchObject({
      title: 'Cafe, -$5', now: ['Job: No job yet -$2, Rent -$3', 'Checked: Yes'], back: ['Job: No job yet', 'Checked: No'], isNew: false,
    })
  })

  it('keeps the parts that the call did not write', () => {
    const others = { job_id: 'Dining', amount: -200 }
    const log = call({ table: 'transaction_splits', before: part('a', null, -300), after: null }, { table: 'transaction_splits', before: null, after: part('b', 'Rent', -300) })
    const left = { ...checked, splits: [{ job_id: 'Rent', amount: -300 }, others] }
    expect(ask('transactions', left, { ...left, splits: rent }, true, log).back).toEqual(['Job: Dining -$2, No job yet -$3'])
  })

  it('says of something added what they changed, and that it would go', () => {
    const now = { ...TXN, merchant: 'Bakery', splits: dining }
    expect(ask('transactions', { ...TXN, splits: dining }, now, true, added)).toMatchObject({
      title: 'Bakery, -$5', now: ['Shop or person: Bakery'], back: ["It's taken out again, as if it had never been added."], isNew: true,
    })
  })
})

describe('one old row that this version cannot read', () => {
  const CANNOT = "This version of the app can't show what this was."
  it('takes no words from the others, and can still be decided', () => {
    const left = { ...JOB, name: 'Rent and water' }
    const now = { ...left, name: 'Home' }
    const other = { ...left, id: 'Dining', name: 'Food' }
    const log = call(
      { table: 'jobs', before: { ...JOB, due_date: '2026-99-99' }, after: left },
      { table: 'jobs', before: { ...JOB, id: 'Dining', name: 'Dining' }, after: { ...left, id: 'Dining' } },
    )
    const conflicts = (canPutBack: boolean): Conflict[] => [{ table: 'jobs', id: 'Rent', leftAs: left, now, canPutBack, isOnlyChecked: false }, { table: 'jobs', id: 'Dining', leftAs: { ...left, id: 'Dining' }, now: other, canPutBack: true, isOnlyChecked: false }]
    const [odd, fine] = askedWords(conflicts(true), log, l, TODAY, true)
    expect(odd!.title).toBe('The job "Home"')
    expect(choiceWords(odd!, new Set())).toEqual({ mine: ['As it is now.'], old: [CANNOT] })
    expect(choiceWords(fine!, new Set())).toEqual({ mine: ['Name: Food'], old: ['Name: Dining'] })
    expect(choiceWords(askedWords(conflicts(false), log, l, TODAY, true)[0]!, new Set())).toEqual({ mine: [CANNOT, 'This job is in use, so it has to stay.'], old: null })
  })
})

describe("why something can't be put back", () => {
  const why = (leftAs: Row, now: Row, log = given, on = l, isFresh = true) => {
    const { whyNot, back } = ask('transactions', { ...checked, splits: dining, ...leftAs }, { ...checked, splits: dining, ...now }, false, log, on, isFresh)
    expect(back).toBeNull()
    return whyNot
  }
  const UNKNOWN = "This can't be put back now."
  const closed = { ...l, accounts: l.accounts.map((a) => ({ ...a, archived: true })) }

  it('is said of a job in use and a promise with its result', () => {
    expect(ask('jobs', JOB, JOB, false, call({ table: 'jobs', before: null, after: JOB }))).toMatchObject({ now: [], whyNot: 'This job is in use, so it has to stay.' })
    const promise = { id: 'p', text: 'Cook at home', amount: null, result: 'open' }
    const log = call({ table: 'promises', before: null, after: promise })
    expect(ask('promises', promise, { ...promise, result: 'kept' }, false, log)).toMatchObject({
      title: 'The promise "Cook at home"', now: ['Result: Kept'], whyNot: 'This promise already has its result.',
    })
    expect(ask('promises', promise, promise, false, log).whyNot).toBe(UNKNOWN)
  })

  it('is said of a changed amount, a transfer, a deleted job and a closed account', () => {
    expect(why({}, { amount: -600 })).toBe("Its amount is different now, so what it was before doesn't fit.")
    expect(why({}, { transfer_id: 'x' })).toBe("It's part of a transfer now.")
    expect(why({ transfer_id: 'x' }, {})).toBe("It's no longer part of a transfer.")
    const hadJob = call({ table: 'transaction_splits', before: part('a', 'Gone', -500), after: null }, { table: 'transaction_splits', before: null, after: part('b', 'Dining', -500) })
    expect(why({}, {}, hadJob)).toBe('The job it had before has been deleted.')
    expect(why({}, {}, added, closed)).toBe('Its account is closed, so its balance has to stay the same.')
    expect(why({}, { counted: false }, given, closed)).toBe('Its account is closed, so its balance has to stay the same.')
    const onlyParts = call(...hadJob.changes.map((c) => ({ ...c, before: c.before && { ...c.before, job_id: null } })))
    expect(why({ transfer_id: 'x' }, { transfer_id: 'x', splits: rent }, onlyParts)).toBe("It's part of a transfer.")
  })

  it('is not guessed at', () => {
    expect(why({}, {})).toBe(UNKNOWN)
    // Closed, but undoing would leave its balance alone.
    expect(why({}, {}, given, closed)).toBe(UNKNOWN)
    const hadJob = call({ table: 'transaction_splits', before: part('a', 'Gone', -500), after: null })
    expect(why({}, {}, hadJob, l, false)).toBe(UNKNOWN)
    expect(why({}, {}, added, closed, false)).toBe(UNKNOWN)
  })
})

describe('the other half of a transfer', () => {
  const OTHER = { ...TXN, id: 'o', amount: 500, merchant: 'Savings' }
  const linked = ledger({ ...l, txns: [jobTxn('Everyday', null, -500, { id: 't', transferId: 'x' }), jobTxn('Everyday', null, 500, { id: 'o', merchant: 'Savings', transferId: 'x', splits: [] })] as Txn[] })
  const conflict = (row: Row, canPutBack = true): Conflict => ({ table: 'transactions', id: row.id, leftAs: { ...row, splits: [] }, now: { ...row, transfer_id: 'x', splits: [] }, canPutBack, isOnlyChecked: false })
  const both = call({ table: 'transactions', before: null, after: TXN }, { table: 'transactions', before: null, after: OTHER })
  const say = (conflicts: Conflict[], log: AgentCall, ...putBack: string[]) => choiceWords(askedWords(conflicts, log, linked, TODAY, true)[0]!, new Set(putBack))
  const GOES = 'The other half of its transfer goes, so it will no longer be linked.'
  const TAKEN = "It's taken out again, as if it had never been added."
  const STAYS = 'The other half of its transfer, Savings, $5, stays. It will no longer be linked.'
  const LINKED = 'Part of a transfer: Yes'

  // What the database makes of each is compared with these words in tests/db/undo.test.ts.
  it('is said beside "Keep mine" only while it goes', () => {
    const conflicts = [conflict(TXN), conflict(OTHER)]
    expect(say(conflicts, both)).toEqual({ mine: [LINKED], old: [TAKEN, STAYS] })
    expect(say(conflicts, both, 'o')).toEqual({ mine: [GOES], old: [TAKEN] })
    // Nobody changed the other one, so it goes without a question.
    expect(say([conflict(TXN)], both)).toEqual({ mine: [GOES], old: [TAKEN] })
    expect(say([conflict(TXN), conflict(OTHER, false)], both, 'o')).toEqual({ mine: [LINKED], old: [TAKEN, STAYS] })
  })

  it('is said to stop adding to an old balance, which a move from one card to another did', () => {
    const [first, ...rest] = [conflict({ ...TXN, confirmed: true, debt_portion: -500 }), conflict(OTHER)]
    expect(say([first!, ...rest], both, 'o').mine).toEqual([
      'The other half of its transfer goes, so it will no longer be linked, no longer adds to the old balance, and needs checking again.',
    ])
  })

  it("is said to stay when it is the person's own, with what the ledger says it loses", () => {
    expect(say([conflict(TXN)], call(both.changes[0]!)).old).toEqual([TAKEN, STAYS.replace('linked.', 'linked and needs checking again.')])
    expect(say([conflict(TXN)], call({ table: 'transactions', before: TXN, after: checked }))).toMatchObject({ mine: ['As it is now.'] })
  })
})

describe('what stands together in the log', () => {
  const of = (id: string, group: string | null, approved: string[] = [id]): AgentCall => ({ ...call(), id, group: group === null ? null : { id: group, title: null, approved, changedNothing: [], hasKept: false } })
  it('is what came from one piece of work, where the newest of it is', () => {
    const [a, b, c, d] = [of('a', 'g', ['a', 'c']), of('b', 'h'), of('c', 'g', ['a', 'c']), of('d', null)]
    expect(toBlocks([a, b, c, d], null).map((x) => [x.id, x.group?.id ?? null, x.calls.map((y) => y.id)])).toEqual([
      ['g', 'g', ['a', 'c']], ['b', null, ['b']], ['d', null, ['d']],
    ])
  })
  it('is a group too when the others are not there, and stays one while it says what was undone', () => {
    expect(toBlocks([of('a', 'g', ['a', 'z'])], null)[0]!.group).not.toBeNull()
    expect(toBlocks([of('a', 'g', [])], null)[0]!.group).toBeNull()
    expect(toBlocks([of('a', 'g', [])], 'g')[0]!.group).not.toBeNull()
  })
})

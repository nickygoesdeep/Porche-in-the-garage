import { describe, expect, it } from 'vitest'
import { billStatus, nextDue, nextMonthShortfall, shortfall } from '../../core/src/shortfall.js'
import type { Cents, Job, Ledger } from '../../core/src/types.js'
import { account, assign, job, jobTxn, ledger, usd } from './build.js'

const TODAY = '2025-12-26'

const put = (jobId: string, dollars: number, date: string) => ({ ...assign(null, jobId, usd(dollars)), date })
const pay = (jobId: string, dollars: number, date: string) => jobTxn('checking', jobId, usd(-dollars), { date })
const cash = account('checking', 'checking', usd(10000))

/** A ledger holding one job, and that job. */
function only(j: Job, over: Partial<Ledger> = {}): [Job, Ledger] {
  return [j, ledger({ accounts: [cash], jobs: [j], ...over })]
}

const rent = (over: Partial<Job> = {}) =>
  job('rent', { kind: 'bill', target: usd(2000), dueDate: '2026-01-01', repeat: 'monthly', ...over })

describe('nextDue', () => {
  const dueAfter = (j: Job, ...payments: [dollars: number, date: string][]) =>
    nextDue(...only(j, { txns: payments.map(([dollars, date]) => pay(j.id, dollars, date)) }), '2025-12-30')

  it('stays on the first due date until it is paid, even when overdue', () => {
    expect(dueAfter(rent())).toBe('2026-01-01')
    expect(nextDue(...only(rent()), '2026-03-15')).toBe('2026-01-01')
  })

  it('moves on when paid early', () => {
    expect(dueAfter(rent(), [2000, '2025-12-29'])).toBe('2026-02-01')
  })

  it('moves one cycle only when paid late', () => {
    expect(dueAfter(rent(), [2000, '2026-01-03'])).toBe('2026-02-01')
    expect(dueAfter(rent(), [2000, '2026-01-20'])).toBe('2026-02-01')
  })

  it('counts 90% as paid, and a cent less as unpaid', () => {
    expect(dueAfter(rent(), [1800, '2025-12-29'])).toBe('2026-02-01')
    expect(dueAfter(rent(), [1799.99, '2025-12-29'])).toBe('2026-01-01')
  })

  it('adds up part payments, starting again at zero for the next due date', () => {
    expect(dueAfter(rent(), [1000, '2025-12-20'], [1000, '2025-12-29'])).toBe('2026-02-01')
    expect(dueAfter(rent(), [1900, '2025-12-29'], [1700, '2026-01-20'])).toBe('2026-02-01')
    expect(dueAfter(rent(), [2000, '2026-02-01'], [2000, '2025-12-29'])).toBe('2026-03-01')
  })

  it('ignores payments nearer the due date before the first one', () => {
    expect(dueAfter(rent(), [2000, '2025-12-16'])).toBe('2026-01-01')
    expect(dueAfter(rent(), [2000, '2025-12-17'])).toBe('2026-02-01')
    // Exactly halfway belongs to the earlier date.
    expect(dueAfter(rent({ repeat: 'biweekly' }), [2000, '2025-12-25'])).toBe('2026-01-01')
    expect(dueAfter(rent({ repeat: 'biweekly' }), [2000, '2025-12-26'])).toBe('2026-01-15')
  })

  it('ignores history, refunds and other jobs', () => {
    const txns = [
      { ...pay('rent', 2000, '2025-12-29'), counted: false },
      pay('rent', -2000, '2025-12-29'),
      pay('other', 2000, '2025-12-29'),
    ]
    expect(nextDue(...only(rent(), { txns }), TODAY)).toBe('2026-01-01')
  })

  it('gives the same answer whatever order one day of payments is listed in', () => {
    // January and February are both open, so which payment comes first decides what February gets.
    const sameDay: [number, string][] = [[200, '2026-01-20'], [1800, '2026-01-20'], [1700, '2026-01-20']]
    expect(dueAfter(rent(), ...sameDay)).toBe('2026-03-01')
    expect(dueAfter(rent(), ...sameDay.toReversed())).toBe('2026-03-01')
  })

  it('a due day of 31 falls on the last day of short months, then returns', () => {
    const j = rent({ dueDate: '2026-01-31' })
    expect(dueAfter(j, [2000, '2026-01-31'])).toBe('2026-02-28')
    expect(dueAfter(j, [2000, '2026-01-31'], [2000, '2026-02-28'])).toBe('2026-03-31')
    expect(dueAfter(rent({ dueDate: '2028-01-31' }), [2000, '2028-01-31'])).toBe('2028-02-29')
  })

  it.each([
    ['weekly', '2026-01-08'],
    ['biweekly', '2026-01-15'],
    ['monthly', '2026-02-01'],
    ['quarterly', '2026-04-01'],
    ['yearly', '2027-01-01'],
  ] as const)('steps a %s bill to %s', (repeat, next) => {
    expect(dueAfter(rent({ repeat }), [2000, '2026-01-01'])).toBe(next)
  })

  it('a one-off counts every payment and ends when settled', () => {
    const j = rent({ repeat: null })
    expect(dueAfter(j, [1000, '2025-06-01'])).toBe('2026-01-01')
    expect(dueAfter(j, [1000, '2025-06-01'], [1000, '2025-12-01'])).toBeNull()
  })

  it('is the date itself for goals and debts, and null where there is none', () => {
    expect(nextDue(...only(job('trip', { kind: 'goal', dueDate: '2026-04-26' })), TODAY)).toBe('2026-04-26')
    expect(nextDue(...only(job('debt', { kind: 'debt', dueDate: '2026-04-26' })), TODAY)).toBe('2026-04-26')
    expect(nextDue(...only(rent({ dueDate: null })), TODAY)).toBeNull()
    expect(nextDue(...only(job('food', { dueDate: '2026-04-26' })), TODAY)).toBeNull()
  })
})

describe('billStatus', () => {
  type Payment = [dollars: number, date: string]
  const status = (j: Job, ...payments: Payment[]) =>
    billStatus(...only(j, { txns: payments.map(([dollars, date]) => pay(j.id, dollars, date)) }))
  /** The bill as saved just before its amount changes. */
  const changedTo = (dollars: number, j: Job, ...payments: Payment[]): Job => ({
    ...j,
    target: usd(dollars),
    paidThrough: status(j, ...payments).lastSettled,
  })

  it('reports what was paid toward the next due date, and the last one settled', () => {
    expect(status(rent())).toEqual({ nextDue: '2026-01-01', paidToward: 0, lastSettled: null })
    expect(status(rent(), [1000, '2025-12-20'])).toEqual({ nextDue: '2026-01-01', paidToward: usd(1000), lastSettled: null })
    expect(status(rent(), [1000, '2025-12-20'], [1000, '2025-12-29'], [500, '2026-01-20'])).toEqual({
      nextDue: '2026-02-01',
      paidToward: usd(500),
      lastSettled: '2026-01-01',
    })
  })

  it('a bank row that arrives after the bill was marked paid settles nothing more', () => {
    const marked = rent({ paidThrough: '2026-01-01' })
    expect(status(marked, [2000, '2026-01-03'])).toEqual({ nextDue: '2026-02-01', paidToward: 0, lastSettled: '2026-01-01' })
  })

  it('the last part of a bill does not count toward the next one', () => {
    expect(status(rent(), [1800, '2026-01-01'], [200, '2026-01-05'])).toMatchObject({ nextDue: '2026-02-01', paidToward: 0 })
  })

  it('two payments on one day give the same answer before and after saving', () => {
    const paid: Payment[] = [[2000, '2025-12-29'], [1000, '2025-12-29']]
    const expected = { nextDue: '2026-02-01', paidToward: 0, lastSettled: '2026-01-01' }
    expect(status(rent(), ...paid)).toEqual(expected)
    expect(status(rent({ paidThrough: '2026-01-01' }), ...paid)).toEqual(expected)
  })

  it('a due date is due again once the payment behind it is deleted', () => {
    expect(status(rent(), [2000, '2026-01-01'], [2000, '2026-02-01']).nextDue).toBe('2026-03-01')
    expect(status(rent(), [2000, '2026-01-01'])).toMatchObject({ nextDue: '2026-02-01', lastSettled: '2026-01-01' })
    expect(status(rent())).toMatchObject({ nextDue: '2026-01-01', lastSettled: null })
  })

  it('a payment early for the next date counts toward it once this one is settled', () => {
    const paid: Payment[] = [[2000, '2026-01-01'], [2000, '2026-01-25']]
    expect(status(rent(), ...paid)).toMatchObject({ nextDue: '2026-03-01', lastSettled: '2026-02-01' })
  })

  it('a late payment goes to the earliest unpaid date, and settles only that one', () => {
    expect(status(rent(), [4000, '2026-02-01'])).toMatchObject({ nextDue: '2026-02-01', paidToward: 0 })
  })

  describe('a payment well above what an earlier date still needs', () => {
    const electric = rent({ target: usd(120) })
    const monthly = (...amounts: number[]): Payment[] => amounts.map((dollars, i) => [dollars, `2026-0${i + 1}-01`])

    it('closes a low month instead of slipping every later one back', () => {
      expect(status(electric, ...monthly(120, 104, 118, 121, 119))).toEqual({
        nextDue: '2026-06-01',
        paidToward: 0,
        lastSettled: '2026-05-01',
      })
      expect(status(electric, ...monthly(120, 104, 100, 118))).toMatchObject({ nextDue: '2026-05-01', paidToward: 0 })
    })

    it('leaves a low month open until then', () => {
      expect(status(electric, ...monthly(120, 104))).toMatchObject({ nextDue: '2026-02-01', paidToward: usd(104) })
    })

    it('is not the second half of a bill paid in two parts', () => {
      const january = { nextDue: '2026-02-01', paidToward: 0, lastSettled: '2026-01-01' }
      expect(status(rent(), [1000, '2026-01-01'], [1000, '2026-01-20'])).toEqual(january)
      expect(status(rent(), [1000, '2026-01-01'], [1050, '2026-01-20'])).toEqual(january)
      expect(status(rent(), [1500, '2026-01-01'], [750, '2026-01-20'])).toEqual(january)
      expect(status(rent(), [1500, '2026-01-01'], [750.01, '2026-01-20'])).toEqual({ ...january, paidToward: usd(750.01) })
    })

    it('does not hide a month that was less than three quarters paid', () => {
      const afterJanuary = (dollars: number) => status(rent(), [dollars, '2026-01-01'], [2000, '2026-02-01']).nextDue
      expect([800, 1000, 1499.99].map(afterJanuary)).toEqual(['2026-02-01', '2026-02-01', '2026-02-01'])
      expect(afterJanuary(1500)).toBe('2026-03-01')
    })
  })

  describe('a returned payment', () => {
    const february = rent({ target: usd(1500), dueDate: '2026-02-01' })

    it('no longer counts', () => {
      expect(status(february, [1500, '2026-02-01'], [-1500, '2026-02-04'])).toEqual({
        nextDue: '2026-02-01',
        paidToward: 0,
        lastSettled: null,
      })
      expect(status(february, [1500, '2026-02-01'], [-1500, '2026-02-04'], [1500, '2026-02-07']).nextDue).toBe('2026-03-01')
      expect(status(february, [1500, '2026-02-01'], [-1500, '2026-02-01']).nextDue).toBe('2026-02-01')
    })

    it('is the latest one of exactly that amount, up to that day', () => {
      const two: Payment[] = [[1500, '2026-02-01'], [1500, '2026-03-01']]
      expect(status(february, ...two, [-1500, '2026-03-03'])).toMatchObject({ nextDue: '2026-03-01', paidToward: 0 })
      expect(status(february, ...two, [-1500, '2026-02-20'])).toMatchObject({ nextDue: '2026-03-01', paidToward: 0 })
      expect(status(february, ...two, [-1500, '2026-01-31']).nextDue).toBe('2026-04-01')
      expect(status(february, ...two, [-1499, '2026-03-03']).nextDue).toBe('2026-04-01')
    })
  })

  it('a rent increase after twelve paid months leaves them paid', () => {
    const paid = Array.from({ length: 12 }, (_, i): Payment => [2000, `2026-${String(i + 1).padStart(2, '0')}-01`])
    const raised = changedTo(2300, rent(), ...paid)
    expect(status(raised, ...paid)).toEqual({ nextDue: '2027-01-01', paidToward: 0, lastSettled: '2026-12-01' })
  })

  it('a half payment made before the amount changed still counts', () => {
    const paid: Payment[] = [[2000, '2026-01-01'], [1000, '2026-01-20']]
    expect(status(changedTo(2300, rent(), ...paid), ...paid)).toMatchObject({ nextDue: '2026-02-01', paidToward: usd(1000) })
    const first: Payment = [1000, '2025-12-20']
    expect(status(changedTo(2300, rent(), first), first)).toMatchObject({ nextDue: '2026-01-01', paidToward: usd(1000) })
  })

  it('a bill marked paid moves on, and what was paid before does not count again', () => {
    const electric = rent({ target: usd(150), paidThrough: '2026-01-01' })
    expect(status(electric, [120, '2026-01-01'])).toMatchObject({ nextDue: '2026-02-01', paidToward: 0 })
    expect(status(electric, [120, '2026-01-01'], [150, '2026-02-01'])).toEqual({
      nextDue: '2026-03-01',
      paidToward: 0,
      lastSettled: '2026-02-01',
    })
  })

  it('a due day of 31 survives being marked paid in February', () => {
    const j = rent({ dueDate: '2026-01-31', paidThrough: '2026-02-28' })
    expect(status(j)).toMatchObject({ nextDue: '2026-03-31', lastSettled: '2026-02-28' })
    expect(status(j, [2000, '2026-03-31'])).toMatchObject({ nextDue: '2026-04-30', lastSettled: '2026-03-31' })
  })

  it('a settled one-off has no next date, even if its amount goes up', () => {
    const j = rent({ repeat: null })
    const done = { nextDue: null, paidToward: 0, lastSettled: '2026-01-01' }
    expect(status(j, [2000, '2025-06-20'])).toEqual(done)
    expect(status(changedTo(3000, j, [2000, '2025-06-20']), [2000, '2025-06-20'])).toEqual(done)
    expect(status(j, [500, '2025-06-20'])).toEqual({ nextDue: '2026-01-01', paidToward: usd(500), lastSettled: null })
  })

  it('has nothing to say about other kinds of job, or a bill with no date', () => {
    const none = { nextDue: null, paidToward: 0, lastSettled: null }
    expect(status(job('trip', { kind: 'goal', dueDate: '2026-04-26' }))).toEqual(none)
    expect(status(rent({ dueDate: null }), [5, '2026-01-01'])).toEqual(none)
  })
})

describe('shortfall', () => {
  const short = (j: Job, over: Partial<Ledger> = {}, today = TODAY): Cents => shortfall(...only(j, over), today)

  it('is zero for an archived job, or one with no amount', () => {
    expect(short(rent({ archived: true }))).toBe(0)
    expect(short(rent({ target: null }))).toBe(0)
    expect(short(job('food'))).toBe(0)
    expect(short(job('trip', { kind: 'goal' }))).toBe(0)
    expect(short(job('debt', { kind: 'debt' }))).toBe(0)
  })

  it('a bill needs what its job does not hold yet', () => {
    expect(short(rent())).toBe(usd(2000))
    expect(short(rent(), { assignments: [put('rent', 1800, '2025-12-02')] })).toBe(usd(200))
    expect(short(rent(), { assignments: [put('rent', 2500, '2025-12-02')] })).toBe(0)
    expect(short(rent(), { txns: [pay('rent', 50, '2025-11-01')] })).toBe(usd(2000))
  })

  it('a half-paid bill needs only the other half', () => {
    const half = { assignments: [put('rent', 1000, '2025-12-02')], txns: [pay('rent', 1000, '2025-12-20')] }
    expect(short(rent(), half)).toBe(usd(1000))
    expect(short(rent(), { ...half, assignments: [put('rent', 1300, '2025-12-02')] })).toBe(usd(700))
  })

  it('needs the rest of the new amount after a part payment', () => {
    const raised = rent({ target: usd(2300), paidThrough: '2026-01-01' })
    const paid = {
      assignments: [put('rent', 3000, '2025-12-02')],
      txns: [pay('rent', 2000, '2026-01-01'), pay('rent', 1000, '2026-01-20')],
    }
    expect(short(raised, paid, '2026-01-21')).toBe(usd(1300))
  })

  it('a bill marked paid needs next month in full, less what its job still holds', () => {
    const electric = rent({ target: usd(150), paidThrough: '2026-01-01' })
    const paid = { assignments: [put('rent', 150, '2025-12-20')], txns: [pay('rent', 120, '2026-01-01')] }
    expect(short(electric, paid, '2026-01-15')).toBe(usd(120))
    expect(short(electric, { ...paid, assignments: [put('rent', 120, '2025-12-20')] }, '2026-01-15')).toBe(usd(150))
  })

  it('a part payment on a yearly bill lowers the share that is spread', () => {
    const insurance = rent({ target: usd(1200), dueDate: '2026-04-26', repeat: 'yearly' })
    const part = { assignments: [put('rent', 400, '2025-11-01')], txns: [pay('rent', 400, '2025-11-20')] }
    expect(short(insurance, part)).toBe(usd(200))
  })

  it('a settled one-off bill needs nothing', () => {
    expect(short(rent({ repeat: null }), { txns: [pay('rent', 2000, '2025-12-20')] })).toBe(0)
  })

  it('a yearly bill is spread until it is 14 days away, then needed in full', () => {
    const insurance = rent({ target: usd(1200), dueDate: '2026-04-26', repeat: 'yearly' })
    expect(short(insurance)).toBe(usd(300))
    expect(short(insurance, {}, '2026-04-11')).toBe(usd(1200))
    expect(short({ ...insurance, dueDate: '2026-05-01' }, {}, '2026-04-16')).toBe(usd(1200))
    expect(short({ ...insurance, dueDate: '2026-06-15' }, {}, '2026-04-16')).toBe(usd(600))
    expect(short({ ...insurance, dueDate: '2026-06-15' }, {}, '2026-06-01')).toBe(usd(1200))
    expect(short(insurance, {}, '2026-05-10')).toBe(usd(1200))
  })

  describe('spending with a monthly target', () => {
    const groceries = job('groceries', { target: usd(400) })

    it('is not refilled in the month it was filled and spent', () => {
      const filled = { assignments: [put('groceries', 400, '2025-12-01')], txns: [pay('groceries', 400, '2025-12-20')] }
      expect(short(groceries, filled)).toBe(0)
      expect(short(groceries, filled, '2026-01-01')).toBe(usd(400))
    })

    it('counts what was carried in', () => {
      expect(short(groceries, { assignments: [put('groceries', 60, '2025-11-30')] })).toBe(usd(340))
    })

    it("needs last month's overspending covered on top", () => {
      const overspent = { txns: [pay('groceries', 38, '2025-11-30')] }
      expect(short(groceries, overspent)).toBe(usd(438))
      expect(short(groceries, { ...overspent, assignments: [put('groceries', 38, '2025-12-01')] })).toBe(usd(400))
    })

    it('counts money moved out again this month', () => {
      const back = { ...assign('groceries', null, usd(100)), date: '2025-12-10' }
      expect(short(groceries, { assignments: [put('groceries', 400, '2025-12-01'), back] })).toBe(usd(100))
    })
  })

  describe('goals', () => {
    const trip = job('trip', { kind: 'goal', target: usd(1200), dueDate: '2026-04-26' })

    it('with a date: an even share each month, less what was assigned this month', () => {
      expect(short(trip)).toBe(usd(300))
      expect(short(trip, { assignments: [put('trip', 100, '2025-12-05')] })).toBe(usd(200))
      expect(short(trip, { assignments: [put('trip', 300, '2025-12-05')] })).toBe(0)
      expect(short(trip, { assignments: [put('trip', 300, '2025-12-05')] }, '2026-01-05')).toBe(usd(300))
    })

    it('rounds the share up to a whole cent, and never asks for more than is left', () => {
      const three = { ...trip, target: usd(100), dueDate: '2026-03-01' }
      expect(short(three)).toBe(3334)
      // The share alone would be (1200 - 1190) / 4 + 50 = 52.50.
      const pulled = { ...assign('trip', null, usd(50)), date: '2025-12-10' }
      expect(short(trip, { assignments: [put('trip', 1190, '2025-11-01'), pulled] })).toBe(5250)
      // Ahead of target when the month began, then 60 taken out: only the last 10 is missing.
      const taken = { ...assign('trip', null, usd(60)), date: '2025-12-10' }
      expect(short(trip, { assignments: [put('trip', 1250, '2025-11-01'), taken] })).toBe(usd(10))
    })

    it('needs everything left in the last month or once the date has passed', () => {
      expect(short(trip, {}, '2026-04-02')).toBe(usd(1200))
      expect(short(trip, {}, '2026-06-02')).toBe(usd(1200))
    })

    it('with a date: buying from it does not raise what it asks for', () => {
      const saved = { assignments: [put('trip', 720, '2025-11-01')] }
      const bought = { ...saved, txns: [pay('trip', 400, '2025-12-10')] }
      expect(short(trip, saved)).toBe(usd(120))
      expect(short(trip, bought)).toBe(usd(120))
      expect(short(trip, { ...bought, txns: [...bought.txns, pay('trip', -100, '2025-12-12')] })).toBe(usd(120))
    })

    it('with a date: asks for nothing once all of it was saved and spent', () => {
      const done = { assignments: [put('trip', 1200, '2025-11-01')], txns: [pay('trip', 1200, '2025-12-10')] }
      expect(short(trip, done)).toBe(0)
      expect(short(trip, done, '2026-06-01')).toBe(0)
    })

    it('with a date: money paid straight into it counts as saved', () => {
      expect(short(trip, { txns: [pay('trip', -200, '2025-11-10')] })).toBe(usd(250))
    })

    it('without a date: spending from it is filled up again', () => {
      const spent = { assignments: [put('trip', 1200, '2025-11-01')], txns: [pay('trip', 200, '2025-12-10')] }
      expect(short({ ...trip, dueDate: null }, spent)).toBe(usd(200))
    })

    it('without a date: everything left', () => {
      const fund = { ...trip, dueDate: null }
      expect(short(fund, { assignments: [put('trip', 800, '2025-11-01')] })).toBe(usd(400))
      expect(short(fund, { assignments: [put('trip', 1300, '2025-11-01')] })).toBe(0)
    })
  })

  describe('debts', () => {
    const visa = account('visa', 'card', usd(-1500), usd(1200))
    const loan = account('loan', 'loan', usd(-900))
    const debt = job('debt', { kind: 'debt', accountId: 'visa', target: usd(1) })
    const accounts = [cash, visa, loan]

    it('without a date: the carried debt of a card, or what is owed on a loan', () => {
      expect(short(debt, { accounts })).toBe(usd(1200))
      expect(short(debt, { accounts, assignments: [put('debt', 200, '2025-12-05')] })).toBe(usd(1000))
      expect(short({ ...debt, accountId: 'loan', target: null }, { accounts })).toBe(usd(900))
      expect(short(debt, { accounts: [cash, account('visa', 'card', usd(50))] })).toBe(0)
      expect(short({ ...debt, accountId: 'loan' }, { accounts: [cash, account('loan', 'loan', usd(50))] })).toBe(0)
    })

    it('with a date: spread over the months left', () => {
      expect(short({ ...debt, dueDate: '2026-04-26' }, { accounts })).toBe(usd(300))
    })
  })
})

describe('nextMonthShortfall', () => {
  const groceries = job('groceries', { target: usd(500) })
  const ahead = (j: Job, over: Partial<Ledger>, today: string) => nextMonthShortfall(...only(j, over), today)

  it('is what the job lacks for next month, from 14 days before it starts', () => {
    const left = { assignments: [put('groceries', 20, '2026-01-02')] }
    expect(ahead(groceries, left, '2026-01-30')).toBe(usd(480))
    expect(ahead(groceries, left, '2026-01-18')).toBe(usd(480))
    expect(ahead(groceries, left, '2026-01-17')).toBe(0)
    expect(ahead(groceries, left, '2025-12-31')).toBe(usd(480))
  })

  it('is never negative, and overspending does not add to it', () => {
    expect(ahead(groceries, { assignments: [put('groceries', 600, '2026-01-02')] }, '2026-01-30')).toBe(0)
    expect(ahead(groceries, { txns: [pay('groceries', 50, '2026-01-02')] }, '2026-01-30')).toBe(usd(500))
  })

  it('is only for spending jobs in use that have a target', () => {
    expect(ahead({ ...groceries, archived: true }, {}, '2026-01-30')).toBe(0)
    expect(ahead({ ...groceries, target: null }, {}, '2026-01-30')).toBe(0)
    expect(ahead(rent(), {}, '2026-01-30')).toBe(0)
    expect(ahead({ ...groceries, kind: 'goal' }, {}, '2026-01-30')).toBe(0)
  })
})

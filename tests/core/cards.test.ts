import { describe, expect, it } from 'vitest'
import { balanceTransferPortion, carriedDebtRepair, splitCardCredit } from '../../core/src/cards.js'
import { accountBalance, carriedDebt, jobAvailable, summary } from '../../core/src/ledger.js'
import { account, assign, job, jobTxn, ledger, repaired, transfer, txn, usd, withAssignments, withTxns } from './build.js'

describe('splitCardCredit', () => {
  it.each([
    ['new charges first, then carried debt', [35000, 35000, 15000], [20000, 15000, 0]],
    ['a small payment only touches new charges', [5000, 35000, 15000], [5000, 0, 0]],
    ['nothing new: all of it reduces carried debt', [10000, 500000, 500000], [0, 10000, 0]],
    ['paying more than is owed', [40000, 35000, 15000], [20000, 15000, 5000]],
    ['card already in credit', [3000, -1000, 0], [0, 0, 3000]],
    ['carried debt can never exceed what is owed', [10000, 5000, 8000], [0, 5000, 5000]],
    ['zero', [0, 35000, 15000], [0, 0, 0]],
  ])('%s', (_name, [credit, owed, carried], [newPart, debtPart, overpaid]) => {
    expect(splitCardCredit(credit!, owed!, carried!)).toEqual({ newPart, debtPart, overpaid })
  })
})

describe('balanceTransferPortion', () => {
  it('moves carried debt first and never more than there is', () => {
    expect(balanceTransferPortion(200000, 500000)).toBe(200000)
    expect(balanceTransferPortion(200000, 50000)).toBe(50000)
    expect(balanceTransferPortion(200000, 0)).toBe(0)
  })
})

describe('card balances at setup', () => {
  it('paying it all now: counts at once, and paying changes nothing', () => {
    const start = ledger({ accounts: [account('checking', 'checking', usd(3000)), account('visa', 'card', usd(-2000))] })
    expect(summary(start).noJobYet).toBe(usd(1000))

    const paid = withTxns(start, ...transfer('checking', 'visa', usd(2000)))
    expect(summary(paid).noJobYet).toBe(usd(1000))
    expect(accountBalance(paid, 'visa')).toBe(0)
  })

  it('paying it over time: left out until money is assigned to the debt job', () => {
    const start = ledger({
      accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-5000), usd(5000))],
      jobs: [job('visa-debt', { kind: 'debt', accountId: 'visa' })],
    })
    expect(summary(start).noJobYet).toBe(usd(1000))
    expect(carriedDebt(start, 'visa')).toBe(usd(5000))

    const assigned = withAssignments(start, assign(null, 'visa-debt', usd(150)))
    expect(summary(assigned).noJobYet).toBe(usd(850))

    const paid = withTxns(
      assigned,
      ...transfer('checking', 'visa', usd(150), {
        toDebtPortion: usd(150),
        fromSplits: [{ jobId: 'visa-debt', amount: usd(-150) }],
      }),
    )
    expect(summary(paid).noJobYet).toBe(usd(850))
    expect(carriedDebt(paid, 'visa')).toBe(usd(4850))
    expect(jobAvailable(paid, 'visa-debt')).toBe(0)

    const refunded = withTxns(paid, txn('visa', usd(100), { debtPortion: usd(100) }))
    expect(summary(refunded).noJobYet).toBe(usd(850))
    expect(carriedDebt(refunded, 'visa')).toBe(usd(4750))
  })

  it('a payment that covers new charges and then carried debt', () => {
    const start = ledger({
      accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-150), usd(150))],
      jobs: [job('dining'), job('visa-debt', { kind: 'debt', accountId: 'visa' })],
      assignments: [assign(null, 'dining', usd(200)), assign(null, 'visa-debt', usd(150))],
      txns: [jobTxn('visa', 'dining', usd(-200))],
    })
    expect(summary(start).noJobYet).toBe(usd(650))
    expect(summary(start).cardNew).toBe(usd(200))

    const paid = withTxns(
      start,
      ...transfer('checking', 'visa', usd(350), {
        toDebtPortion: usd(150),
        fromSplits: [
          { jobId: 'visa-debt', amount: usd(-150) },
          { jobId: null, amount: usd(-200) },
        ],
      }),
    )
    expect(summary(paid)).toMatchObject({ noJobYet: usd(650), cardNew: 0, cash: usd(650) })
    expect(carriedDebt(paid, 'visa')).toBe(0)
  })
})

describe('refunds and transfers between cards', () => {
  it('a card refund within new charges goes back to its job', () => {
    const l = ledger({
      accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', 0)],
      jobs: [job('dining')],
      assignments: [assign(null, 'dining', usd(100))],
      txns: [jobTxn('visa', 'dining', usd(-30)), jobTxn('visa', 'dining', usd(10))],
    })
    expect(jobAvailable(l, 'dining')).toBe(usd(80))
    expect(summary(l).noJobYet).toBe(usd(900))
  })

  it('moving 2000 of carried debt from card A to card B changes no free money', () => {
    const start = ledger({
      accounts: [
        account('checking', 'checking', usd(1000)),
        account('a', 'card', usd(-5000), usd(5000)),
        account('b', 'card', usd(-100), 0),
      ],
    })
    expect(summary(start).noJobYet).toBe(usd(900))
    const portion = balanceTransferPortion(usd(2000), carriedDebt(start, 'a'))
    const moved = withTxns(start, ...transfer('b', 'a', usd(2000), { fromDebtPortion: -portion, toDebtPortion: portion }))
    expect(summary(moved)).toEqual(summary(start))
    expect(carriedDebt(moved, 'a')).toBe(usd(3000))
    expect(carriedDebt(moved, 'b')).toBe(usd(2000))
  })

  it('moving more than the carried debt takes the new charges along too', () => {
    const start = ledger({
      accounts: [
        account('checking', 'checking', usd(1000)),
        account('a', 'card', usd(-300), usd(200)),
        account('b', 'card', 0),
      ],
    })
    const portion = balanceTransferPortion(usd(300), carriedDebt(start, 'a'))
    const moved = withTxns(start, ...transfer('b', 'a', usd(300), { fromDebtPortion: -portion, toDebtPortion: portion }))
    expect(summary(moved)).toEqual(summary(start))
    expect(carriedDebt(moved, 'b')).toBe(usd(200))
  })
})

describe('deleting a card purchase that was already paid for', () => {
  it('leaves a card credit when nothing was carried', () => {
    const start = ledger({ accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', 0)] })
    const paid = withTxns(start, jobTxn('visa', null, usd(-30)), ...transfer('checking', 'visa', usd(30)))
    expect(summary(paid).noJobYet).toBe(usd(970))

    const deleted = { ...paid, txns: paid.txns.slice(1) }
    expect(accountBalance(deleted, 'visa')).toBe(usd(30))
    expect(summary(deleted).noJobYet).toBe(usd(1000))
  })

  it('never calls carried debt free money', () => {
    const start = ledger({
      accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-500), usd(500))],
    })
    const paid = withTxns(start, jobTxn('visa', null, usd(-30)), ...transfer('checking', 'visa', usd(30)))
    const deleted = { ...paid, txns: paid.txns.slice(1) }
    expect(accountBalance(deleted, 'visa')).toBe(usd(-470))
    expect(carriedDebt(deleted, 'visa')).toBe(usd(470))
    expect(summary(deleted).noJobYet).toBe(usd(970))
  })
})

describe('carriedDebtRepair', () => {
  const start = ledger({
    accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-500), usd(500))],
    jobs: [job('dining')],
    assignments: [assign(null, 'dining', usd(100))],
  })
  const pay = (amount: number, date: string, createdAt = `${date}T12:00:00Z`) =>
    transfer('checking', 'visa', usd(amount)).map((t) => ({ ...t, date, createdAt }))

  it('stops the next purchase from raising free money after a paid-for charge is deleted', () => {
    // The 30 charge is already gone; its payment remains.
    const deleted = withTxns(start, ...pay(30, '2026-01-05'))
    const fixed = repaired(deleted, 'visa')
    expect(summary(fixed).noJobYet).toBe(usd(870))
    expect(carriedDebt(fixed, 'visa')).toBe(usd(470))

    const bought = withTxns(fixed, jobTxn('visa', 'dining', usd(-30), { date: '2026-01-06' }))
    expect(summary(bought).noJobYet).toBe(usd(870))
    expect(carriedDebt(bought, 'visa')).toBe(usd(470))
  })

  it('spreads the excess over payments, latest first, each up to its own amount', () => {
    const early = pay(50, '2026-01-05', '2026-01-09T12:00:00Z')
    const late = pay(20, '2026-01-06')
    const sameDayLater = pay(10, '2026-01-06', '2026-01-06T13:00:00Z')
    // 80 paid against a charge since lowered to 35, so 45 of it was really debt repayment.
    const l = withTxns(start, ...sameDayLater, ...early, ...late, jobTxn('visa', 'dining', usd(-35)))
    expect(carriedDebtRepair(l, 'visa')).toEqual([
      { txnId: sameDayLater[1]!.id, debtPortion: usd(10) },
      { txnId: late[1]!.id, debtPortion: usd(20) },
      { txnId: early[1]!.id, debtPortion: usd(15) },
    ])
    const fixed = repaired(l, 'visa')
    expect(summary(fixed)).toEqual(summary(l))
    expect(carriedDebtRepair(fixed, 'visa')).toEqual([])
  })

  it('adds to what a payment already put towards debt, and skips one that is full', () => {
    const full = txn('visa', usd(40), { date: '2026-01-07', debtPortion: usd(40) })
    const partial = txn('visa', usd(30), { date: '2026-01-06', debtPortion: usd(10) })
    const l = withTxns(start, full, partial, jobTxn('visa', 'dining', usd(-5)))
    expect(carriedDebtRepair(l, 'visa')).toEqual([{ txnId: partial.id, debtPortion: usd(25) }])
  })

  it('ignores uncounted rows and other accounts', () => {
    const [cashRow, cardRow] = pay(30, '2026-01-05')
    const history = txn('visa', usd(30), { date: '2026-01-08', counted: false })
    const l = withTxns(start, cashRow!, cardRow!, history, txn('checking', usd(30), { date: '2026-01-08' }))
    expect(carriedDebtRepair(l, 'visa')).toEqual([{ txnId: cardRow!.id, debtPortion: usd(30) }])
  })

  it('uses up a credit the card had at setup when debt is moved onto it', () => {
    const before = ledger({
      accounts: [
        account('checking', 'checking', usd(1000)),
        account('visa', 'card', usd(-300), usd(300)),
        account('amex', 'card', usd(50)),
      ],
      jobs: [job('dining')],
      assignments: [assign(null, 'dining', usd(100))],
    })
    const rows = transfer('amex', 'visa', usd(300), { fromDebtPortion: usd(-300), toDebtPortion: usd(300) })
    const moved = withTxns(before, ...rows)
    expect(carriedDebtRepair(moved, 'amex')).toEqual([{ txnId: rows[0]!.id, debtPortion: usd(-250) }])

    const fixed = repaired(moved, 'amex')
    expect(summary(fixed).noJobYet).toBe(usd(900))
    const bought = withTxns(fixed, jobTxn('amex', 'dining', usd(-50)))
    expect(summary(bought).noJobYet).toBe(usd(900))
    expect(carriedDebt(bought, 'amex')).toBe(usd(250))
  })

  it('fills payments first, then lowers transfers in, latest first and never past zero', () => {
    const moveIn = (amount: number, date: string) => txn('amex', usd(-amount), { date, debtPortion: usd(-amount) })
    const early = moveIn(100, '2026-01-03')
    const late = moveIn(20, '2026-01-04')
    const payment = txn('amex', usd(10), { date: '2026-01-02' })
    const l = ledger({ accounts: [account('amex', 'card', usd(50))], txns: [early, late, payment] })
    // Owed 60 with 120 recorded as carried: 60 too much.
    expect(carriedDebtRepair(l, 'amex')).toEqual([
      { txnId: payment.id, debtPortion: usd(10) },
      { txnId: late.id, debtPortion: 0 },
      { txnId: early.id, debtPortion: usd(-70) },
    ])
    expect(carriedDebtRepair(repaired(l, 'amex'), 'amex')).toEqual([])
  })

  it('leaves splits alone when there is no excess', () => {
    expect(carriedDebtRepair(start, 'visa')).toEqual([])
    const paidFor = withTxns(start, jobTxn('visa', 'dining', usd(-30)), ...pay(30, '2026-01-05'))
    expect(carriedDebtRepair(paidFor, 'visa')).toEqual([])
    // The user chose to count the whole payment as debt, leaving the charge still to pay.
    const edited = withTxns(start, jobTxn('visa', 'dining', usd(-30)), txn('visa', usd(30), { debtPortion: usd(30) }))
    expect(carriedDebtRepair(edited, 'visa')).toEqual([])
  })
})

import { randomUUID } from 'node:crypto'
import * as fc from 'fast-check'
import { beforeAll, describe, expect, it } from 'vitest'
import { addDays } from '../../core/src/dates.js'
import { accountBalance, availableIn, canAssign, carriedDebt, jobAvailable, summary } from '../../core/src/ledger.js'
import { payNeeded, type Promise_ } from '../../core/src/promises.js'
import type { Cents, Ledger } from '../../core/src/types.js'
import { loadLedger } from '../../data/loadLedger.js'
import { assignMoney } from '../../data/writes.js'
import { addAccount, addJob, addTransfer, addTxn, assign, DAY, freeMoney, insert, seed, START, TODAY } from './fixtures.js'
import { createDb, type Caller, type Row, type Sql, type TestDb } from './harness.js'

let db: TestDb
beforeAll(async () => {
  db = await createDb()
}, 60_000)

const cents = fc.integer({ min: 1, max: 60_000 })
const pick = fc.nat({ max: 1000 })
/** Below zero is a card in credit, which has no debt to pay over time. */
const cardArb = fc.record({ now: fc.integer({ min: -30_000, max: 40_000 }), later: fc.integer({ min: 0, max: 80_000 }) })
const stepArb = fc.record({
  type: fc.constantFrom(
    'income', 'purchase', 'purchase', 'cardPurchase', 'cardPurchase', 'refund', 'payCard', 'payCard', 'moveDebt', 'moveCash',
    'invest', 'investByCard', 'snapshot', 'assign', 'assign', 'assign', 'assign', 'assign', 'unassign', 'unassign', 'archiveJob',
  ),
  /** Days after the start date, so entries are often backdated and some are history. */
  day: fc.integer({ min: -2, max: 6 }),
  amount: cents,
  part: cents,
  a: pick,
  b: pick,
  flag: fc.boolean(),
})
type Step = typeof stepArb extends fc.Arbitrary<infer T> ? T : never
const worldArb = fc.record({
  checking: fc.integer({ min: 0, max: 200_000 }),
  savings: fc.integer({ min: 0, max: 100_000 }),
  cards: fc.tuple(cardArb, cardArb),
  steps: fc.array(stepArb, { minLength: 5, maxLength: 25 }),
})
type World = typeof worldArb extends fc.Arbitrary<infer T> ? T : never

interface Ids {
  cash: string[]
  cards: string[]
  fund: string
  jobs: string[]
  debtJobs: string[]
}

async function start(sql: Sql, world: World): Promise<Ids> {
  const id = async (row: Promise<Row>) => (await row).id as string
  const cards: string[] = []
  const debtJobs: string[] = []
  for (const { now, later } of world.cards) {
    const debt = now < 0 ? 0 : later
    const card = await id(addAccount(sql, 'card', -(now + debt), { start_carried_debt: debt }))
    cards.push(card)
    debtJobs.push(await id(addJob(sql, 'Card debt', { kind: 'debt', account_id: card })))
  }
  return {
    cards,
    debtJobs,
    cash: [await id(addAccount(sql, 'checking', world.checking)), await id(addAccount(sql, 'savings', world.savings))],
    fund: await id(addAccount(sql, 'investment', 10_000)),
    jobs: [await id(addJob(sql, 'Rent')), await id(addJob(sql, 'Dining'))],
  }
}

/** Writes one entry, with debt portions and splits anywhere the rules allow, not only where the app would put them. */
async function write(sql: Sql, ids: Ids, s: Step): Promise<void> {
  const row = { date: addDays(START, s.day), counted: s.flag }
  const cash = ids.cash[s.a % 2]!
  const card = s.a % 2
  const job = [...ids.jobs, null][s.b % 3]!
  const debt = Math.min(s.part, s.amount)
  switch (s.type) {
    case 'income':
      return void (await addTxn(sql, cash, s.amount, row, [[s.flag ? job : null, s.amount]]))
    case 'purchase':
      return void (await addTxn(sql, cash, -s.amount, row, [[job, -s.amount]]))
    case 'cardPurchase':
      return void (await addTxn(sql, ids.cards[card]!, -s.amount - s.part, row, [[job, -s.amount], [ids.jobs[0]!, -s.part]]))
    case 'refund': {
      const parts: [string | null, Cents][] = [[job, s.amount - debt], [null, debt]]
      return void (await addTxn(sql, ids.cards[card]!, s.amount, { ...row, debt_portion: debt }, parts))
    }
    case 'payCard': {
      const splits: [string | null, Cents][] = [[ids.debtJobs[card]!, -debt], [null, debt - s.amount]]
      return void (await addTransfer(sql, cash, ids.cards[card]!, s.amount, { out: row, in: { ...row, debt_portion: debt }, splits }))
    }
    case 'moveDebt':
      return void (await addTransfer(sql, ids.cards[1 - card]!, ids.cards[card]!, s.amount, {
        out: { ...row, debt_portion: -debt },
        in: { ...row, debt_portion: s.flag ? debt : s.b % (s.amount + 1) },
      }))
    case 'moveCash':
      return void (await addTransfer(sql, ids.cash[card]!, ids.cash[1 - card]!, s.amount, { out: row, in: row }))
    case 'invest':
    case 'investByCard':
      return void (await addTransfer(sql, s.type === 'invest' ? cash : ids.cards[card]!, ids.fund, s.amount, {
        out: row,
        in: row,
        splits: [[job, -s.amount]],
      }))
    case 'snapshot':
      return void (await insert(sql, 'balance_snapshots', { account_id: ids.fund, date: row.date, balance: s.amount }))
    case 'archiveJob':
      return void (await sql('update jobs set archived = true where id = $1', [ids.jobs[s.a % 2]]))
  }
}

const asked = { yes: 0, no: 0, undone: 0 }

/** One step. For an assignment, checks that the database accepts exactly what core accepts. */
async function step(me: Caller, ids: Ids, s: Step): Promise<void> {
  if (s.type === 'unassign') {
    const gone = await db.as(me, (sql) =>
      sql('delete from assignments where id = (select id from assignments order by created_at, id offset $1 limit 1) returning id', [s.a % 3]),
    )
    asked.undone += gone.length
    return
  }
  if (s.type !== 'assign') return void (await db.as(me, (sql) => write(sql, ids, s)))
  const ends = [null, ...ids.jobs, ...ids.debtJobs]
  const [from, to] = [s.flag ? null : ends[s.a % 5]!, ends[s.b % 5]!]
  // Large moves are mostly refused and small ones mostly accepted.
  const amount = s.part % 2 ? s.amount : Math.ceil(s.amount / 30)
  const l = await loadLedger(db.client(me))
  const allowed = canAssign(l, { fromJobId: from, toJobId: to, amount })
  asked[allowed ? 'yes' : 'no']++
  // The figures core works out are the ones the database expects, and a cent either way is refused.
  const seen = { from: availableIn(l, from), to: availableIn(l, to) }
  const tryWith = (figures: typeof seen) =>
    assignMoney(db.client(me), { fromJobId: from, toJobId: to, amount, date: DAY, key: randomUUID(), seen: figures })
  const off = s.part % 3 === 0 ? 1 : -1
  const wrong = s.amount % 2 ? { ...seen, from: seen.from + off } : { ...seen, to: seen.to + off }
  await expect(tryWith(wrong)).rejects.toMatchObject({ code: 'figures_changed' })
  const tried = await tryWith(seen).then(
    () => true,
    (error: { code: string }) => {
      expect(['not_enough_money', 'invalid']).toContain(error.code)
      return false
    },
  )
  expect(tried).toBe(allowed)
}

async function expectSame(me: Caller, l: Ledger): Promise<void> {
  await db.as(me, async (sql) => {
    expect(await freeMoney(sql)).toBe(summary(l).noJobYet)
    const accounts = await sql('select id, kind, private.account_balance(id) as balance, private.carried_debt(id) as carried from accounts')
    expect(accounts).toHaveLength(l.accounts.length)
    for (const a of accounts) {
      expect(a.balance).toBe(accountBalance(l, a.id))
      if (a.kind === 'card') expect(a.carried).toBe(carriedDebt(l, a.id))
    }
    const jobs = await sql('select job_id, available from private.jobs_available()')
    expect(jobs).toHaveLength(l.jobs.length)
    for (const j of jobs) expect(j.available).toBe(jobAvailable(l, j.job_id))
  })
}

describe('the figures worked out in SQL', () => {
  it('match core on 200 random ledgers, and accept the same assignments', async () => {
    await fc.assert(
      fc.asyncProperty(worldArb, async (world) => {
        const me = await db.person()
        const ids = await db.as(me, (sql) => start(sql, world))
        for (const s of world.steps) await step(me, ids, s)
        const l = await loadLedger(db.client(me))
        await expectSame(me, l)

        for (const accountId of ids.cards) {
          const row = { kind: 'pay_debt', account_id: accountId, amount: 500, text: '', made_on: TODAY }
          const made = await db.as(me, async (sql) => {
            const promise = await insert(sql, 'promises', row)
            await sql('delete from promises where id = $1', [promise.id])
            return promise
          })
          expect(made.pay_told).toBe(payNeeded({ kind: 'pay_debt', targetId: accountId, amount: 500 } as Promise_, l))
        }
      }),
      { seed: 20261226, numRuns: 200 },
    )
    // Otherwise the comparison would prove little.
    expect(asked.yes).toBeGreaterThan(100)
    expect(asked.no).toBeGreaterThan(100)
    expect(asked.undone).toBeGreaterThan(50)
  }, 300_000)

  it('leave free money alone when a card pays into a tracked account from a job that has the money', async () => {
    const w = await seed(db)
    const free = async () => {
      const l = await loadLedger(db.client(w.me))
      await expectSame(w.me, l)
      return summary(l).noJobYet
    }
    await db.as(w.me, (sql) => assign(sql, null, w.rent, 20_000))
    const before = await free()
    await db.as(w.me, (sql) => addTransfer(sql, w.amex, w.fund, 20_000, { splits: [[w.rent, -20_000]] }))
    expect(await free()).toBe(before)
    // The same when part of it goes on the card as debt to pay over time: no job pays that part.
    await db.as(w.me, (sql) => assign(sql, null, w.rent, 6_000))
    const again = await free()
    await db.as(w.me, (sql) =>
      addTransfer(sql, w.amex, w.fund, 10_000, { out: { debt_portion: -4_000 }, splits: [[w.rent, -6_000], [null, -4_000]] }),
    )
    expect(await free()).toBe(again)
  })

  it('still match after covering an overspent job is undone', async () => {
    const w = await seed(db)
    await db.as(w.me, async (sql) => {
      await assign(sql, null, w.rent, 100_000)
      await addTxn(sql, w.checking, -3_800, { date: DAY }, [[w.dining, -3_800]])
      const cover = await assign(sql, w.rent, w.dining, 3_800)
      await sql('delete from assignments where id = $1', [cover.id])
    })
    const l = await loadLedger(db.client(w.me))
    expect(summary(l).noJobYet).toBe(-3_800)
    await expectSame(w.me, l)
  })
})

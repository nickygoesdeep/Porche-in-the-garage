import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Cents } from '../../core/src/types.js'
import {
  addAccount, addJob, addTransfer, addTxn, assign, available, DAY, daysAgo, freeMoney, insert, refused, seed, START, TODAY,
  type World,
} from './fixtures.js'
import { createDb, type Row, type Sql, type TestDb } from './harness.js'

// Every rule here is broken by writing straight to the tables, the way any signed-in caller could.

let db: TestDb
let w: World
const mine = <T>(run: (sql: Sql) => Promise<T>) => db.as(w.me, run)

beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  w = await seed(db)
})

describe('splits', () => {
  it.each<[string, Cents, [number | null, Cents][]]>([
    ['none', -100, []],
    ['too little', -100, [[null, -99]]],
    ['too much', -100, [[null, -60], [null, -41]]],
    // Would fill Rent with money that was never assigned to it.
    ['one going the other way', -1, [[1, 1_000_000], [null, -1_000_001]]],
    ['one going the other way on money in', 100, [[1, -50], [null, 150]]],
    ['amounts on a zero row', 0, [[1, 50], [null, -50]]],
  ])('must match the transaction: %s', async (_name, amount, parts) => {
    const splits = parts.map(([job, part]) => [job && w.rent, part] as [string | null, Cents])
    await refused(mine((sql) => addTxn(sql, w.checking, amount, {}, splits)), 'splits_do_not_match')
    // History is held to the same rules.
    await refused(mine((sql) => addTxn(sql, w.checking, amount, { date: '2025-12-01' }, splits)), 'splits_do_not_match')
  })

  it('must still match after a change', async () => {
    const txn = await mine((sql) => addTxn(sql, w.checking, -100, {}, [[w.rent, -60], [null, -40]]))
    await refused(mine((sql) => sql('update transactions set amount = -99 where id = $1', [txn.id])), 'splits_do_not_match')
    await refused(mine((sql) => sql('delete from transaction_splits where job_id = $1', [w.rent])), 'splits_do_not_match')
    await refused(mine((sql) => insert(sql, 'transaction_splits', { transaction_id: txn.id, amount: -1 })), 'splits_do_not_match')
    await mine(async (sql) => {
      await sql('delete from transaction_splits where transaction_id = $1', [txn.id])
      await insert(sql, 'transaction_splits', { transaction_id: txn.id, amount: -100 })
    })
    await mine((sql) => sql('delete from transactions where id = $1', [txn.id]))
    expect(await mine((sql) => sql('select 1 from transaction_splits'))).toEqual([])
  })

  it('can name a job only on an account that feeds the jobs', async () => {
    await refused(mine((sql) => addTxn(sql, w.loan, -100, {}, [[w.rent, -100]])), 'job_not_allowed')
    await mine((sql) => addTxn(sql, w.loan, -100))
  })
})

describe('transfers', () => {
  it('need two rows, two accounts and opposite amounts', async () => {
    const bad = (run: (sql: Sql) => Promise<unknown>) => refused(mine(run), 'invalid_transfer')
    const id = randomUUID()
    await bad((sql) => addTxn(sql, w.checking, -100, { transfer_id: id }))
    await bad((sql) => addTransfer(sql, w.checking, w.checking, 100))
    await bad((sql) => addTransfer(sql, w.checking, w.savings, 100, { inSplits: [[null, 100]] }))
    await bad((sql) => addTransfer(sql, w.checking, w.savings, 0))
    await bad(async (sql) => {
      await addTxn(sql, w.checking, -100, { transfer_id: id })
      await addTxn(sql, w.savings, 99, { transfer_id: id }, [])
    })
    await bad(async (sql) => {
      const made = await addTransfer(sql, w.checking, w.savings, 100)
      await addTxn(sql, w.amex, 100, { transfer_id: made.id }, [])
    })
  })

  it('cannot lose, change or free one half', async () => {
    const { id, out, in: arrived } = await mine((sql) => addTransfer(sql, w.checking, w.savings, 100))
    const bad = (text: string, params: unknown[]) => refused(mine((sql) => sql(text, params)), 'invalid_transfer')
    await bad('delete from transactions where id = $1', [out.id])
    await bad('delete from transactions where id = $1', [arrived.id])
    await bad('update transactions set amount = 90 where id = $1', [arrived.id])
    await bad('update transactions set transfer_id = null where id = $1', [out.id])
    await mine((sql) => sql('delete from transactions where transfer_id = $1', [id]))
  })

  // [from, to, job, job part, card portion out, card portion in]
  type Case = [keyof World, keyof World, keyof World | null, Cents, Cents, Cents]
  it.each<Case>([
    ['checking', 'fund', 'rent', 100, 0, 0],
    ['checking', 'fund', 'rent', 60, 0, 0],
    ['checking', 'loan', 'loanDebt', 100, 0, 0],
    ['amex', 'fund', 'rent', 100, 0, 0],
    ['checking', 'visa', 'visaDebt', 100, 0, 100],
    ['checking', 'visa', 'visaDebt', 40, 0, 60],
    ['checking', 'visa', null, 0, 0, 0],
    ['visa', 'amex', null, 0, -100, 100],
    ['visa', 'amex', null, 0, -30, 0],
    ['fund', 'checking', null, 0, 0, 0],
  ])('%s to %s may name %s', async (from, to, job, part, outDebt, inDebt) => {
    await mine(async (sql) => {
      if (job) await assign(sql, null, w[job] as string, 100)
      await transferOf(sql, [from, to, job, part, outDebt, inDebt])
    })
  })

  it.each<[...Case, string]>([
    ['checking', 'savings', 'rent', 100, 0, 0, 'job_not_allowed'],
    ['visa', 'amex', 'rent', 100, 0, 0, 'job_not_allowed'],
    ['visa', 'checking', 'rent', 100, 0, 0, 'job_not_allowed'],
    ['fund', 'checking', 'rent', 100, 0, 0, 'job_not_allowed'],
    ['loan', 'fund', 'rent', 100, 0, 0, 'job_not_allowed'],
    ['checking', 'visa', 'rent', 100, 0, 100, 'job_not_allowed'],
    ['checking', 'visa', 'amexDebt', 100, 0, 100, 'job_not_allowed'],
    ['checking', 'visa', 'visaDebt', 100, 0, 60, 'job_not_allowed'],
    ['checking', 'visa', 'visaDebt', 100, 0, 0, 'job_not_allowed'],
    // The part added to old debt isn't paid for yet, so no job can have paid it.
    ['amex', 'fund', 'rent', 100, -40, 0, 'job_not_allowed'],
    ['checking', 'savings', null, 0, -100, 0, 'invalid_debt_part'],
    ['checking', 'fund', null, 0, 0, 100, 'invalid_debt_part'],
    ['checking', 'visa', null, 0, 0, 101, 'debt_portion_within_amount'],
    ['checking', 'visa', null, 0, 0, -1, 'debt_portion_within_amount'],
    ['visa', 'amex', null, 0, 1, 0, 'debt_portion_within_amount'],
  ])('%s to %s may not name %s', async (from, to, job, part, outDebt, inDebt, reason) => {
    await refused(mine((sql) => transferOf(sql, [from, to, job, part, outDebt, inDebt])), reason)
  })

  const transferOf = (sql: Sql, [from, to, job, part, outDebt, inDebt]: Case) =>
    addTransfer(sql, w[from] as string, w[to] as string, 100, {
      out: { debt_portion: outDebt },
      in: { debt_portion: inDebt },
      splits: [...(job ? [[w[job] as string, -part] as [string, Cents]] : []), ...(part < 100 ? [[null, part - 100] as [null, Cents]] : [])],
    })
})

describe('debt portions on ordinary rows', () => {
  it('belong only to money into a card, and that part never reaches a job', async () => {
    const bad = (run: (sql: Sql) => Promise<unknown>, reason: string) => refused(mine(run), reason)
    await mine((sql) => addTxn(sql, w.visa, 50, { debt_portion: 30 }, [[w.dining, 20], [null, 30]]))
    await bad((sql) => addTxn(sql, w.visa, 50, { debt_portion: 30 }, [[w.dining, 21], [null, 29]]), 'job_not_allowed')
    await bad((sql) => addTxn(sql, w.visa, -50, { debt_portion: -30 }), 'invalid_debt_part')
    await bad((sql) => addTxn(sql, w.checking, 50, { debt_portion: 30 }), 'invalid_debt_part')
    await bad((sql) => addTxn(sql, w.visa, 50, { debt_portion: 51 }), 'debt_portion_within_amount')
  })
})

describe('accounts', () => {
  it('carry debt only on a card, and no more than is owed', async () => {
    const add = (kind: 'card' | 'loan', balance: Cents, start_carried_debt: Cents) =>
      mine((sql) => addAccount(sql, kind, balance, { start_carried_debt }))
    await add('card', -100, 100)
    await refused(add('card', -100, 101), 'carried_debt_within_owed')
    await refused(add('card', 100, 1), 'carried_debt_within_owed')
    await refused(add('card', -100, -1), 'carried_debt_within_owed')
    await refused(add('loan', -100, 50), 'carried_debt_only_on_cards')
  })

  it('need a zero balance to be archived, and keep it', async () => {
    const archive = (id: string) => mine((sql) => sql('update accounts set archived = true where id = $1', [id]))
    await refused(archive(w.checking), 'balance_not_zero')
    const old = await mine((sql) => addTxn(sql, w.savings, 100, { date: '2025-12-01' }))
    await mine((sql) => addTxn(sql, w.savings, 40))
    await refused(archive(w.savings), 'balance_not_zero')
    const back = await mine((sql) => addTxn(sql, w.savings, -40))
    await archive(w.savings)
    await refused(mine((sql) => addTxn(sql, w.savings, 0)), 'archived')
    await refused(mine((sql) => sql('delete from transactions where id = $1', [back.id])), 'balance_not_zero')
    await refused(mine((sql) => sql('update accounts set start_balance = 5 where id = $1', [w.savings])), 'balance_not_zero')
    await refused(mine((sql) => sql("update accounts set start_date = '2025-11-01' where id = $1", [w.savings])), 'balance_not_zero')
    // History never counted, so it can go.
    await mine((sql) => sql('delete from transactions where id = $1', [old.id]))
    await archive(w.fund)
    await refused(mine((sql) => insert(sql, 'balance_snapshots', { account_id: w.fund, date: DAY, balance: 1 })), 'balance_not_zero')
  })

  it('cannot be deleted while anything points at them', async () => {
    await refused(mine((sql) => sql('delete from accounts where id = $1', [w.visa])), 'foreign key')
    await mine((sql) => sql('delete from accounts where id = $1', [w.savings]))
  })
})

describe('counted', () => {
  const countedOf = (id: string) => mine(async (sql) => (await sql('select counted from transactions where id = $1', [id]))[0]!.counted)

  it('follows the start date, whatever the caller says, except on the day itself', async () => {
    const add = (date: string, counted: boolean) => mine((sql) => addTxn(sql, w.checking, -1, { date, counted }))
    expect((await add('2025-12-31', true)).counted).toBe(false)
    expect((await add('2026-01-02', false)).counted).toBe(true)
    expect((await add(START, false)).counted).toBe(false)
    expect((await add(START, true)).counted).toBe(true)
    const [plain] = await mine((sql) =>
      sql(`with t as (insert into transactions (account_id, date, amount) values ($1, $2, 0) returning *),
           s as (insert into transaction_splits (transaction_id, amount) select id, 0 from t) select counted from t`, [w.checking, START]),
    )
    expect(plain!.counted).toBe(false)
  })

  it('is worked out again when either date changes', async () => {
    const before = await mine((sql) => addTxn(sql, w.checking, -1, { date: '2025-12-20' }))
    const after = await mine((sql) => addTxn(sql, w.checking, -1, { date: '2026-01-10' }))
    await mine((sql) => sql("update accounts set start_date = '2025-12-15' where id = $1", [w.checking]))
    expect(await countedOf(before.id)).toBe(true)
    await mine((sql) => sql("update accounts set start_date = '2026-01-10' where id = $1", [w.checking]))
    expect([await countedOf(before.id), await countedOf(after.id)]).toEqual([false, false])
    await mine((sql) => sql("update transactions set date = '2026-01-11' where id = $1", [before.id]))
    expect(await countedOf(before.id)).toBe(true)
    await mine((sql) => sql("update transactions set date = '2026-01-10' where id = $1", [before.id]))
    expect(await countedOf(before.id)).toBe(false)
  })
})

describe('assignments', () => {
  it('cannot give out more than is free, one at a time or several in one statement', async () => {
    await refused(mine((sql) => assign(sql, null, w.rent, 100_001)), 'not_enough_money')
    await refused(
      mine((sql) => sql(`insert into assignments (to_job_id, amount, date) values ($1, 60000, $3), ($2, 60000, $3)`, [w.rent, w.dining, DAY])),
      'not_enough_money',
    )
    await mine((sql) => assign(sql, null, w.rent, 100_000))
    await refused(mine((sql) => assign(sql, null, w.dining, 1)), 'not_enough_money')
    await refused(mine((sql) => assign(sql, w.dining, w.rent, 1)), 'not_enough_money')
    await mine((sql) => assign(sql, w.rent, w.dining, 30_000))
    expect(await mine(freeMoney)).toBe(0)
  })

  it('may cover an overspent job when nothing is free', async () => {
    await mine(async (sql) => {
      await assign(sql, null, w.rent, 100_000)
      await addTxn(sql, w.checking, -3_800, {}, [[w.dining, -3_800]])
    })
    expect(await mine(freeMoney)).toBe(-3_800)
    await mine((sql) => assign(sql, null, w.dining, 3_800))
    await refused(mine((sql) => assign(sql, null, w.dining, 1)), 'not_enough_money')
    expect(await mine(freeMoney)).toBe(-3_800)
  })

  it('need a positive amount and two different ends, and are never edited', async () => {
    await refused(mine((sql) => assign(sql, null, w.rent, 0)), 'amount_check')
    await refused(mine((sql) => assign(sql, null, w.rent, -5)), 'amount_check')
    await refused(mine((sql) => assign(sql, null, null, 5)), 'two_different_jobs')
    await mine((sql) => assign(sql, null, w.rent, 5))
    await refused(mine((sql) => sql('update assignments set amount = 6')), 'permission denied')
  })

  it('can always be taken back by a person', async () => {
    const [, cover] = await mine(async (sql) => {
      const fill = await assign(sql, null, w.rent, 100_000)
      await addTxn(sql, w.checking, -3_800, {}, [[w.dining, -3_800]])
      return [fill, await assign(sql, w.rent, w.dining, 3_800)]
    })
    await mine((sql) => sql('delete from assignments where id = $1', [cover!.id]))
    expect(await mine(freeMoney)).toBe(-3_800)
    expect(await mine((sql) => available(sql, w.dining))).toBe(-3_800)
  })
})

describe('access that ends part way through a call', () => {
  /** Disconnects the AI, or only stops it editing, just before or after one of the private functions runs, for this one call. */
  async function endingAt(
    when: 'before' | 'after', fn: string, args: Record<string, string>, returns: string, run: () => Promise<void>,
    ending = 'revoked_at = now()',
  ) {
    const signature = `(${Object.entries(args).map(([arg, type]) => `${arg} ${type}`).join(', ')})`
    const real = `private.real_${fn}(${Object.keys(args).join(', ')})`
    await db.owner(`alter function private.${fn}${signature} rename to real_${fn}`)
    await db.owner(`create function private.disconnect() returns void language sql security definer as $$
      update public.agent_grants set ${ending} where client_id = auth.jwt() ->> 'client_id' $$`)
    const call = returns === 'void' ? `perform ${real};` : `result := ${real};`
    const end = 'perform private.disconnect();'
    await db.owner(`create function private.${fn}${signature} returns ${returns} language plpgsql as $$
      ${returns === 'void' ? '' : `declare result ${returns};`}
      begin ${when === 'before' ? end + call : call + end} ${returns === 'void' ? '' : 'return result;'} end $$`)
    try {
      await run()
    } finally {
      await db.owner(`drop function private.${fn}${signature}`)
      await db.owner('drop function private.disconnect()')
      await db.owner(`alter function private.real_${fn}${signature} rename to ${fn}`)
    }
  }
  const TOO_MUCH = 90_000_000
  const viaFunction = (sql: Sql) => sql('select assign_money(null, $1, $2, $3, $4)', [w.rent, TOO_MUCH, DAY, randomUUID()])
  const direct = (sql: Sql) => assign(sql, null, w.rent, TOO_MUCH)

  it('stops an assignment before its jobs are read', async () => {
    const ai = await db.connect(w.me, 'edit')
    await endingAt('after', 'settle', {}, 'void', async () => {
      for (const write of [viaFunction, direct]) await refused(db.as(ai, write), 'not_allowed')
    })
    expect(await mine((sql) => available(sql, w.rent))).toBe(0)
  })

  it('stops an assignment between reading its jobs and the free money', async () => {
    const ai = await db.connect(w.me, 'edit')
    await endingAt('before', 'no_job_yet', {}, 'bigint', async () => {
      for (const write of [viaFunction, direct]) await refused(db.as(ai, write), 'not_allowed')
    })
    expect(await mine((sql) => available(sql, w.rent))).toBe(0)
  })

  it('stops a promise before its figure is worked out', async () => {
    const ai = await db.connect(w.me, 'edit')
    const promise = { kind: 'pay_debt', account_id: w.visa, amount: 500, text: '', made_on: TODAY }
    await endingAt('after', 'settle', {}, 'void', () => refused(db.as(ai, (sql) => insert(sql, 'promises', promise)), 'not_found'))
  })

  it('stops a repeated call that can no longer see the first one', async () => {
    const ai = await db.connect(w.me, 'edit')
    const calls = [
      `assign_money(null, '${w.rent}', 5, '${DAY}', 'a')`,
      `add_transactions('[{"account_id": "${w.checking}", "date": "${DAY}", "amount": -5}]', 'b')`,
      `create_transfer('${w.checking}', '${w.savings}', 5, '${DAY}', 'x', 0, 0, null, 'c')`,
    ]
    await db.as(ai, async (sql) => {
      for (const call of calls) await sql(`select ${call}`)
    })
    const count = () => mine((sql) => sql('select (select count(*) from transactions) as t, (select count(*) from assignments) as a'))
    const before = await count()
    await endingAt('after', 'check_key', { p_key: 'text' }, 'void', async () => {
      for (const call of calls) await refused(db.as(ai, (sql) => sql(`select ${call}`)), /not_allowed|not_found|row-level security|duplicate key/)
    })
    expect(await count()).toEqual(before)
  })

  it('never says splits were saved when they were not', async () => {
    const ai = await db.connect(w.me, 'edit')
    const txn = await mine((sql) => addTxn(sql, w.checking, -100, { confirmed: false }))
    const save = (sql: Sql) => sql('select save_splits($1, $2, true)', [txn.id, JSON.stringify([{ job_id: null, amount: -100 }])])
    await endingAt('after', 'put_splits', { p_txn: 'uuid', p_splits: 'jsonb' }, 'void', () => refused(db.as(ai, save), 'not_allowed'))
    const cut = await db.connect(w.me, 'edit')
    await endingAt(
      'after', 'put_splits', { p_txn: 'uuid', p_splits: 'jsonb' }, 'void', () => refused(db.as(cut, save), 'not_allowed'), "access = 'read'",
    )
  })

  it('never settles a write it can no longer see', async () => {
    const save = `select assign_money(null, '${w.rent}', 5, '${DAY}', 'k')`
    await mine((sql) => sql(save))
    for (const ending of ['revoked_at = now()', "access = 'read'"]) {
      const ai = await db.connect(w.me, 'edit')
      await endingAt('after', 'check_key', { p_key: 'text' }, 'void', () =>
        refused(db.as(ai, (sql) => sql("select settle_write('k')")), /row-level security|not_allowed/), ending)
    }
    expect(await mine((sql) => sql("select settle_write('k') as outcome"))).toEqual([{ outcome: 'saved' }])
  })

  it('takes effect without waiting for a write in progress', async () => {
    const [{ locks } = { locks: null }] = await mine(async (sql) => {
      await sql("update agent_grants set revoked_at = now()")
      return sql("select count(*)::int as locks from pg_locks where locktype = 'advisory'")
    })
    expect(locks).toBe(0)
  })
})

describe('an assignment written with no token', () => {
  it('is refused, and deleting the account still works', async () => {
    await refused(
      db.owner('insert into assignments (user_id, to_job_id, amount, date) values ($1, $2, 1, $3)', [w.me.sub, w.rent, DAY]),
      'not_found',
    )
    await mine((sql) => assign(sql, null, w.rent, 5))
    await db.deleteUser(w.me.sub)
    expect(await db.owner('select id from assignments where user_id = $1', [w.me.sub])).toEqual([])
  })
})

describe('an empty job', () => {
  it('can’t be taken from, however much free money there is', async () => {
    await refused(mine((sql) => assign(sql, w.dining, w.rent, 1)), 'not_enough_money')
    expect(await mine(freeMoney)).toBeGreaterThan(1)
  })
})

describe('figures read before the call is finished', () => {
  // Splits need only add up at the end, so for a moment they can say anything. Nothing may be decided then.
  const spike = (sql: Sql, txn: string, job: string, amount: Cents) =>
    insert(sql, 'transaction_splits', { transaction_id: txn, job_id: job, amount })

  it('cannot fund an assignment', async () => {
    const txn = await mine((sql) => addTxn(sql, w.checking, 100))
    const ai = await db.connect(w.me, 'edit')
    for (const who of [ai, w.me]) {
      await refused(
        db.as(who, async (sql) => {
          const { id } = await spike(sql, txn.id, w.dining, 9_000_000)
          await assign(sql, w.dining, w.rent, 9_000_000)
          await sql('delete from transaction_splits where id = $1', [id])
        }),
        'splits_do_not_match',
      )
      // The same inside one statement, where the split's own check isn't queued yet.
      await refused(
        db.as(who, async (sql) => {
          await sql(
            `with s as (insert into transaction_splits (transaction_id, job_id, amount) values ($1, $2, 9000000) returning job_id)
             insert into assignments (from_job_id, to_job_id, amount, date) select job_id, $3, 9000000, $4 from s`,
            [txn.id, w.dining, w.rent, DAY],
          )
          await sql('delete from transaction_splits where amount = 9000000')
        }),
        'splits_do_not_match',
      )
      // And through helpers that finish their own statements in the middle of another.
      const put = (name: string, splits: Row[]) =>
        `${name} as materialized (select private.put_splits('${txn.id}', '${JSON.stringify(splits)}') as done)`
      await refused(
        db.as(who, (sql) =>
          sql(
            `with ${put('a', [{ job_id: w.dining, amount: 9_000_000 }])}, b as (
               insert into assignments (from_job_id, to_job_id, amount, date) select $1, $2, 9000000, $3 from a returning id
             ), ${put('c', [{ job_id: null, amount: 100 }])} select (select count(*) from b), (select count(*) from c)`,
            [w.dining, w.rent, DAY],
          ),
        ),
        /splits_do_not_match|not_enough_money/,
      )
    }
    expect(await mine((sql) => available(sql, w.rent))).toBe(0)
    expect(await mine(freeMoney)).toBe(100_100)
  })

  it('cannot change what a promise says to pay, or what a check-in records', async () => {
    const txn = await mine((sql) => addTxn(sql, w.visa, -2_000))
    const attempts: ((sql: Sql) => Promise<unknown>)[] = [
      (sql) => insert(sql, 'promises', { kind: 'pay_debt', account_id: w.visa, amount: 500, text: '', made_on: TODAY }),
      (sql) => insert(sql, 'checkins', { due_date: TODAY, finished_on: TODAY }),
    ]
    for (const write of attempts) {
      await refused(
        mine(async (sql) => {
          await sql('update transactions set amount = -1 where id = $1', [txn.id])
          await write(sql)
          await sql('update transactions set amount = -2000 where id = $1', [txn.id])
        }),
        'splits_do_not_match',
      )
    }
  })

  it('cannot leave an archived account holding money', async () => {
    // Zero when archived, not when the call ends: the check runs again for every later change.
    await refused(
      mine(async (sql) => {
        const txn = await addTxn(sql, w.checking, -100_000)
        await sql('update accounts set archived = true where id = $1', [w.checking])
        await sql('delete from transactions where id = $1', [txn.id])
      }),
      'balance_not_zero',
    )
    const old = await mine(async (sql) => {
      const txn = await addTxn(sql, w.savings, 40, { date: '2025-12-01' })
      await sql('update accounts set archived = true where id = $1', [w.savings])
      return txn
    })
    await refused(mine((sql) => sql("update transactions set date = '2026-01-03' where id = $1", [old.id])), 'balance_not_zero')
    await refused(mine((sql) => sql("update accounts set start_date = '2025-11-01' where id = $1", [w.savings])), 'balance_not_zero')
  })
})

/** Counts how often one of the private functions runs, until stopped. */
async function counted(fn: string, args: Record<string, string>) {
  const signature = `(${Object.entries(args).map(([arg, type]) => `${arg} ${type}`).join(', ')})`
  await db.owner(`alter function private.${fn}${signature} rename to real_${fn}`)
  await db.owner('create sequence private.runs minvalue 0 start 0')
  await db.owner('grant usage on sequence private.runs to authenticated')
  await db.owner("select nextval('private.runs')")
  await db.owner(`create function private.${fn}${signature} returns void language plpgsql as $$ begin
    perform nextval('private.runs'); perform private.real_${fn}(${Object.keys(args).join(', ')}); end $$`)
  return {
    count: async () => (await db.owner('select last_value::int as n from private.runs'))[0]!.n as number,
    async stop() {
      await db.owner(`drop function private.${fn}${signature}`)
      await db.owner('drop sequence private.runs')
      await db.owner(`alter function private.real_${fn}${signature} rename to ${fn}`)
    },
  }
}

describe('the number of splits', () => {
  const many = (sql: Sql, txn: string, count: number) =>
    sql('insert into transaction_splits (transaction_id, amount) select $1, 0 from generate_series(1, $2::int)', [txn, count])

  it('is at most 100, for direct writes too', async () => {
    const txn = await mine((sql) => addTxn(sql, w.checking, -100))
    await mine((sql) => many(sql, txn.id, 99))
    await refused(mine((sql) => many(sql, txn.id, 1)), 'too_many_splits')
    const parts = JSON.stringify(Array.from({ length: 101 }, (_, i) => ({ job_id: null, amount: i ? 0 : -100 })))
    await refused(mine((sql) => sql('select save_splits($1, $2, null)', [txn.id, parts])), 'too_many_splits')
  })

  it('is checked once per transaction, not once per split', async () => {
    const txn = await mine((sql) => addTxn(sql, w.checking, -100))
    const runs = await counted('check_splits', { p_txn: 'public.transactions', p_jobs: 'bigint', p_debt_job_of: 'uuid' })
    try {
      await mine((sql) => many(sql, txn.id, 50))
      expect(await runs.count()).toBe(1)
      // A later statement's splits are still checked, though earlier ones have had their turn.
      await refused(
        mine(async (sql) => {
          await many(sql, txn.id, 5)
          await sql('set constraints all immediate')
          await sql('set constraints all deferred')
          await insert(sql, 'transaction_splits', { id: 'ffffffff-ffff-4fff-bfff-ffffffffffff', transaction_id: txn.id, job_id: null, amount: -1 })
        }),
        'splits_do_not_match',
      )
    } finally {
      await runs.stop()
    }
  })
})

describe('moving a start date', () => {
  it('recounts every row without checking each one again', async () => {
    const ids = await mine(async (sql) => [(await addTxn(sql, w.checking, -100)).id, (await addTxn(sql, w.checking, -200)).id])
    const isCounted = () => mine((sql) => sql('select counted from transactions where id = any ($1)', [ids]))
    const runs = await counted('check_entry', { p_user: 'uuid', p_txn: 'uuid' })
    try {
      await mine((sql) => sql("update accounts set start_date = '2026-02-01' where id = $1", [w.checking]))
      expect(await isCounted()).toEqual([{ counted: false }, { counted: false }])
      expect(await runs.count()).toBe(0)
    } finally {
      await runs.stop()
    }
  })
})

describe('jobs', () => {
  it('pay off only a card or loan, and only bills repeat', async () => {
    await refused(mine((sql) => addJob(sql, 'x', { kind: 'debt', account_id: w.checking })), 'invalid')
    await refused(mine((sql) => addJob(sql, 'x', { kind: 'goal', account_id: w.visa })), 'account_only_on_debts')
    await refused(mine((sql) => addJob(sql, 'x', { kind: 'goal', repeat: 'monthly' })), 'repeat_only_on_bills')
    await refused(mine((sql) => sql("update jobs set kind = 'spending'")), 'permission denied')
  })
})

describe('check-ins', () => {
  it('work out the unassigned money and the time themselves, and then stay as they are', async () => {
    await refused(mine((sql) => insert(sql, 'checkins', { due_date: TODAY, finished_on: TODAY, unassigned_at_finish: 5 })), 'permission denied')
    await refused(mine((sql) => insert(sql, 'checkins', { due_date: TODAY, finished_on: daysAgo(3) })), 'finished_today')
    await mine((sql) => assign(sql, null, w.rent, 40_000))
    const done = await mine((sql) => insert(sql, 'checkins', { due_date: TODAY, finished_on: TODAY }))
    expect(done.unassigned_at_finish).toBe(60_000)
    expect(done.finished_at).not.toBeNull()
    await refused(mine((sql) => sql('update checkins set started_at = now()')), 'already_finished')
    await refused(mine((sql) => insert(sql, 'checkins', { due_date: TODAY })), 'duplicate key')
  })
})

describe('promises', () => {
  const promise = (over: Row = {}): Row => ({ kind: 'save', job_id: w.rent, amount: 500, text: 'x', made_on: TODAY, ...over })
  /** One made some days ago. Only the owner can set that. */
  const old = async (days: number, over: Row = {}): Promise<Row> => {
    const made = await mine((sql) => insert(sql, 'promises', promise(over)))
    await db.owner(`update promises set made_on = made_on - $2::int, made_at = made_at - make_interval(days => $2::int) where id = $1`, [made.id, days])
    return made
  }
  const settle = (id: string, result: string, by: string, actual: Cents | null) =>
    mine((sql) => sql('update promises set result = $2, decided_by = $3, actual = $4 where id = $1 returning *', [id, result, by, actual]))

  it('are about one thing of the right kind', async () => {
    for (const over of [
      { job_id: null }, { kind: 'pay_debt' }, { kind: 'own_words' }, { amount: null }, { account_id: w.visa },
      { kind: 'limit', job_id: null, account_id: w.visa },
    ]) {
      await refused(mine((sql) => insert(sql, 'promises', promise(over))), 'target_fits_kind|invalid')
    }
    const debt = { kind: 'pay_debt', job_id: null }
    await refused(mine((sql) => insert(sql, 'promises', promise({ ...debt, account_id: w.checking }))), 'invalid')
    await refused(mine((sql) => insert(sql, 'promises', promise({ amount: 0 }))), 'amount_check')
  })

  it('are dated today and only one is open', async () => {
    for (const made_on of [daysAgo(2), daysAgo(-2), '2099-01-01']) {
      await refused(mine((sql) => insert(sql, 'promises', promise({ made_on }))), 'made_today')
    }
    await mine((sql) => insert(sql, 'promises', promise()))
    await refused(mine((sql) => insert(sql, 'promises', promise())), 'promises_one_open')
  })

  it('say what must be paid, new charges first', async () => {
    await mine((sql) => addTxn(sql, w.visa, -2_000))
    const made = await mine((sql) => insert(sql, 'promises', promise({ kind: 'pay_debt', job_id: null, account_id: w.visa })))
    expect(made.pay_told).toBe(2_500)
  })

  it('settle once, after four days, and then only a miss can be overruled', async () => {
    const young = await old(2)
    await refused(settle(young.id, 'missed', 'app', 100), 'too_soon')
    await mine((sql) => sql('delete from promises where id = $1', [young.id]))

    const { id } = await old(6)
    await refused(settle(id, 'missed', 'app', null), 'decided_when_settled')
    await refused(mine((sql) => sql("update promises set result = 'kept' where id = $1", [id])), 'decided_when_settled')
    await settle(id, 'missed', 'app', 100)
    await refused(settle(id, 'kept', 'user', 500), 'already_settled')
    await refused(settle(id, 'kept', 'app', 100), 'already_settled')
    await refused(settle(id, 'open', 'app', 100), 'already_settled')
    expect(await settle(id, 'kept', 'user', 100)).toMatchObject([{ result: 'kept', decided_by: 'user', actual: 100 }])
    await refused(settle(id, 'missed', 'app', 100), 'already_settled')
    await refused(mine((sql) => sql('delete from promises where id = $1', [id])), 'already_settled')
  })
})

describe('limits', () => {
  it('keep amounts exact in JavaScript, text short and dates real', async () => {
    const big = 100_000_000_001
    await refused(mine((sql) => addTxn(sql, w.checking, big)), 'amount_check')
    await refused(mine((sql) => addAccount(sql, 'cash', -big)), 'start_balance_check')
    await refused(mine((sql) => insert(sql, 'balance_snapshots', { account_id: w.fund, date: DAY, balance: big })), 'balance_check')
    await refused(mine((sql) => addTxn(sql, w.checking, 0, { description: 'x'.repeat(1001) })), 'description_check')
    await refused(mine((sql) => addJob(sql, ' ')), 'name_check')
    await refused(mine((sql) => addTxn(sql, w.checking, 0, { date: 'infinity' })), 'date_check')
  })

  it('tell apart long fingerprints that an index could not hold, per account', async () => {
    // Random, so Postgres can't squeeze it under the limit.
    const long = Array.from({ length: 200 }, () => randomUUID()).join('')
    const add = (account: string, fingerprint: string) => mine((sql) => addTxn(sql, account, 0, { fingerprint }))
    await add(w.checking, long)
    await add(w.checking, `${long}2`)
    await add(w.savings, long)
    await refused(add(w.checking, long), 'transactions_fingerprint')
  })
})

describe('one writer at a time', () => {
  // This Postgres has one connection, so two callers can't really race here. What can be shown is that
  // each write holds its user's lock until it commits, and that two users don't share one.
  const held = async (sql: Sql) =>
    (await sql("select classid::text || '-' || objid::text as id from pg_locks where locktype = 'advisory' and granted")).map((r) => r.id)

  it('holds a lock of their own for every write that could change the figures', async () => {
    const writes: [string, (sql: Sql, of: World) => Promise<unknown>][] = [
      ['assignments', (sql, of) => assign(sql, null, of.rent, 1)],
      ['transactions', (sql, of) => addTxn(sql, of.checking, -1)],
      ['transaction_splits', (sql) => sql('delete from transaction_splits where false')],
      ['accounts', (sql, of) => sql("update accounts set name = 'x' where id = $1", [of.checking])],
      ['jobs', (sql) => addJob(sql, 'x')],
      ['balance_snapshots', (sql, of) => insert(sql, 'balance_snapshots', { account_id: of.fund, date: DAY, balance: 1 })],
      ['checkins', (sql) => insert(sql, 'checkins', { due_date: TODAY })],
      ['promises', (sql) => insert(sql, 'promises', { kind: 'own_words', text: 'x', made_on: TODAY })],
      ['assign_money', (sql, of) => sql("select assign_money(null, $1, 1, $2, 'k')", [of.rent, DAY])],
    ]
    const other = await seed(db)
    const locks: (string | undefined)[][] = []
    for (const of of [w, other]) {
      locks.push([])
      for (const [name, write] of writes) {
        await db.as(of.me, async (sql) => {
          expect(await held(sql), name).toEqual([])
          await write(sql, of)
          const now = await held(sql)
          expect(now, name).toHaveLength(1)
          locks.at(-1)!.push(now[0])
        })
      }
    }
    expect(new Set(locks[0]).size).toBe(1)
    expect(new Set(locks[1]).size).toBe(1)
    expect(locks[0]![0]).not.toBe(locks[1]![0])
  })
})

describe('checks at commit', () => {
  // On Postgres 17 a queued check runs as whatever role and token are in force at COMMIT, not those that
  // made the change. If they can't see the rows, the check must refuse, never find nothing wrong.
  const BAD: [string, (sql: Sql, made: { txn: Row; half: Row }) => Promise<unknown>, string][] = [
    ['splits that do not add up', (sql) => addTxn(sql, w.checking, -100, {}, [[null, -1]]), 'splits_do_not_match'],
    ['no splits', (sql) => addTxn(sql, w.checking, -100, {}, []), 'splits_do_not_match'],
    ['splits taken away', (sql, { txn }) => sql('delete from transaction_splits where transaction_id = $1', [txn.id]), 'splits_do_not_match'],
    ['a new amount', (sql, { txn }) => sql('update transactions set amount = -1 where id = $1', [txn.id]), 'splits_do_not_match'],
    ['half a transfer added', (sql) => addTxn(sql, w.checking, -100, { transfer_id: randomUUID() }), 'invalid_transfer'],
    ['half a transfer deleted', (sql, { half }) => sql('delete from transactions where id = $1', [half.id]), 'invalid_transfer'],
    ['an account archived with money in it', (sql) => sql('update accounts set archived = true where id = $1', [w.checking]), 'balance_not_zero'],
    [
      'a balance entered on an archived account',
      (sql) => insert(sql, 'balance_snapshots', { account_id: w.fund, date: DAY, balance: 1 }),
      'balance_not_zero',
    ],
  ]
  const claims = (value: string) => `select set_config('request.jwt.claims', '${value}', true);`
  const ENDINGS: [string, () => string, boolean][] = [
    ['as they were', () => 'set local role authenticated', true],
    ['the role changed back to the API’s own', () => 'set local role authenticator', false],
    ['the role and token both gone', () => `${claims('')} set local role authenticator`, false],
    ['the role signed out', () => 'set local role anon', false],
    ['the token gone', () => `${claims('')} set local role authenticated`, false],
    ['another user’s token', () => `${claims(JSON.stringify({ sub: randomUUID() }))} set local role authenticated`, false],
    ['a token for an app never connected', () => `${claims(JSON.stringify({ ...w.me, client_id: 'x' }))} set local role authenticated`, false],
    ['the table owner, with no token', () => `${claims('')} set local role app_owner`, true],
  ]

  it.each(ENDINGS)('refuse every bad write with %s', async (_name, ending, sees) => {
    const made = await mine(async (sql) => {
      await sql('update accounts set archived = true where id = $1', [w.fund])
      return { txn: await addTxn(sql, w.checking, -100), half: (await addTransfer(sql, w.checking, w.savings, 100)).in }
    })
    const state = () =>
      db.owner(
        `select (select jsonb_agg(t order by t.id) from transactions t where user_id = $1) as txns,
          (select jsonb_agg(s order by s.id) from transaction_splits s where user_id = $1) as splits,
          (select jsonb_agg(a order by a.id) from accounts a where user_id = $1) as accounts,
          (select count(*)::int from balance_snapshots where user_id = $1) as snapshots`,
        [w.me.sub],
      )
    const before = await state()
    for (const [name, write, reason] of BAD) {
      const call = db.asThen(w.me, (sql) => write(sql, made), ending())
      await expect(call, name).rejects.toThrow(sees ? new RegExp(reason) : /not_allowed|permission denied/)
      expect(await state(), name).toEqual(before)
    }
    // A good write goes through only when the check could see that it was good.
    const good = db.asThen(w.me, (sql) => addTxn(sql, w.checking, -100), ending())
    if (sees) await good
    else await refused(good, /not_allowed|permission denied/)
  })

  it('refuse what an AI wrote if its access ends before the commit', async () => {
    for (const parts of [[[null, -1]], [[null, -100]]] as [null, Cents][][]) {
      const ai = await db.connect(w.me, 'edit')
      const revoke = `update agent_grants set revoked_at = now() where client_id = '${ai.client_id}'; set local role authenticated`
      await refused(db.asThen(ai, (sql) => addTxn(sql, w.checking, -100, {}, parts), revoke), 'not_allowed')
    }
    expect(await mine((sql) => sql('select 1 from transactions'))).toEqual([])
  })

  it('cannot be put off past the commit by the caller', async () => {
    await refused(
      mine(async (sql) => {
        await sql('set constraints all deferred')
        await addTxn(sql, w.checking, -100, {}, [[null, -1]])
      }),
      'splits_do_not_match',
    )
  })

  it('cover every queued trigger', async () => {
    const queued = await db.owner(
      `select tgrelid::regclass::text as on, tgfoid::regproc::text as runs from pg_trigger
       where tgdeferrable and not tgisinternal order by 1`,
    )
    // Not a check: it keeps the key of a row an AI added from being used again. aiWrites.test.ts covers it.
    const [keepers, checks] = [true, false].map((keeps) => queued.filter((t) => (t.runs === 'private.keep_key_used') === keeps).map((t) => t.on))
    expect(keepers).toEqual(['assignments', 'jobs', 'promises', 'transactions'])
    expect(checks).toEqual(['accounts', 'balance_snapshots', 'transaction_splits', 'transactions', 'transactions'])
  })
})

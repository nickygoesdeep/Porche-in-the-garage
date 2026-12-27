import { beforeAll, expect, it } from 'vitest'
import { updateAccount } from '../../data/accounts.js'
import { LoadError } from '../../data/loadLedger.js'
import { loadPromises } from '../../data/promises.js'
import { insert, seed, TODAY } from '../db/fixtures.js'
import { createDb, type TestDb } from '../db/harness.js'

let db: TestDb
beforeAll(async () => {
  db = await createDb()
}, 60_000)

it('loads promises with what they are about, whatever their kind', async () => {
  const w = await seed(db)
  const me = db.client(w.me)
  expect(await loadPromises(me)).toEqual([])
  await db.as(w.me, async (sql) => {
    await insert(sql, 'promises', { kind: 'pay_debt', account_id: w.visa, amount: 15_000, text: '', made_on: TODAY })
  })
  expect(await loadPromises(me)).toMatchObject([
    { kind: 'pay_debt', targetId: w.visa, amount: 15_000, madeOn: TODAY, payTold: 15_000, result: 'open', actual: null },
  ])
  await db.as(w.me, async (sql) => {
    await sql('delete from promises')
    await insert(sql, 'promises', { kind: 'save', job_id: w.rent, amount: 100, text: 'x', made_on: TODAY })
  })
  expect(await loadPromises(me)).toMatchObject([{ kind: 'save', targetId: w.rent, payTold: null, text: 'x' }])
  expect(await loadPromises(db.client(await db.person()))).toEqual([])
})

it('never mistakes having no access for having no promise', async () => {
  const w = await seed(db)
  const ai = await db.connect(w.me, 'read')
  await db.as(w.me, (sql) => sql('update agent_grants set revoked_at = now()'))
  await expect(loadPromises(db.client(ai))).rejects.toBeInstanceOf(LoadError)
})

it('saves and clears an interest rate, and refuses one that makes no sense', async () => {
  const w = await seed(db)
  const me = db.client(w.me)
  expect((await updateAccount(me, w.visa, { apr: 22.99 })).apr).toBe(22.99)
  expect((await updateAccount(me, w.visa, { apr: null })).apr).toBeNull()
  await expect(updateAccount(me, w.visa, { apr: 1200 })).rejects.toMatchObject({ code: 'invalid' })
})

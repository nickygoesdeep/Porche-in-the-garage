import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { changeAccess, connectAgent, disconnectAgent, loadAgents } from '../../data/agents.js'
import { loadAgentCall, loadAgentCalls } from '../../data/agentLog.js'
import { loadLedger } from '../../data/loadLedger.js'
import { undoCall } from '../../data/undo.js'
import { addTxns, assignMoney, updateJob } from '../../data/writes.js'
import { addTxn, DAY, refused, seed, type World } from './fixtures.js'
import { createDb, ROW_CAP, type Caller, type TestDb } from './harness.js'

let db: TestDb
let w: World
beforeAll(async () => {
  db = await createDb()
  w = await seed(db)
}, 60_000)

const me = () => db.client(w.me)
/** An AI the person has just said yes to, and its token. */
async function join(access: 'read' | 'edit', name = 'Test AI', world = w): Promise<Caller> {
  const client_id = randomUUID()
  await connectAgent(db.client(world.me), { clientId: client_id, name, access })
  return { ...world.me, client_id }
}
const grantOf = async (ai: Caller) => (await loadAgents(me())).find((a) => a.clientId === ai.client_id)
const spend = (who: Caller, key: string = randomUUID()) =>
  addTxns(db.client(who), [{ accountId: w.checking, date: DAY, amount: -100, description: 'Sample', merchant: 'Sample' }], key)

describe('connected AIs', () => {
  it('are listed with their name, access and when they connected and last changed something', async () => {
    const ai = await join('edit', 'Helper')
    expect(await grantOf(ai)).toMatchObject({ name: 'Helper', access: 'edit', connectedAt: expect.stringMatching(/^20/), lastChangeAt: null })
    await spend(ai)
    expect(await grantOf(ai)).toMatchObject({ lastChangeAt: expect.stringMatching(/^20/) })
  })

  it('can be changed from looking to changing and back, from the next call on', async () => {
    const ai = await join('read')
    await refused(spend(ai), 'allowed')
    await changeAccess(me(), ai.client_id!, 'edit')
    await spend(ai)
    await changeAccess(me(), ai.client_id!, 'read')
    await refused(spend(ai), 'allowed')
    expect((await loadLedger(db.client(ai))).accounts.length).toBeGreaterThan(0)
  })

  it('read and write nothing from the first call after being disconnected', async () => {
    const ai = await join('edit')
    await spend(ai)
    await disconnectAgent(me(), ai.client_id!)
    await expect(loadLedger(db.client(ai))).rejects.toMatchObject({ code: 'no_access' })
    await refused(spend(ai), 'allowed')
    expect(await grantOf(ai)).toBeUndefined()
    // Again changes nothing and is no failure: it is off.
    await disconnectAgent(me(), ai.client_id!)
    await expect(changeAccess(me(), ai.client_id!, 'edit')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('save nothing when disconnected in the middle of a call, and log what they saved before being cut down to looking', async () => {
    const count = async (ai: Caller) =>
      (await db.owner("select (select count(*) from transactions where user_id = $1)::int as rows, (select count(*) from agent_actions where client_id = $2 and table_name = 'transactions')::int as logged", [w.me.sub, ai.client_id]))[0]!
    for (const [ending, saved] of [['revoked_at = now()', 0], ["access = 'read'", 1]] as const) {
      const ai = await join('edit')
      const before = await count(ai)
      const call = db.asThen(ai, (sql) => addTxn(sql, w.checking, -5), `update agent_grants set ${ending} where client_id = '${ai.client_id}'; set local role authenticated`)
      if (saved) await call
      else await refused(call, 'not_allowed')
      expect(await count(ai)).toEqual({ rows: before.rows + saved, logged: saved })
      // In this one-connection test the refusal takes the disconnection back with it.
      if (saved) await refused(spend(ai), 'allowed')
    }
  })

  it('stop loading part way with an error, not with less money, when disconnected meanwhile', async () => {
    const ai = await join('read')
    let requests = 0
    const client = db.client(ai, async () => {
      if (++requests === 4) await disconnectAgent(me(), ai.client_id!)
    })
    await expect(loadLedger(client)).rejects.toMatchObject({ name: 'LoadError' })
  })

  it('keep one connection however often the person says yes, with the latest access', async () => {
    const ai = await join('edit')
    await connectAgent(me(), { clientId: ai.client_id!, name: 'New name', access: 'read' })
    expect((await loadAgents(me())).filter((a) => a.clientId === ai.client_id)).toMatchObject([{ name: 'New name', access: 'read' }])
    await disconnectAgent(me(), ai.client_id!)
    await connectAgent(me(), { clientId: ai.client_id!, name: 'Back', access: 'read' })
    expect(await grantOf(ai)).toMatchObject({ name: 'Back' })
  })

  it('cannot connect, change or disconnect anything themselves, nor can another user', async () => {
    const ai = await join('edit')
    const other = await join('read')
    const stranger = db.client(await db.person())
    for (const [who, client] of [['itself', db.client(ai)], ['a stranger', stranger]] as const) {
      await expect(changeAccess(client, other.client_id!, 'edit'), who).rejects.toMatchObject({ code: 'not_found' })
      await disconnectAgent(client, other.client_id!)
    }
    await expect(connectAgent(db.client(ai), { clientId: randomUUID(), name: 'x', access: 'edit' })).rejects.toMatchObject({ code: 'not_allowed' })
    expect(await grantOf(other)).toMatchObject({ access: 'read' })
  })

  it('that cannot be loaded are an error, never none', async () => {
    const failing = db.client(w.me, async (r) => {
      if (r.url.includes('/agent_actions')) throw new TypeError('fetch failed')
    })
    await expect(loadAgents(failing)).rejects.toMatchObject({ name: 'LoadError' })
    await expect(loadAgents(db.client({ sub: undefined as never }))).rejects.toMatchObject({ code: 'no_access' })
  }, 20_000)
})

describe('the log', () => {
  it('has every call whole and once, newest first, a page at a time', async () => {
    const world = await seed(db)
    const ai = db.client(await join('edit', 'Busy', world))
    const add = (rows: number) =>
      addTxns(ai, Array.from({ length: rows }, () => ({ accountId: world.checking, date: DAY, amount: -1, description: 'x', merchant: 'x' })), randomUUID())
    // Two rows of the log for each transaction, so some calls are longer than any page the server sends.
    const sizes = [1, 2, ROW_CAP + 1, 1, 3, 1, 1, 1, 1, 1]
    for (const size of sizes) await add(size)
    const mine = db.client(world.me)
    const seen = []
    for (let after: number | null = null; ; ) {
      const page = await loadAgentCalls(mine, after, 3)
      seen.push(...page.calls)
      if (page.next === null) break
      expect(page.calls.length).toBeGreaterThanOrEqual(3)
      after = page.next
    }
    expect(seen.map((c) => c.changes.length)).toEqual(sizes.map((n) => n * 2).toReversed())
    expect(new Set(seen.map((c) => c.id)).size).toBe(sizes.length)
    expect(await loadAgentCall(mine, seen[0]!.id)).toEqual(seen[0])
    expect(seen[0]).toMatchObject({ agent: 'Busy', undoneAt: null, changes: [{ table: 'transactions', before: null }, { table: 'transaction_splits', before: null }] })
  })

  it('is an error, not empty, when it cannot be read', async () => {
    await expect(loadAgentCalls(db.client({ sub: undefined as never }), null, 5)).rejects.toMatchObject({ code: 'no_access' })
    expect(await loadAgentCalls(db.client(await db.person()), null, 5)).toEqual({ calls: [], next: null })
  })
})

describe('undoing', () => {
  const last = async () => (await loadAgentCalls(me(), null, 1)).calls[0]!

  it('puts back what the AI changed, and marks it', async () => {
    const ai = await join('edit')
    await assignMoney(db.client(ai), { fromJobId: null, toJobId: w.rent, amount: 500, date: DAY, key: randomUUID() })
    const call = await last()
    await undoCall(me(), call.id, [])
    expect((await loadAgentCall(me(), call.id))!.undoneAt).not.toBeNull()
    expect((await loadLedger(me())).assignments).toEqual([])
    // Again, as after a lost reply, is no failure and changes nothing.
    await undoCall(me(), call.id, [])
  })

  it('is refused, and changes nothing, once the row has been changed since', async () => {
    const ai = await join('edit')
    await updateJob(db.client(ai), w.dining, { name: 'Eating out' }, { today: DAY })
    const call = await last()
    await updateJob(me(), w.dining, { name: 'Dining and coffee' }, { today: DAY })
    await expect(undoCall(me(), call.id, [])).rejects.toMatchObject({ code: 'changed_since' })
    expect((await loadAgentCall(me(), call.id))!.undoneAt).toBeNull()
    expect((await loadLedger(me())).jobs.find((j) => j.id === w.dining)!.name).toBe('Dining and coffee')
  })

  it('still works after the AI is disconnected, and is never open to an AI', async () => {
    const ai = await join('edit')
    await spend(ai)
    const call = await last()
    await expect(undoCall(db.client(ai), call.id, [])).rejects.toMatchObject({ code: 'not_allowed' })
    await disconnectAgent(me(), ai.client_id!)
    await undoCall(me(), call.id, [])
    expect((await loadAgentCall(me(), call.id))!.undoneAt).not.toBeNull()
  })
})


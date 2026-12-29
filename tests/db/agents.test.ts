import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { changeAccess, connectAgent, disconnectAgent, loadAgents } from '../../data/agents.js'
import { loadAgentCall, loadAgentCalls } from '../../data/agentLog.js'
import { sendSuggestion } from '../../data/aiSuggestions.js'
import { loadLedger } from '../../data/loadLedger.js'
import { undoCall } from '../../data/undo.js'
import { updateJob } from '../../data/writes.js'
import { aiKey, approved, DAY, refused, seed, type World } from './fixtures.js'
import { createDb, ROW_CAP, type Caller, type TestDb } from './harness.js'

let db: TestDb
let w: World
beforeAll(async () => {
  db = await createDb()
  w = await seed(db)
}, 60_000)

const me = () => db.client(w.me)
/** An AI the person has just said yes to, and its token. */
async function join(access: 'read' | 'suggest', name = 'Test AI', world = w): Promise<Caller> {
  const client_id = randomUUID()
  await connectAgent(db.client(world.me), { clientId: client_id, name, access })
  return { ...world.me, client_id }
}
const grantOf = async (ai: Caller) => (await loadAgents(me())).find((a) => a.clientId === ai.client_id)
const move = (amount: number) => ({ type: 'move', from_job_id: null, to_job_id: w.rent, amount })
const send = (who: Caller) => sendSuggestion(db.client(who), { kind: 'plan', group: null, reason: null, changes: [move(1)] }, aiKey())

describe('connected AIs', () => {
  it('are listed with their name, access, when they connected and when the person last approved something', async () => {
    const ai = await join('suggest', 'Helper')
    expect(await grantOf(ai)).toMatchObject({ name: 'Helper', access: 'suggest', connectedAt: expect.stringMatching(/^20/), lastChangeAt: null })
    await send(ai)
    expect(await grantOf(ai)).toMatchObject({ lastChangeAt: null })
    await approved(db, w, [move(1)], ai)
    expect(await grantOf(ai)).toMatchObject({ lastChangeAt: expect.stringMatching(/^20/) })
  })

  it('can be changed from looking to suggesting and back, from the next call on', async () => {
    const ai = await join('read')
    await refused(send(ai), 'allowed')
    await changeAccess(me(), ai.client_id!, 'suggest')
    await send(ai)
    await changeAccess(me(), ai.client_id!, 'read')
    await refused(send(ai), 'allowed')
    expect((await loadLedger(db.client(ai))).accounts.length).toBeGreaterThan(0)
  })

  it('see and suggest nothing from the first call after being disconnected', async () => {
    const ai = await join('suggest')
    await send(ai)
    await disconnectAgent(me(), ai.client_id!)
    await expect(loadLedger(db.client(ai))).rejects.toMatchObject({ code: 'no_access' })
    await refused(send(ai), 'allowed')
    expect(await grantOf(ai)).toBeUndefined()
    // Again changes nothing and is no failure: it is off.
    await disconnectAgent(me(), ai.client_id!)
    await expect(changeAccess(me(), ai.client_id!, 'suggest')).rejects.toMatchObject({ code: 'not_found' })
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
    const ai = await join('suggest')
    await connectAgent(me(), { clientId: ai.client_id!, name: 'New name', access: 'read' })
    expect((await loadAgents(me())).filter((a) => a.clientId === ai.client_id)).toMatchObject([{ name: 'New name', access: 'read' }])
    await disconnectAgent(me(), ai.client_id!)
    await connectAgent(me(), { clientId: ai.client_id!, name: 'Back', access: 'read' })
    expect(await grantOf(ai)).toMatchObject({ name: 'Back' })
  })

  it('cannot connect, change or disconnect anything themselves, nor can another user', async () => {
    const ai = await join('suggest')
    const other = await join('read')
    const stranger = db.client(await db.person())
    for (const [who, client] of [['itself', db.client(ai)], ['a stranger', stranger]] as const) {
      await expect(changeAccess(client, other.client_id!, 'suggest'), who).rejects.toMatchObject({ code: 'not_found' })
      await disconnectAgent(client, other.client_id!)
    }
    await expect(connectAgent(db.client(ai), { clientId: randomUUID(), name: 'x', access: 'suggest' })).rejects.toMatchObject({ code: 'not_allowed' })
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
    const ai = await join('suggest', 'Busy', world)
    const add = (rows: number) =>
      approved(db, world, Array.from({ length: rows }, () => ({ type: 'add_transaction', account_id: world.checking, date: DAY, amount: -1, description: 'x' })), ai)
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
  it('puts back what was approved, and marks it', async () => {
    const before = await loadLedger(me())
    const call = await approved(db, w, [move(500)])
    await undoCall(me(), call, [])
    expect((await loadAgentCall(me(), call))!.undoneAt).not.toBeNull()
    expect(await loadLedger(me())).toEqual(before)
    // Again, as after a lost reply, is no failure and changes nothing.
    await undoCall(me(), call, [])
  })

  it('is refused, and changes nothing, once the row has been changed since', async () => {
    const call = await approved(db, w, [{ type: 'change_job', job_id: w.dining, fields: ['name'], name: 'Eating out' }])
    await updateJob(me(), w.dining, { name: 'Dining and coffee' }, { today: DAY })
    await expect(undoCall(me(), call, [])).rejects.toMatchObject({ code: 'changed_since' })
    expect((await loadAgentCall(me(), call))!.undoneAt).toBeNull()
    expect((await loadLedger(me())).jobs.find((j) => j.id === w.dining)!.name).toBe('Dining and coffee')
  })

  it('still works after the AI is disconnected, and is never open to an AI', async () => {
    const ai = await join('suggest')
    const call = await approved(db, w, [move(5)], ai)
    await expect(undoCall(db.client(ai), call, [])).rejects.toMatchObject({ code: 'not_allowed' })
    await disconnectAgent(me(), ai.client_id!)
    await undoCall(me(), call, [])
    expect((await loadAgentCall(me(), call))!.undoneAt).not.toBeNull()
  })
})


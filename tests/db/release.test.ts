import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { loadAgentCall } from '../../data/agentLog.js'
import { changeAccess, connectAgent, loadAgents } from '../../data/agents.js'
import { loadSuggestions, sendSuggestion } from '../../data/aiSuggestions.js'
import { exportRows } from '../../data/exportRows.js'
import { loadAccess, loadLedger } from '../../data/loadLedger.js'
import { loadConflicts, undoCall } from '../../data/undo.js'
import { assignMoney, updateTxn } from '../../data/writes.js'
import { aiKey, approve, DAY, refused, seed, type World } from './fixtures.js'
import { createDb, type Caller, type TestDb } from './harness.js'

const BEFORE_LAST = '20261229000014_undo.sql'

/** The database gets its last migration only once the new site is up, so the new code works on both. */
describe.each([['before the last migration', BEFORE_LAST], ['on all of them', undefined]])('this version, %s', (_, upTo) => {
  let db: TestDb
  let w: World
  let me: SupabaseClient
  beforeAll(async () => {
    db = await createDb({ upTo })
  }, 60_000)
  beforeEach(async () => {
    w = await seed(db)
    me = db.client(w.me)
  })
  const bought = () => ({ type: 'add_transaction', account_id: w.checking, date: DAY, amount: -500, description: 'Corner Cafe', job_id: w.dining })
  const send = async (ai: Caller) => (await sendSuggestion(db.client(ai), { kind: 'purchases', group: null, reason: null, changes: [bought()] }, aiKey())).id

  it('connects an AI that can suggest, approves what it leaves, and undoes it', async () => {
    const ai = { ...w.me, client_id: 'new-ai' }
    await connectAgent(me, { clientId: ai.client_id, name: 'Helper', access: 'read' })
    await changeAccess(me, ai.client_id, 'suggest')
    expect(await loadAccess(db.client(ai))).toBe('suggest')
    const before = await loadLedger(me)
    const id = await send(ai)
    expect(await loadLedger(me)).toEqual(before)
    await approve(db, w.me, id)
    const [added] = (await loadLedger(me)).txns
    await updateTxn(me, added!.id, { confirmed: true })
    const conflicts = await loadConflicts(me, id)
    expect(conflicts).toMatchObject([{ id: added!.id, isOnlyChecked: true }])
    await undoCall(me, id, conflicts.map(({ table, id, now }) => ({ table, id, now, keep: false })))
    expect(await loadLedger(me)).toEqual(before)
    expect(await loadAgentCall(me, id)).toMatchObject({ agent: 'Helper', kept: 'none', undoneAt: expect.any(String) })
    expect((await loadSuggestions(me, [id]))[0]!.state).toBe('undone')
    expect((await exportRows(me)).ai_suggestions).toHaveLength(1)
  })
})

it('an AI that could make changes is one that can suggest, before the last migration and after', async () => {
  const db = await createDb({ upTo: BEFORE_LAST })
  const w = await seed(db)
  const me = db.client(w.me)
  const old = await db.connect(w.me, 'edit')
  const ai = db.client(old)
  const suggested = () => sendSuggestion(ai, { kind: 'plan', group: null, reason: null, changes: [{ type: 'move', to_job_id: w.rent, amount: 5 }] }, aiKey())
  const looks = async () => {
    expect(await loadAccess(ai)).toBe('suggest')
    expect(await loadAgents(me)).toMatchObject([{ clientId: old.client_id, access: 'suggest' }])
    expect((await suggested()).isNew).toBe(true)
  }
  await looks()
  await db.finish()
  await looks()
  await refused(assignMoney(ai, { fromJobId: null, toJobId: w.rent, amount: 5, date: DAY, key: 'k' }), 'allowed')
}, 60_000)

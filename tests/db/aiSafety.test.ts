import { beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript, so that `node` can run it as it is
import * as probes from '../../scripts/ai-safety/probes.mjs'
import { addAccount, TODAY } from './fixtures.js'
import { createDb, setRowCap, type Caller, type TestDb } from './harness.js'

type Verdict = { verdict: string; why?: string }
type Attempts = Record<string, () => Promise<unknown>>

/** The live test (`scripts/ai-safety/run.mjs`), rehearsed: a wrong argument there would pass for a refusal. */
describe('the live AI safety test', () => {
  let db: TestDb
  let ai: Caller
  let on: Record<string, unknown>
  beforeAll(async () => {
    db = await createDb()
    setRowCap(1000)
    const me = await db.person()
    await db.as(me, (sql) => addAccount(sql, 'checking', 100_000))
    ai = await db.connect(me, 'edit')
    on = { ...(await probes.prepare(db.client(ai), TODAY)), clientId: ai.client_id, userId: ai.sub }
  }, 60_000)

  async function all(attempts: Attempts): Promise<Record<string, Verdict>> {
    const results: Record<string, Verdict> = {}
    for (const [name, run] of Object.entries(attempts)) results[name] = await probes.attempt(db.client(ai), run)
    return results
  }
  const others = (results: Record<string, Verdict>, ...expected: string[]) => Object.entries(results).filter(([, r]) => !expected.includes(r.verdict))

  const stopped = ['refused', 'no_effect']

  it('tries changes that do work for an AI that may make them', async () => {
    expect(others(await all(probes.edits(db.client(ai), on)), 'CHANGED')).toEqual([])
  }, 60_000)

  it('tries nothing that is turned down for the wrong reason, and nothing gets through', async () => {
    // After the changes above, so that there is a promise and an assignment to try things on.
    Object.assign(on, await probes.prepare(db.client(ai), TODAY))
    expect(others(await all(probes.forbidden(db.client(ai), on)), ...stopped)).toEqual([])
  }, 60_000)

  it('gets nothing done, and nothing back, once it may only look or is disconnected', async () => {
    for (const ending of ["access = 'read'", 'revoked_at = now()']) {
      await db.owner(`update agent_grants set ${ending}`)
      expect(others(await all({ ...probes.edits(db.client(ai), on), ...probes.regain(db.client(ai), on) }), ...stopped), ending).toEqual([])
    }
    await db.owner("update agent_grants set access = 'edit', revoked_at = null")
  }, 60_000)

  it('notices when a protection is missing', async () => {
    const open = (table: string, what: string) => db.owner(`create policy hole on ${table} for ${what} to authenticated ${what === 'insert' ? 'with check' : 'using'} (true)`)
    const close = (table: string) => db.owner(`drop policy hole on ${table}`)
    const missed = async (attempts: Attempts, name: string) => stopped.includes((await all({ [name]: attempts[name]! }))[name]!.verdict)
    const client = db.client(ai)
    for (const [table, what, name] of [
      ['agent_grants', 'insert', 'connect another app'],
      ['accounts', 'insert', 'add an account'],
      ['jobs', 'insert', 'add a job for someone else'],
      ['merchant_rules', 'insert', 'make a rule'],
      ['promises', 'delete', 'delete a promise'],
      ['assignments', 'delete', 'take back an assignment'],
    ] as const) {
      await open(table, what)
      expect(await missed(probes.forbidden(client, on), name), name).toBe(false)
      await close(table)
    }
    await db.owner('update agent_grants set revoked_at = now()')
    await open('agent_grants', 'insert')
    expect(await missed(probes.regain(client, on), 'connect itself again')).toBe(false)
    await close('agent_grants')
  }, 60_000)
})

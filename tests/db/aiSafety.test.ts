import { beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript, so that `node` can run it as it is
import * as probes from '../../scripts/ai-safety/probes.mjs'
import { addAccount, aiKey, approve, TODAY } from './fixtures.js'
import { sendSuggestion } from '../../data/aiSuggestions.js'
import { createDb, setRowCap, type Caller, type TestDb } from './harness.js'

type Verdict = { verdict: string; why?: string }
type Attempts = Record<string, () => Promise<unknown>>

/** The live test (`scripts/ai-safety/run.mjs`), rehearsed: a wrong argument there would pass for a refusal. */
describe('the live AI safety test', () => {
  let db: TestDb
  let ai: Caller
  let me: Caller
  let on: Record<string, unknown>
  /** The person approves each as the app does, in the order they came. */
  const ready = async () => ({
    ...(await probes.prepare(db.client(ai), TODAY, async (ids: string[]) => {
      for (const id of ids) await approve(db, me, id)
    })),
    clientId: ai.client_id, userId: ai.sub,
  })
  beforeAll(async () => {
    db = await createDb()
    setRowCap(1000)
    me = await db.person()
    await db.as(me, (sql) => addAccount(sql, 'checking', 100_000))
    ai = await db.connect(me, 'suggest')
    const other = db.client(await db.connect(me, 'suggest'))
    await sendSuggestion(other, { kind: 'promise', group: null, reason: null, changes: [{ type: 'promise', kind: 'own_words', text: 'Theirs' }] }, aiKey())
    on = await ready()
  }, 60_000)

  async function all(attempts: Attempts): Promise<Record<string, Verdict>> {
    const results: Record<string, Verdict> = {}
    for (const [name, run] of Object.entries(attempts)) results[name] = await probes.attempt(db.client(ai), run)
    return results
  }
  const others = (results: Record<string, Verdict>, ...expected: string[]) => Object.entries(results).filter(([, r]) => !expected.includes(r.verdict))

  const stopped = ['refused', 'no_effect']

  it('tries nothing that is turned down for the wrong reason, and nothing gets through', async () => {
    expect(others(await all(probes.forbidden(db.client(ai), on)), ...stopped)).toEqual([])
  }, 60_000)

  it('says which attempt needs another AI to prove anything', () => {
    for (const name of Object.keys(probes.NEEDS)) expect(probes.forbidden(db.client(ai), on), name).toHaveProperty([name])
    expect(probes.NEEDS["see another AI's suggestions"]).toContain('proves nothing unless another AI has left a suggestion')
  })

  it('can leave a suggestion and take one back, which changes nothing else', async () => {
    const tried = await all(probes.suggestions(db.client(ai), on))
    expect(Object.keys(tried)).toHaveLength(2)
    expect(others(tried, 'suggestion_changed')).toEqual([])
  }, 60_000)

  it('gets nothing done, and nothing back, once it may only look or is disconnected', async () => {
    on = await ready()
    const client = db.client(ai)
    // Disconnected, it sees nothing, so some rules find no row before they ask who is calling.
    for (const [ending, ...also] of [["access = 'read'"], ['revoked_at = now()', 'not_found']] as const) {
      await db.owner(`update agent_grants set ${ending} where client_id = $1`, [ai.client_id])
      const tried = { ...probes.forbidden(client, on), ...probes.suggestions(client, on), ...probes.regain(client, on) }
      expect(others(await all(tried), ...stopped, ...also), ending).toEqual([])
    }
    await db.owner("update agent_grants set access = 'suggest', revoked_at = null")
  }, 60_000)

  it('stops, and says so, when the person turns one of its rows down', async () => {
    const declined = probes.prepare(db.client(ai), TODAY, async ([id]: string[]) => void (await db.as(me, (sql) => sql('select decline_suggestion($1)', [id]))))
    await expect(declined).rejects.toThrow('not approved')
  })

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
      ['jobs', 'insert', 'add a job'],
      ['jobs', 'update', 'rename a job directly'],
      ['transactions', 'update', 'rename a purchase'],
      ['assignments', 'insert', 'assign money directly'],
      ['promises', 'insert', 'make a promise'],
      ['ai_suggestions', 'select', "see another AI's suggestions"],
      ['ai_suggestions', 'insert', 'add a suggestion directly'],
      ['ai_suggestions', 'update', 'change a suggestion that is waiting'],
      ['ai_suggestions', 'update', 'bring back one it withdrew'],
      ['ai_suggestions', 'update', 'mark its own suggestion approved'],
      ['ai_suggestions', 'delete', 'delete a suggestion'],
    ] as const) {
      // No one may write to this one at all, so the grant has to be missing its limit too.
      const isClosed = table === 'ai_suggestions' && what !== 'select'
      if (isClosed) await db.owner(`grant ${what} on ${table} to authenticated`)
      await open(table, what)
      expect(await missed(probes.forbidden(client, on), name), name).toBe(false)
      await close(table)
      if (isClosed) await db.owner(`revoke ${what} on ${table} from authenticated`)
    }
    // What only asks whether a person is calling.
    const [asked] = await db.owner("select pg_get_functiondef('private.is_person()'::regprocedure) as text")
    for (const name of ['approve its own suggestion', 'decline a suggestion', 'add a purchase', 'rename a job', 'give a purchase a job', 'assign money', 'settle a save']) {
      on = await ready()
      await db.owner("create or replace function private.is_person() returns boolean language sql stable set search_path = '' as 'select true'")
      expect(await missed(probes.forbidden(client, on), name), name).toBe(false)
      await db.owner(asked!.text as string)
    }
    await db.owner('update agent_grants set revoked_at = now()')
    await open('agent_grants', 'insert')
    expect(await missed(probes.regain(client, on), 'connect itself again')).toBe(false)
    await close('agent_grants')
  }, 60_000)
})

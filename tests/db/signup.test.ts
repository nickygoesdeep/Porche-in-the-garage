import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { SIGNUPS_CLOSED } from '../../core/src/config.js'
import { refused } from './fixtures.js'
import { createDb, type Caller, type Row, type TestDb } from './harness.js'

let db: TestDb
beforeAll(async () => {
  db = await createDb()
}, 60_000)
beforeEach(async () => {
  await db.owner('delete from private.signup_allowlist')
  await db.owner('delete from private.signup_settings')
  await db.owner('insert into private.signup_settings default values')
})

/** What Supabase Auth sends, cut to what matters. */
const event = (user: Row | null) => ({ metadata: { name: 'before-user-created' }, ...(user && { user }) })
const ask = (user: Row | null) =>
  db.asAuth(async (sql) => (await sql('select private.before_user_created($1::jsonb) as answer', [JSON.stringify(event(user))]))[0]!.answer)
const askFor = (email: unknown) => ask({ id: randomUUID(), email, app_metadata: { provider: 'google' } })
const allow = (email: string) => db.owner('insert into private.signup_allowlist (email) values ($1)', [email])

const NO = { error: { http_code: 403, message: SIGNUPS_CLOSED } }
const YES = {}

describe('signing up', () => {
  it('is closed until someone opens it', async () => {
    expect(await db.owner('select signups_open from private.signup_settings')).toEqual([{ signups_open: false }])
    expect(await askFor('sam@example.test')).toEqual(NO)
  })

  it('lets in an address on the list, however either is written', async () => {
    await allow('  Sam.Lee@Example.TEST ')
    expect(await db.owner('select email from private.signup_allowlist')).toEqual([{ email: 'sam.lee@example.test' }])
    for (const email of ['sam.lee@example.test', 'SAM.LEE@EXAMPLE.TEST', 'Sam.Lee@example.test']) expect(await askFor(email), email).toEqual(YES)
    for (const email of ['samlee@example.test', 'sam.lee@example.test.evil.test', 'x@example.test', 'sam.lee%', '%']) expect(await askFor(email), email).toEqual(NO)
  })

  it('lets anyone in once it is open', async () => {
    await db.owner('update private.signup_settings set signups_open = true')
    expect(await askFor('anyone@example.test')).toEqual(YES)
  })

  it('stays closed when anything is missing or odd', async () => {
    for (const email of [null, '', ' ', 7, {}, undefined]) expect(await askFor(email), String(email)).toEqual(NO)
    expect(await ask(null)).toEqual(NO)
    expect(await db.asAuth(async (sql) => (await sql('select private.before_user_created(null) as answer'))[0]!.answer)).toEqual(NO)
    await db.owner('delete from private.signup_settings')
    expect(await askFor('sam@example.test')).toEqual(NO)
    await expect(db.owner('insert into private.signup_settings (signups_open) values (null)')).rejects.toThrow('not-null')
  })

  it('has one switch only, and no blank address', async () => {
    await expect(db.owner('insert into private.signup_settings default values')).rejects.toThrow('duplicate key')
    await expect(db.owner('insert into private.signup_settings (only_row) values (false)')).rejects.toThrow('check')
    for (const email of ['', '  ', 'no-at-sign']) await expect(allow(email)).rejects.toThrow('check')
    await allow('sam@example.test')
    await expect(allow('SAM@example.test')).rejects.toThrow('duplicate key')
  })
})

describe('the list and the switch', () => {
  it('can be read, changed or asked about by nobody who uses the app', async () => {
    const me = await db.person()
    const callers: [string, Caller | null][] = [
      ['signed out', null],
      ['a person', me],
      ['an AI that may suggest', await db.connect(me, 'suggest')],
    ]
    for (const [name, caller] of callers) {
      for (const text of [
        'select * from private.signup_allowlist', "insert into private.signup_allowlist (email) values ('x@example.test')",
        'delete from private.signup_allowlist', 'select * from private.signup_settings', 'update private.signup_settings set signups_open = true',
        "select private.before_user_created('{}')",
      ]) {
        await refused(db.as(caller, (sql) => sql(text)), /permission denied/).catch((error: Error) => {
          throw new Error(`${name}: ${text}: ${error.message}`)
        })
      }
    }
    const open = await db.owner(
      `select t, r, p from unnest(array['private.signup_allowlist', 'private.signup_settings']) t,
         unnest(array['anon', 'authenticated', 'service_role', 'authenticator']) r, unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p
       where has_table_privilege(r, t, p)`,
    )
    expect(open).toEqual([])
    const runs = await db.owner(
      `select r from unnest(array['anon', 'authenticated', 'service_role', 'authenticator', 'supabase_auth_admin']) r
       where has_function_privilege(r, 'private.before_user_created(jsonb)', 'execute')`,
    )
    expect(runs).toEqual([{ r: 'supabase_auth_admin' }])
  })

  it('can only be read by Supabase Auth, and have row security on', async () => {
    await refused(db.asAuth((sql) => sql('update private.signup_settings set signups_open = true')), 'permission denied')
    await refused(db.asAuth((sql) => sql("insert into private.signup_allowlist (email) values ('x@example.test')")), 'permission denied')
    expect(await db.owner("select relname from pg_class where relnamespace = 'private'::regnamespace and relkind = 'r' and not relrowsecurity")).toEqual([])
  })
})

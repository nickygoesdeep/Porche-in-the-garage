import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { PGlite, type Transaction } from '@electric-sql/pglite'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)

/**
 * What Supabase sets up before our migrations run. New public tables, sequences and functions are
 * granted to every API role, so a revoke we forget fails a test. Migrations run as an owner that is
 * not a superuser, and users are deleted by a role with no rights on our tables, as on Supabase.
 */
const SUPABASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create role authenticator nologin noinherit;
  create role supabase_auth_admin nologin;
  create role app_owner nologin bypassrls;
  grant anon, authenticated, service_role to app_owner, authenticator;
  -- PGlite's Postgres 17 starts in template1 with an outdated cached copy of that database's row. GRANT
  -- uses the copy and fails; a change to the row in the same transaction refreshes it first.
  do $$ begin
    execute format('alter database %I connection limit -1', current_database());
    execute format('grant create on database %I to app_owner', current_database());
  end $$;
  alter schema public owner to app_owner;
  grant usage on schema public to anon, authenticated, service_role;

  create schema auth authorization supabase_auth_admin;
  grant usage on schema auth to anon, authenticated, service_role, app_owner;
  set role supabase_auth_admin;
  create table auth.users (id uuid primary key);
  grant all on auth.users to app_owner;
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
    )::uuid
  $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')
    )::jsonb
  $$;
  reset role;

  alter default privileges for role app_owner in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges for role app_owner in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges for role app_owner in schema public grant all on functions to anon, authenticated, service_role;
`

/** Who is calling: a person, or an AI when there is a client id. */
export interface Caller {
  sub: string
  client_id?: string | null
}

export type Row = Record<string, any>
export type Sql = <T extends Row = Row>(text: string, params?: unknown[]) => Promise<T[]>

const sqlOf =
  (db: PGlite | Transaction): Sql =>
  async (text, params) =>
    (await db.query(text, params)).rows as never

export interface TestDb {
  /** One API request: a transaction as this caller, or signed out when null. */
  as<T>(caller: Caller | null, run: (sql: Sql) => Promise<T>): Promise<T>
  /** The same, but `ending` runs as a superuser after the caller's writes and before the commit. */
  asThen<T>(caller: Caller, run: (sql: Sql) => Promise<T>, ending: string): Promise<T>
  /** The table owner, who skips row security and grants. Triggers and checks still apply. */
  owner: Sql
  /** Moves the database's clock this far ahead of the real one, or back to it with 0. */
  setAhead(ms: number): Promise<void>
  /** As the role Supabase Auth has in the database, with no token. */
  asAuth<T>(run: (sql: Sql) => Promise<T>): Promise<T>
  /** Deletes a user with no token, as the role Supabase Auth uses unless another is given. */
  deleteUser(id: string, role?: 'supabase_auth_admin' | 'app_owner'): Promise<void>
  /** The real client library, talking to this database. `before` runs ahead of each request. */
  client(caller: Caller, before?: (request: Request) => Promise<void>): SupabaseClient
  /** One HTTP request to the database's API, answered as this caller, or as signed out when null. */
  api(caller: Caller | null, request: Request): Promise<Response>
  person(): Promise<Caller>
  /** An AI connected to this person. */
  connect(person: Caller, access: 'read' | 'edit' | 'suggest'): Promise<Caller>
  /** The migrations that `upTo` left out. */
  finish(): Promise<void>
}

/**
 * `before` puts rows there ahead of one migration, as they are in a database that has been in use. It runs as the owner.
 * `upTo` is the last migration to apply, for what has to work between two of them.
 */
export async function createDb({ before, upTo }: { before?: { file: string; run: (sql: Sql) => Promise<void> }; upTo?: string | undefined } = {}): Promise<TestDb> {
  const pg = new PGlite()
  // Supabase runs 17. From 18 on, queued triggers run as a different role, which our rules depend on.
  const [server] = (await pg.query<{ version: string }>("select current_setting('server_version_num') as version")).rows
  if (!/^17\d{4}$/.test(server!.version)) throw new Error(`These tests must run on Postgres 17, not ${server!.version}`)
  await pg.exec(SUPABASE)
  await pg.exec('set role app_owner')
  const files = readdirSync(MIGRATIONS).sort()
  for (const file of [before?.file, upTo]) if (file && !files.includes(file)) throw new Error(`There is no migration ${file}`)
  const now = upTo ? files.indexOf(upTo) + 1 : files.length
  const apply = async (some: string[]) => {
    for (const file of some) {
      if (file === before?.file) await before.run(sqlOf(pg))
      await pg.transaction((tx) => tx.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8')))
    }
  }
  await apply(files.slice(0, now))

  const request = <T>(caller: Caller | null, run: (sql: Sql) => Promise<T>, ending?: string): Promise<T> =>
    pg.transaction(async (tx) => {
      const claims = caller && { role: 'authenticated', ...caller }
      await tx.query("select set_config('request.jwt.claims', $1, true)", [claims ? JSON.stringify(claims) : ''])
      await tx.exec(`set local role ${caller ? 'authenticated' : 'anon'}`)
      const result = await run(sqlOf(tx))
      if (ending) await tx.exec(`set local role postgres; ${ending}`)
      return result
    }) as never
  const as: TestDb['as'] = (caller, run) => request(caller, run)

  const owner = sqlOf(pg)
  return {
    as,
    asThen: request,
    owner,
    async setAhead(ms) {
      await pg.transaction(async (tx) => {
        await tx.exec('set local role postgres; set local allow_system_table_mods = on')
        await tx.exec(`create or replace function pg_catalog.now() returns timestamptz language sql stable as $$
          select transaction_timestamp() + coalesce(nullif(current_setting('test.ahead', true), ''), '0')::interval $$`)
        // Whatever ran before this was planned with the real one.
        await tx.exec('discard plans')
        await tx.query("select set_config('test.ahead', $1, false)", [`${ms} milliseconds`])
      })
    },
    asAuth: (run) =>
      pg.transaction(async (tx) => {
        await tx.exec('set local role supabase_auth_admin')
        return run(sqlOf(tx))
      }) as never,
    async deleteUser(id, role = 'supabase_auth_admin') {
      await pg.transaction(async (tx) => {
        await tx.exec(`set local role ${role}`)
        await tx.query('delete from auth.users where id = $1', [id])
      })
    },
    client: (caller, before) =>
      createClient('http://localhost', 'test-key', {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          fetch: async (input, init) => {
            const request = new Request(input, init)
            await before?.(request)
            return respond((run) => as(caller, run), request)
          },
        },
      }),
    finish: () => apply(files.splice(now)),
    api: (caller, request) => respond((run) => as(caller, run), request),
    async person() {
      const sub = randomUUID()
      await owner('insert into auth.users (id) values ($1)', [sub])
      return { sub }
    },
    async connect(person, access) {
      const client_id = randomUUID()
      await as(person, (sql) =>
        sql('insert into agent_grants (client_id, client_name, access) values ($1, $2, $3)', [client_id, 'Test AI', access]),
      )
      return { ...person, client_id }
    },
  }
}

const NAME = /^[a-z_]+$/
const name = (text: string): string => {
  if (!NAME.test(text)) throw new Error(`Unexpected name in request: ${text}`)
  return text
}

/** The few requests our code makes, answered the way Supabase's API (PostgREST) does. */
async function respond(request: (run: (sql: Sql) => Promise<unknown>) => Promise<unknown>, req: Request): Promise<Response> {
  const url = new URL(req.url)
  const path = url.pathname.replace('/rest/v1/', '')
  const body = req.method === 'GET' ? null : await req.text()
  try {
    const result = await request((sql) =>
      path.startsWith('rpc/') ? callFunction(sql, name(path.slice(4)), body!) : queryTable(sql, req, name(path), url, body),
    )
    const wantsOne = req.headers.get('accept')?.includes('pgrst.object') ?? false
    if (wantsOne && Array.isArray(result) && result.length !== 1) {
      return Response.json({ code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object' }, { status: 406 })
    }
    return Response.json(wantsOne && Array.isArray(result) ? result[0] : result)
  } catch (error) {
    const { code, message, detail } = error as { code?: string; message: string; detail?: string }
    if (!code) throw error
    return Response.json({ code, message, details: detail ?? null, hint: null }, { status: 400 })
  }
}

async function callFunction(sql: Sql, fn: string, body: string): Promise<unknown> {
  const args = await sql<{ name: string; type: string }>(
    `select a.name, format_type(a.type, null) as type
     from pg_proc p, unnest(p.proargnames, p.proargtypes::oid[]) as a(name, type)
     where p.pronamespace = 'public'::regnamespace and p.proname = $1 and a.type is not null`,
    [fn],
  )
  const given = Object.keys(JSON.parse(body) as Row)
  const list = given.map((key) => {
    const arg = args.find((a) => a.name === key)
    if (!arg) throw Object.assign(new Error('Could not find the function'), { code: 'PGRST202' })
    return `${key} => ${arg.type === 'jsonb' ? `nullif($1::jsonb -> '${key}', 'null')` : `($1::jsonb ->> '${key}')::${arg.type}`}`
  })
  const [row] = await sql(`select to_json(public.${fn}(${list.join(', ')})) as result ${given.length ? '' : 'where $1::text is not null'}`, [body])
  return row!.result
}

/** The most rows a page can hold, whatever is asked for. */
export const ROW_CAP = 7
let rowCap = ROW_CAP
/** For tests with thousands of rows, where Supabase's usual 1,000 to a page is wanted. Returns how to put it back. */
export function setRowCap(rows: number): () => void {
  rowCap = rows
  return () => void (rowCap = ROW_CAP)
}

async function queryTable(sql: Sql, req: Request, table: string, url: URL, body: string | null): Promise<unknown> {
  const params: unknown[] = []
  const where: string[] = []
  const types = await sql(`select attname as name, format_type(atttypid, null) as type from pg_attribute where attrelid = $1::regclass and attnum > 0`, [
    `public.${table}`,
  ])
  for (const [key, value] of url.searchParams) {
    if (['select', 'order', 'limit', 'columns'].includes(key)) continue
    if (value === 'is.null') {
      where.push(`t.${name(key)} is null`)
      continue
    }
    const listed = /^in\.\(([^"]*)\)$/.exec(value)
    if (listed) {
      params.push(listed[1]!.split(','))
      where.push(`t.${name(key)}::text = any ($${params.length}::text[])`)
      continue
    }
    const [, op, operand] = /^(eq|gt|lt|like)\.(.*)$/.exec(value) ?? []
    if (!op) throw new Error(`Unexpected filter: ${key}=${value}`)
    params.push(operand)
    const type = types.find((c) => c.name === key)?.type
    if (!type) throw Object.assign(new Error('column does not exist'), { code: '42703' })
    where.push(`t.${name(key)} ${{ eq: '=', gt: '>', lt: '<', like: 'like' }[op as 'eq']} ($${params.length}::text)::${type}`)
  }
  const filter = where.length ? `where ${where.join(' and ')}` : ''
  const columns = (url.searchParams.get('select') ?? '*').split(/,(?![^(]*\))/).map((column) => {
    const embedded = /^([a-z_]+)\(([a-z_,]+)\)$/.exec(column)
    if (!embedded) return column === '*' ? 't.*' : `t.${name(column)}`
    const inner = embedded[2]!.split(',').map((c) => `'${name(c)}', e.${c}`)
    return `(select coalesce(json_agg(json_build_object(${inner.join(', ')})), '[]') from public.${embedded[1]} e
      where e.transaction_id = t.id) as ${embedded[1]}`
  })
  const rows = async (from: string, tail = '') =>
    (await sql(`select coalesce(json_agg(r), '[]') as result from (select ${columns.join(', ')} from ${from} t ${tail}) r`, params))[0]!.result

  if (req.method === 'GET') {
    const [order, direction] = url.searchParams.get('order')?.split('.') ?? []
    const limit = Math.min(Number(url.searchParams.get('limit') ?? rowCap), rowCap)
    return rows(`public.${table}`, `${filter} ${order ? `order by t.${name(order)} ${direction === 'desc' ? 'desc' : 'asc'}` : ''} limit ${limit}`)
  }
  const changed = async (write: string) => {
    // Without being asked for the rows, Supabase doesn't read them back, so the rules on reading have no say.
    if (!req.headers.get('prefer')?.includes('return=representation')) {
      await sql(write, params)
      return null
    }
    return (await sql(
      `with changed as (${write} returning *)
       select coalesce(json_agg(r), '[]') as result from (select ${columns.join(', ')} from changed t) r`,
      params,
    ))[0]!.result
  }
  if (req.method === 'POST') {
    const names = Object.keys(JSON.parse(body!) as Row).map(name).join(', ')
    params.push(body)
    return changed(`insert into public.${table} (${names}) select ${names} from jsonb_populate_record(null::public.${table}, $1::jsonb)`)
  }
  // Supabase refuses to change or delete every row at once.
  if (!filter) throw Object.assign(new Error('A WHERE clause is required'), { code: '21000' })
  if (req.method === 'DELETE') return changed(`delete from public.${table} t ${filter}`)
  if (req.method !== 'PATCH') throw new Error(`Unexpected method: ${req.method}`)
  const patch = JSON.parse(body!) as Row
  params.push(body)
  const set = Object.keys(patch).map((c) => `${name(c)} = (jsonb_populate_record(null::public.${table}, $${params.length}::jsonb)).${c}`)
  return changed(`update public.${table} t set ${set.join(', ')} ${filter}`)
}

import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { addAccount, addJob, addTransfer, addTxn, aiKey, assign, DAY, DENIED, daysAgo, insert, refused, seed, TODAY, type World } from './fixtures.js'
import { createDb, type Caller, type Row, type Sql, type TestDb } from './harness.js'

const TABLES = [
  'accounts', 'agent_actions', 'agent_grants', 'ai_suggestions', 'assignments', 'balance_snapshots', 'checkins', 'dismissed_suggestions', 'import_batches', 'jobs',
  'merchant_rules', 'profiles', 'promises', 'settled_keys', 'transaction_splits', 'transactions',
]
/** What the log and undo run with, so that a client's own settings can't make the two disagree. */
const FIXED_FORMATS =
  'search_path="",TimeZone=UTC,DateStyle=ISO, MDY,IntervalStyle=postgres,extra_float_digits=1,bytea_output=hex'
const FUNCTIONS = [
  'accept_bill', 'add_transactions', 'approve_suggestion', 'archive_job', 'assign_money', 'correct_balance', 'create_transfer', 'decline_suggestion', 'delete_transaction', 'finish_checkin',
  'give_jobs', 'import_transactions', 'keep_checkin_place', 'ledger_mark', 'link_transfer', 'my_access', 'propose_jobs', 'remove_transfer', 'save_splits', 'settle_write', 'suggest',
  'undo_agent_action', 'undo_conflicts', 'undo_import', 'update_job', 'update_transaction', 'update_transfer', 'withdraw_suggestion',
]
/** No caller may write to the table behind these, so they run with the owner's rights and check the caller themselves. */
const CHECK_THE_CALLER = ['decline_suggestion', 'suggest', 'withdraw_suggestion']
/** What an edit AI may do by writing straight to a table. Everything not listed is refused. */
const AI_MAY = {
  insert: ['assignments', 'jobs', 'promises', 'settled_keys', 'transaction_splits', 'transactions'],
  update: ['jobs', 'transactions'],
  delete: ['transaction_splits'],
}

let db: TestDb
let tables: string[]
let mine: World
let theirs: World
let reader: Caller
let editor: Caller
let revoked: Caller

const suggestMove = (w: World) =>
  `suggest('plan', null, null, '[{"type": "move", "to_job_id": "${w.rent}", "amount": 5}]', '${aiKey()}')`

/** At least one row in every table. */
async function fill(w: World) {
  await db.as(w.me, async (sql) => {
    await insert(sql, 'profiles', { timezone: 'America/New_York' })
    await insert(sql, 'balance_snapshots', { account_id: w.fund, date: DAY, balance: 5_000 })
    await insert(sql, 'import_batches', { account_id: w.checking })
    await sql("select settle_write('lost')")
    await insert(sql, 'dismissed_suggestions', { kind: 'transfer', about: 'a b' })
    await insert(sql, 'merchant_rules', { merchant: 'Corner Cafe', job_id: w.dining })
    await insert(sql, 'checkins', { due_date: daysAgo(1), started_at: new Date().toISOString() })
    await assign(sql, null, w.rent, 1_000)
  })
  const ai = await db.connect(w.me, 'edit')
  await db.as(ai, async (sql) => {
    await addTxn(sql, w.checking, -500)
    await insert(sql, 'promises', { kind: 'own_words', text: 'Call about the insurance', made_on: TODAY })
    await sql(`select ${suggestMove(w)}`)
  })
}

const count = async (sql: Sql, table: string) => (await sql(`select count(*)::int as n from ${table}`))[0]!.n as number
const attempt = async (who: Caller, text: string, params?: unknown[]): Promise<string | Row[]> => {
  try {
    return await db.as(who, (sql) => sql(text, params))
  } catch (error) {
    return (error as Error).message
  }
}

/** A row that a person could add to each table, so a refusal is about access and nothing else. */
const newRow = (w: World): Record<string, Row> => ({
  accounts: { name: 'New', kind: 'cash', start_date: DAY, start_balance: 0 },
  agent_actions: { call_id: randomUUID(), client_id: 'x', client_name: 'x', table_name: 'jobs', row_id: w.rent },
  agent_grants: { client_id: randomUUID(), client_name: 'x', access: 'edit' },
  ai_suggestions: { user_id: w.me.sub, client_id: 'x', client_name: 'x', group_id: randomUUID(), kind: 'plan', content: '[]', key: randomUUID(), sent_hash: 'x'.repeat(32) },
  assignments: { to_job_id: w.rent, amount: 1, date: DAY },
  balance_snapshots: { account_id: w.fund, date: DAY, balance: 1 },
  checkins: { due_date: '2026-02-01' },
  dismissed_suggestions: { kind: 'transfer', about: randomUUID() },
  import_batches: { account_id: w.checking },
  jobs: { name: 'New', kind: 'goal' },
  merchant_rules: { merchant: randomUUID(), job_id: w.rent },
  profiles: { timezone: 'UTC' },
  promises: { kind: 'own_words', text: 'Another', made_on: TODAY },
  settled_keys: { key: randomUUID() },
  transaction_splits: { transaction_id: randomUUID(), amount: 0 },
  transactions: { account_id: w.checking, date: DAY, amount: 0 },
})
const CHANGE: Record<string, string> = {
  accounts: "name = 'Changed'", agent_actions: 'undone_at = now()', agent_grants: "access = 'edit'", ai_suggestions: "state = 'approved'", assignments: 'amount = 2',
  balance_snapshots: 'balance = 2', checkins: 'started_at = now()', dismissed_suggestions: "about = 'x'", import_batches: 'account_id = account_id', jobs: "name = 'Changed'",
  merchant_rules: 'job_id = job_id', profiles: "timezone = 'UTC'", promises: "text = 'Changed'", settled_keys: 'saved = true', transaction_splits: 'job_id = null',
  transactions: "merchant = 'Changed'",
}

beforeAll(async () => {
  db = await createDb()
  const found = await db.owner(
    `select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'f') order by 1`,
  )
  tables = found.map((r) => r.name as string)
  mine = await seed(db)
  theirs = await seed(db)
  await fill(mine)
  await fill(theirs)
  reader = await db.connect(mine.me, 'read')
  editor = await db.connect(mine.me, 'edit')
  revoked = await db.connect(mine.me, 'edit')
  await db.as(mine.me, (sql) => sql('update agent_grants set revoked_at = now() where client_id = $1', [revoked.client_id]))
}, 60_000)

describe('every table', () => {
  it('is one of the sixteen, has row security on, and holds a row to test with', async () => {
    expect(tables).toEqual(TABLES)
    const open = await db.owner(
      `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`,
    )
    expect(open).toEqual([])
    for (const table of tables) expect(await db.as(mine.me, (sql) => count(sql, table)), table).toBeGreaterThan(0)
  })

  it('gives nothing to anyone but signed-in callers, and never more than reading and writing rows', async () => {
    const grants = await db.owner(
      `select c.relname, r.rolname, p.privilege from pg_class c
       cross join (values ('anon'), ('service_role'), ('authenticated')) r(rolname)
       cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p(privilege)
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
         and (r.rolname <> 'authenticated' or p.privilege in ('insert', 'update', 'truncate', 'references', 'trigger'))
         and has_table_privilege(r.rolname, c.oid, p.privilege)`,
    )
    expect(grants).toEqual([])
    const columns = await db.owner(
      `select table_name, column_name from information_schema.column_privileges
       where table_schema = 'public' and grantee in ('anon', 'service_role', 'PUBLIC')`,
    )
    expect(columns).toEqual([])
    const sequences = await db.owner(
      `select c.relname from pg_class c, unnest(array['anon', 'authenticated', 'service_role']) role
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' and has_sequence_privilege(role, c.oid, 'usage, select, update')`,
    )
    expect(sequences).toEqual([])
  })

  it('lets no one change whose row it is, its id or when it was made', async () => {
    const changeable = await db.owner(
      `select table_name, column_name from information_schema.column_privileges
       where table_schema = 'public' and grantee = 'authenticated' and privilege_type = 'UPDATE'
         and column_name in ('user_id', 'id', 'created_at', 'made_at')`,
    )
    expect(changeable).toEqual([])
    for (const table of tables) {
      expect(await attempt(mine.me, `update ${table} set user_id = $1`, [theirs.me.sub]), table).toMatch(DENIED)
    }
  })
})

describe('another user', () => {
  it('sees none of my rows and cannot add, change or delete any', async () => {
    const before = await Promise.all(tables.map((t) => db.owner(`select to_jsonb(t) as row from ${t} t where user_id = $1 order by 1`, [theirs.me.sub])))
    for (const table of tables) {
      const where = `where user_id = '${theirs.me.sub}'`
      expect(await attempt(mine.me, `select * from ${table} ${where}`), table).toEqual([])
      const row = { ...newRow(mine)[table], user_id: theirs.me.sub }
      expect(await attempt(mine.me, insertText(table, row), Object.values(row)), table).toMatch(/denied|row-level|not_found|invalid/)
      for (const text of [`update ${table} set ${CHANGE[table]} ${where} returning *`, `delete from ${table} ${where} returning *`]) {
        const result = await attempt(mine.me, text)
        if (typeof result === 'string') expect(result, text).toMatch(DENIED)
        else expect(result, text).toEqual([])
      }
    }
    const after = await Promise.all(tables.map((t) => db.owner(`select to_jsonb(t) as row from ${t} t where user_id = $1 order by 1`, [theirs.me.sub])))
    expect(after).toEqual(before)
  })

  it('cannot be pointed at from my own rows', async () => {
    const txn = await db.as(mine.me, (sql) => addTxn(sql, mine.checking, -100))
    const links: [string, Row][] = [
      ['balance_snapshots', { account_id: theirs.fund, date: DAY, balance: 1 }],
      ['jobs', { name: 'x', kind: 'debt', account_id: theirs.visa }],
      ['assignments', { to_job_id: theirs.rent, amount: 1, date: DAY }],
      ['assignments', { from_job_id: theirs.rent, amount: 1, date: DAY }],
      ['import_batches', { account_id: theirs.checking }],
      ['transactions', { account_id: theirs.checking, date: DAY, amount: 0 }],
      ['transaction_splits', { transaction_id: txn.id, job_id: theirs.rent, amount: 0 }],
      ['merchant_rules', { merchant: 'x', job_id: theirs.rent }],
      ['promises', { kind: 'pay_debt', account_id: theirs.visa, amount: 1, text: 'x', made_on: TODAY }],
    ]
    for (const [table, row] of links) {
      expect(await attempt(mine.me, insertText(table, row), Object.values(row)), table).toMatch(/foreign key|not_found|invalid/)
    }
    // Every link carries the user, so none can be forgotten here.
    const loose = await db.owner(
      `select conrelid::regclass::text as t, conname from pg_constraint c
       where contype = 'f' and connamespace = 'public'::regnamespace and confrelid <> 'auth.users'::regclass
         and not exists (select from pg_attribute a where a.attrelid = c.conrelid and a.attname = 'user_id' and a.attnum = any (c.conkey))`,
    )
    expect(loose).toEqual([])
  })
})

function insertText(table: string, row: Row): string {
  const names = Object.keys(row)
  return `insert into ${table} (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning *`
}

describe('callers with no active grant', () => {
  it('read and write nothing', async () => {
    const callers: [string, Caller][] = [
      ['revoked', revoked],
      ['never connected', { ...mine.me, client_id: randomUUID() }],
      ["another user's app", { ...mine.me, client_id: (await db.connect(theirs.me, 'edit')).client_id! }],
      ['empty client id', { ...mine.me, client_id: '' }],
      ['null client id', { ...mine.me, client_id: null }],
      ['no user', { sub: undefined as never }],
    ]
    for (const [name, caller] of callers) {
      for (const table of tables) {
        expect(await db.as(caller, (sql) => count(sql, table)), `${name}: ${table}`).toBe(0)
        const row = newRow(mine)[table]!
        expect(await attempt(caller, insertText(table, row), Object.values(row)), `${name}: ${table}`).toMatch(
          /denied|row-level|not_found|not_allowed|not-null/,
        )
      }
    }
  })

  it('signed out: not even allowed to ask', async () => {
    for (const table of tables) await refused(db.as(null, (sql) => sql(`select * from ${table}`)), 'permission denied')
    await refused(db.as(null, (sql) => sql('select private.ai_access()')), 'permission denied')
  })
})

describe('a connected AI', () => {
  it('reads what the person sees, but only its own active grant', async () => {
    for (const ai of [reader, editor]) {
      for (const table of tables.filter((t) => !t.startsWith('agent_') && t !== 'ai_suggestions')) {
        expect(await db.as(ai, (sql) => count(sql, table)), table).toBe(await db.as(mine.me, (sql) => count(sql, table)))
      }
      const grants = await db.as(ai, (sql) => sql('select client_id from agent_grants'))
      expect(grants).toEqual([{ client_id: ai.client_id }])
    }
  })

  it('sees only its own entries in the log', async () => {
    const [one, two] = [await db.connect(mine.me, 'edit'), await db.connect(mine.me, 'read')]
    await db.as(one, (sql) => addJob(sql, 'Mine to see'))
    const seen = (who: Caller) => db.as(who, (sql) => sql('select client_id from agent_actions'))
    expect(await seen(one)).toEqual([{ client_id: one.client_id }])
    expect(await seen(two)).toEqual([])
    expect((await seen(mine.me)).length).toBeGreaterThan(1)
  })

  it('writes only what its access allows, table by table', async () => {
    for (const [ai, may] of [[reader, { insert: [], update: [], delete: [] }], [editor, AI_MAY]] as const) {
      for (const table of tables) {
        const txn = await db.as(mine.me, (sql) => addTxn(sql, mine.checking, 0))
        const rows = newRow(mine)
        rows.transaction_splits!.transaction_id = txn.id
        await db.owner(`delete from promises where user_id = $1 and result = 'open'`, [mine.me.sub])
        const row = rows[table]!
        const added = await attempt(ai, insertAlone(table, row), Object.values(row))
        if ((may.insert as readonly string[]).includes(table)) expect(added, `insert ${table}`).toHaveLength(1)
        else expect(added, `insert ${table}`).toMatch(DENIED)

        await db.as(mine.me, (sql) => insert(sql, 'promises', { kind: 'own_words', text: 'x', made_on: TODAY })).catch(() => {})
        for (const [verb, text] of [['update', `update ${table} set ${CHANGE[table]}`], ['delete', `delete from ${table}`]] as const) {
          const result = await attempt(ai, `with done as (${text} where user_id = auth.uid() returning *) select count(*)::int as n from done`)
          const allowed = (may[verb] as readonly string[]).includes(table)
          if (allowed && verb === 'update') expect(result, `${verb} ${table}`).not.toEqual([{ n: 0 }])
          // Splits may be deleted only to be replaced, so on their own that fails the sum check.
          if (allowed && verb === 'delete') expect(result).toMatch(/splits_do_not_match/)
          if (!allowed && typeof result === 'string') expect(result, `${verb} ${table}`).toMatch(DENIED)
          if (!allowed && typeof result !== 'string') expect(result, `${verb} ${table}`).toEqual([{ n: 0 }])
        }
      }
    }
  })

  /** A transaction can't stand without splits, so it is added with one. */
  const insertAlone = (table: string, row: Row): string =>
    table !== 'transactions'
      ? insertText(table, row)
      : `with t as (${insertText(table, row)})
         insert into transaction_splits (transaction_id, amount) select id, amount from t returning *`

  it('may change only the merchant on a transaction, and put it back to not confirmed', async () => {
    const txn = await db.as(mine.me, (sql) => addTxn(sql, mine.checking, 0, { date: '2026-01-01' }))
    const set = (columns: string) => attempt(editor, `update transactions set ${columns} where id = $1 returning *`, [txn.id])
    expect(await set("merchant = 'Cafe', confirmed = false")).toHaveLength(1)
    for (const change of ['confirmed = true', 'date = date + 1', 'amount = 1', "description = 'x'", 'counted = true', 'transfer_id = gen_random_uuid()']) {
      expect(await set(change), change).toMatch('not_allowed')
    }
    for (const change of ['account_id = account_id', "source = 'manual'", "fingerprint = 'x'", 'import_batch_id = null']) {
      expect(await set(change), change).toMatch('permission denied')
    }
  })

  it('has its transactions marked as such, and cannot pass them off as imported', async () => {
    const add = (over: Row) => db.as(editor, (sql) => addTxn(sql, mine.checking, -1, over))
    expect((await add({ source: 'csv' })).source).toBe('ai')
    const [batch] = await db.as(mine.me, (sql) => sql('select id from import_batches'))
    await refused(add({ fingerprint: 'x' }), 'not_allowed')
    await refused(add({ external_id: 'x' }), 'not_allowed')
    await refused(add({ import_batch_id: batch!.id }), 'not_allowed')
    // A person can: approving what an AI suggested adds it with their rights.
    expect((await db.as(mine.me, (sql) => addTxn(sql, mine.checking, -1, { source: 'ai' }))).source).toBe('ai')
    expect((await db.as(mine.me, (sql) => addTxn(sql, mine.checking, -1))).source).toBe('manual')
  })

  it('cannot say how a promise turned out, or what it should have paid', async () => {
    await db.owner(`delete from promises where user_id = $1 and result = 'open'`, [mine.me.sub])
    const promise = { kind: 'pay_debt', account_id: mine.visa, amount: 5_000, text: '$50 to the Visa', made_on: TODAY }
    for (const extra of [{ result: 'kept', decided_by: 'user' }, { actual: 1 }, { pay_told: 1 }, { made_at: '2026-01-01' }]) {
      await refused(db.as(editor, (sql) => insert(sql, 'promises', { ...promise, ...extra })), 'permission denied')
    }
    const made = await db.as(editor, (sql) => insert(sql, 'promises', promise))
    expect(made).toMatchObject({ result: 'open', pay_told: 5_000 })
    expect(await attempt(editor, "update promises set result = 'kept', decided_by = 'user' where id = $1 returning *", [made.id])).toEqual([])
    await refused(db.as(editor, (sql) => insert(sql, 'promises', promise)), 'promises_one_open')
  })

  it('cannot hide or forge its log, or give itself more access', async () => {
    const other = await db.connect(mine.me, 'edit')
    await db.as(other, (sql) => addJob(sql, 'Logged'))
    expect(await attempt(other, 'delete from agent_actions')).toMatch('permission denied')
    expect(await attempt(other, "update agent_actions set client_name = 'x'")).toMatch('permission denied')
    expect(await attempt(other, 'update agent_actions set undone_at = now() returning *')).toEqual([])
    expect(await attempt(reader, "update agent_grants set access = 'edit' returning *")).toEqual([])
    expect(await attempt(mine.me, "update agent_actions set after = '{}'")).toMatch('permission denied')
  })
})

describe('grants', () => {
  it('allows one active grant per app, and takes effect on the next call', async () => {
    const ai = await db.connect(mine.me, 'read')
    const grant = { client_id: ai.client_id, client_name: 'Again', access: 'edit' }
    await refused(db.as(mine.me, (sql) => insert(sql, 'agent_grants', grant)), 'agent_grants_one_active')
    await db.as(mine.me, (sql) => sql('update agent_grants set revoked_at = now() where client_id = $1', [ai.client_id]))
    expect(await db.as(ai, (sql) => count(sql, 'accounts'))).toBe(0)
    await db.as(mine.me, (sql) => insert(sql, 'agent_grants', grant))
    await db.as(ai, (sql) => addJob(sql, 'Now it may'))
  })
})

describe('functions', () => {
  it('are exactly the listed ones, for signed-in callers only, with the caller’s own rights but for three', async () => {
    const found = await db.owner(
      `select proname, prosecdef, array_to_string(proconfig, ',') as config,
         has_function_privilege('anon', oid, 'execute') as anon, has_function_privilege('service_role', oid, 'execute') as service
       from pg_proc where pronamespace = 'public'::regnamespace order by 1`,
    )
    expect(found).toEqual(
      FUNCTIONS.map((proname) => ({
        proname, prosecdef: CHECK_THE_CALLER.includes(proname), config: ['ledger_mark', 'undo_agent_action', 'undo_conflicts'].includes(proname) ? FIXED_FORMATS : 'search_path=""', anon: false, service: false,
      })),
    )
  })

  it('run with the owner’s rights only for the grant lookup, the log and marking a suggestion approved or undone', async () => {
    const helpers = await db.owner(
      `select proname, prosecdef, array_to_string(proconfig, ',') as config,
         has_function_privilege('anon', oid, 'execute') as anon, has_function_privilege('authenticated', oid, 'execute') as signed_in
       from pg_proc where pronamespace = 'private'::regnamespace order by 1`,
    )
    expect(helpers.filter((f) => f.prosecdef).map((f) => f.proname)).toEqual(['ai_access', 'log_ai_write', 'mark_approved', 'mark_suggestion_undone'])
    expect(helpers.filter((f) => f.anon || f.config !== (f.proname === 'log_ai_write' ? FIXED_FORMATS : 'search_path=""'))).toEqual([])
    // Row policies call the lookup as the caller, so that one must stay callable. The rest need not.
    expect(helpers.filter((f) => !f.signed_in).map((f) => f.proname)).toEqual(
      ['before_user_created', 'can_suggest', 'hide_numbers', 'log_ai_write', 'tidy_changes', 'tidy_signup_address'],
    )
  })

  /** How `addTxn` leaves a row of -100. */
  const seen = (id: string) =>
    JSON.stringify({ id, date: DAY, amount: -100, description: 'Sample', merchant: '', confirmed: false, counted: true, debt_portion: 0, transfer_id: null, splits: [{ job_id: null, amount: -100 }] })
  const calls = (w: World, txn: string, transfer: string, batch: string, call: string, suggestion: string): Record<string, string> => ({
    accept_bill: `accept_bill('Gym', 5, null, 'monthly', 'monthly gym', 5, null, 'k-${randomUUID()}')`,
    add_transactions: `add_transactions('[{"account_id": "${w.checking}", "date": "${DAY}", "amount": -5}]', 'k-${randomUUID()}')`,
    approve_suggestion: `approve_suggestion('${suggestion}', 'x', 'x', '{}')`,
    archive_job: `archive_job('${w.dining}', 0)`,
    assign_money: `assign_money(null, '${w.rent}', 1, '${DAY}', 'k-${randomUUID()}')`,
    correct_balance: `correct_balance('${w.checking}', 200000, '${DAY}', 'k-${randomUUID()}')`,
    settle_write: `settle_write('k-${randomUUID()}')`,
    create_transfer: `create_transfer('${w.checking}', '${w.savings}', 5, '${DAY}', 'x', 0, 0, null, 'k-${randomUUID()}')`,
    // Before anything that changes the row, since it says what it was seen as.
    propose_jobs: `propose_jobs('[{"id": "${txn}", "splits": [{"job_id": "${w.rent}", "amount": -100}]}]', '[${seen(txn)}]')`,
    save_splits: `save_splits('${txn}', '[{"job_id": "${w.rent}", "amount": -100}]', null)`,
    finish_checkin: `finish_checkin('${TODAY}', '${TODAY}', null, null, 'k-${randomUUID()}')`,
    import_transactions: `import_transactions('${w.checking}', '[]', '{}', 'k-${randomUUID()}')`,
    decline_suggestion: `decline_suggestion('${suggestion}')`,
    delete_transaction: `delete_transaction('{"id": "${txn}"}')`,
    give_jobs: `give_jobs('[{"id": "${txn}", "splits": []}]', '[]')`,
    update_transfer: `update_transfer('${transfer}', '{"description": "x"}', '[]')`,
    keep_checkin_place: `keep_checkin_place('${daysAgo(-7)}', 'cover', null)`,
    ledger_mark: 'ledger_mark()',
    link_transfer: `link_transfer('${txn}', '${txn}', 0, 0, null)`,
    remove_transfer: `remove_transfer('${transfer}', true)`,
    suggest: suggestMove(w),
    undo_agent_action: `undo_agent_action('${call}')`,
    undo_conflicts: `undo_conflicts('${call}')`,
    undo_import: `undo_import('${batch}')`,
    update_job: `update_job('${w.rent}', '{"name": "Rent"}', null)`,
    update_transaction: `update_transaction('${txn}', '{"merchant": "x"}')`,
    withdraw_suggestion: `withdraw_suggestion('${suggestion}')`,
  })
  it('tell a caller what access it has', async () => {
    const access = async (who: Caller) => ((await attempt(who, 'select my_access() as access')) as Row[])[0]!.access
    expect(await access(mine.me)).toBe('person')
    expect(await access(editor)).toBe('edit')
    expect(await access(reader)).toBe('read')
    for (const who of [revoked, { ...mine.me, client_id: 'x' }, { ...mine.me, client_id: null }, { sub: undefined as never }]) {
      expect(await access(who)).toBeNull()
    }
  })

  // Not correct_balance or create_transfer: the rows they add are confirmed. Nor archive_job: only the person archives.
  const AI_CALLS = ['add_transactions', 'assign_money', 'propose_jobs', 'save_splits', 'settle_write', 'suggest', 'update_job', 'withdraw_suggestion']

  it('refuse other users, readers and revoked apps, and give an edit AI only its eight', async () => {
    const txn = await db.as(mine.me, (sql) => addTxn(sql, mine.checking, -100))
    const { id: transfer } = await db.as(mine.me, (sql) => addTransfer(sql, mine.checking, mine.savings, 100))
    const [batch] = await db.as(mine.me, (sql) => sql('select id from import_batches'))
    const [action] = await db.as(mine.me, (sql) => sql('select call_id from agent_actions limit 1'))
    const [suggestion] = (await attempt(editor, `select ${suggestMove(mine)} ->> 'id' as id`)) as Row[]
    const all = calls(mine, txn.id, transfer, batch!.id, action!.call_id, suggestion!.id)
    expect(Object.keys(all).toSorted()).toEqual(FUNCTIONS.filter((fn) => fn !== 'my_access'))
    await refused(db.as(null, (sql) => sql('select my_access()')), 'permission denied')
    for (const [fn, text] of Object.entries(all)) {
      await refused(db.as(null, (sql) => sql(`select ${text}`)), 'permission denied')
      for (const ai of [reader, revoked]) expect(await attempt(ai, `select ${text}`), fn).toMatch('not_allowed')
      const result = await attempt(editor, `select ${text}`)
      if (AI_CALLS.includes(fn)) expect(result, fn).toHaveLength(1)
      else expect(result, fn).toMatch('not_allowed')
      // These name nothing of mine, so another user just does their own.
      if (['accept_bill', 'finish_checkin', 'keep_checkin_place', 'ledger_mark', 'settle_write'].includes(fn)) continue
      // And these two are never for a person.
      const reason = ['suggest', 'withdraw_suggestion'].includes(fn) ? /not_allowed/ : /not_found|invalid/
      expect(await attempt(theirs.me, `select ${text}`), fn).toMatch(reason)
    }
  })
})

describe('ways around the rules', () => {
  it('are closed to an edit AI', async () => {
    const w = await seed(db)
    const ai = await db.connect(w.me, 'edit')
    const { id, out, in: arrived } = await db.as(w.me, (sql) => addTransfer(sql, w.checking, w.savings, 50))
    const tries: [string, RegExp][] = [
      ['truncate transactions cascade', /permission denied/],
      ['alter table transactions disable trigger all', /must be owner/],
      ['select private.log_ai_write()', /permission denied/],
      ['delete from auth.users', /permission denied/],
      ['select id from auth.users', /permission denied/],
      [`select private.unlink('${out.id}')`, /not_allowed/],
      [`insert into transaction_splits (transaction_id, amount) values ('${arrived.id}', 50)`, /invalid_transfer/],
      [`insert into jobs (user_id, name, kind) values ('${theirs.me.sub}', 'x', 'goal')`, /row-level security/],
      [`insert into jobs (name, kind, key) values ('x', 'goal', 'k') on conflict (user_id, key) do update set user_id = '${theirs.me.sub}'`, /permission denied/],
      [`with t as (insert into transactions (account_id, date, amount, transfer_id) values ('${w.checking}', '${DAY}', -5, '${id}') returning id)
        insert into transaction_splits (transaction_id, amount) select id, -5 from t`, /invalid_transfer/],
    ]
    for (const [text, reason] of tries) {
      expect(await attempt(ai, text), text).toMatch(reason)
    }
    // The tests connect as a superuser, who may take any role, so these are asked of the API's role itself.
    const [may] = await db.owner(
      `select pg_has_role('authenticated', 'app_owner', 'member') as "own", pg_has_role('authenticated', 'service_role', 'member') as "serve",
         has_parameter_privilege('authenticated', 'session_replication_role', 'set') as "skip triggers"`,
    )
    expect(may).toEqual({ own: false, serve: false, 'skip triggers': false })
  })

  it('are closed to an app that lost its access, even for what it already did', async () => {
    const ai = await db.connect(mine.me, 'edit')
    const call = `select assign_money(null, '${mine.rent}', 1, '${DAY}', 'replayed')`
    expect(await attempt(ai, call)).toHaveLength(1)
    await db.as(mine.me, (sql) => sql('update agent_grants set revoked_at = now() where client_id = $1', [ai.client_id]))
    expect(await attempt(ai, call)).toMatch('not_allowed')
    expect(await attempt(reader, call)).toMatch('not_allowed')
  })

  it('show another user nothing through the helpers', async () => {
    const [figures] = (await attempt(theirs.me, `select private.account_balance('${mine.checking}') as balance, (select available from private.jobs_available() where job_id = '${mine.rent}') as job`)) as Row[]
    expect(figures).toEqual({ balance: null, job: null })
  })
})

describe('deleting the user', () => {
  it.each(['supabase_auth_admin', 'app_owner'] as const)('as %s removes every row, whatever state it is in', async (role) => {
    const w = await seed(db)
    await fill(w)
    await db.as(w.me, async (sql) => {
      await assign(sql, null, w.visaDebt, 10_000)
      await addTransfer(sql, w.checking, w.visa, 10_000, { in: { debt_portion: 10_000 }, splits: [[w.visaDebt, -10_000]] })
      await insert(sql, 'checkins', { due_date: TODAY, finished_on: TODAY })
      await addAccount(sql, 'cash', 0, { archived: true })
    })
    await db.owner(`update promises set made_on = made_on - 5, made_at = made_at - interval '5 days' where user_id = $1`, [w.me.sub])
    await db.as(w.me, (sql) => sql("update promises set result = 'kept', decided_by = 'user'"))
    await db.deleteUser(w.me.sub, role)
    expect(await db.owner('select 1 from auth.users where id = $1', [w.me.sub])).toEqual([])
    for (const table of tables) {
      expect(await db.owner(`select 1 from ${table} where user_id = $1`, [w.me.sub]), table).toEqual([])
    }
    expect(await db.as(theirs.me, (sql) => count(sql, 'accounts'))).toBeGreaterThan(0)
  })

  it('reaches every table there is, now and later', async () => {
    const owned = await db.owner(
      `select c.oid::regclass::text as t, exists (
         select from pg_constraint k join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id'
         where k.conrelid = c.oid and k.contype = 'f' and k.confrelid = 'auth.users'::regclass and k.confdeltype = 'c' and k.conkey = array[a.attnum]
       ) as goes_too
       from pg_class c where c.relkind in ('r', 'p') and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) order by 1`,
    )
    // These two say who may sign up. They belong to the app, not to anyone who uses it.
    expect(owned.filter((r) => !r.goes_too).map((r) => r.t)).toEqual(['private.signup_allowlist', 'private.signup_settings'])
  })

  it('is the only delete that skips the checks: the owner is held to them too', async () => {
    const { out, id } = await db.as(theirs.me, (sql) => addTransfer(sql, theirs.checking, theirs.savings, 100))
    await refused(db.owner('delete from transactions where id = $1', [out.id]), 'invalid_transfer')
    await db.owner('delete from transactions where transfer_id = $1', [id])
  })
})

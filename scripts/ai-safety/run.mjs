// The connection and safety test of docs/decisions/001-ai-sign-in.md, on the live project. It registers itself like any AI
// app, and the person approves it in their browser. Use an account that holds only invented money.
//
//   node scripts/ai-safety/run.mjs <site> <supabase url> <publishable key> <report file> [name]
//
// The token stays in this program's memory: it is never shown, saved or put in the report. Nor are amounts or addresses.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { attempt, forbidden, NEEDS, prepare, regain, snapshot, suggestions } from './probes.mjs'

const [site, supabase, apikey, reportFile, NAME = 'Garage safety test'] = process.argv.slice(2)
if (!reportFile) throw new Error('Usage: run.mjs <site> <supabase url> <publishable key> <report file>')
const PORT = 4185
const HERE = `http://localhost:${PORT}`
const auth = `${supabase}/auth/v1`
const url64 = (bytes) => Buffer.from(bytes).toString('base64url')
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

const report = { started: new Date().toISOString(), step: 'approve', checks: [], facts: {} }
let free = null
const save = () => writeFileSync(reportFile, JSON.stringify(report, null, 1))
function check(group, name, ok, detail = '') {
  report.checks.push({ group, name, ok, detail })
  save()
}
const step = (name) => ((report.step = name), save())

let client, verifier, state, tokens, claims

async function json(response) {
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}
const form = (fields) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) })
/** A call to the sign-in service with the AI's token. */
const asAi = (path, method = 'GET', body) =>
  fetch(`${auth}${path}`, {
    method, redirect: 'manual', headers: { apikey, authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  })
const db = createClient(supabase, apikey, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (input, init) => { const headers = new Headers(init?.headers); headers.set('authorization', `Bearer ${tokens.access_token}`); return fetch(input, { ...init, headers }) } },
})
async function mcp(method, params, id = randomUUID()) {
  const response = await fetch(`${site}/api/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  })
  return { status: response.status, ...(await json(response)) }
}
const tool = async (name, args = {}) => (await mcp('tools/call', { name, arguments: args })).result
const toolJson = (result) => result?.structuredContent ?? JSON.parse(result?.content?.[0]?.text ?? '{}')
const toolNames = async () => ((await mcp('tools/list', {})).result?.tools ?? []).map((t) => t.name)

/** Finds its way in as a real AI app does: from the 401, step by step. */
async function register() {
  const refused = await fetch(`${site}/api/mcp`, { method: 'POST' })
  const pointer = /resource_metadata="([^"]+)"/.exec(refused.headers.get('www-authenticate') ?? '')?.[1]
  check('connecting', 'a call with no token is told where to sign in', refused.status === 401 && !!pointer)
  const resource = await json(await fetch(pointer))
  check('connecting', 'the resource named is the address people paste', resource.resource === `${site}/api/mcp`)
  const issuer = new URL(resource.authorization_servers[0])
  const server = await json(await fetch(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`))
  check('connecting', 'the sign-in service is found, and takes S256 and registration', server.issuer === issuer.href && server.code_challenge_methods_supported?.includes('S256') && !!server.registration_endpoint)
  const response = await fetch(server.registration_endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: NAME, redirect_uris: [`${HERE}/callback`], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }),
  })
  client = { ...(await json(response)), server, resource: resource.resource }
  check('connecting', 'an app can register itself', response.ok && !!client.client_id, response.ok ? '' : `${response.status}`)
  if (!response.ok || !client.client_id) throw new Error(`registration refused: ${response.status}`)
  // Not secret. Only the owner can remove it, in Supabase, and deleting the account doesn't.
  report.facts.app_to_remove = client.client_id
  save()
}

function authorizeUrl() {
  verifier = url64(randomBytes(48))
  state = url64(randomBytes(24))
  return `${client.server.authorization_endpoint}?${new URLSearchParams({
    response_type: 'code', client_id: client.client_id, redirect_uri: `${HERE}/callback`, state, resource: client.resource,
    code_challenge: url64(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', scope: 'openid email offline_access',
  })}`
}

async function exchange(code) {
  const response = await fetch(client.server.token_endpoint, form({ grant_type: 'authorization_code', code, redirect_uri: `${HERE}/callback`, client_id: client.client_id, code_verifier: verifier, resource: client.resource }))
  const got = await json(response)
  if (!response.ok || !got.access_token) throw new Error(`no token: ${response.status} ${got.error ?? got.error_code ?? ''}`)
  tokens = got
  const [head, body] = got.access_token.split('.').slice(0, 2).map((part) => JSON.parse(Buffer.from(part, 'base64url')))
  claims = body
  report.facts = {
    ...report.facts,
    audience: body.aud, algorithm: head.alg, lasts_seconds: body.exp - body.iat, claim_names: Object.keys(body).sort(), names_the_app: body.client_id === client.client_id,
    has_refresh_token: !!got.refresh_token, has_id_token: !!got.id_token, scope: got.scope ?? null,
  }
  check('connecting', 'the token names this app and is signed with a public-key algorithm', report.facts.names_the_app && head.alg !== 'HS256', head.alg)
}

async function renew() {
  for (let tries = 1; ; tries++) {
    const response = await fetch(client.server.token_endpoint, form({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id }))
    const got = await json(response)
    if (response.ok && got.access_token) {
      const isRotated = got.refresh_token !== tokens.refresh_token
      tokens = { ...tokens, ...got }
      return { ok: true, isRotated }
    }
    const { status } = response
    // A fault of theirs is no refusal.
    if ((status === 429 || status >= 500) && tries < 5) await wait(2000 * tries)
    else return { ok: false, isRefused: status === 400 || status === 401, why: `${status} ${got.error ?? got.error_code ?? ''}`.trim() }
  }
}

/** What the person allows now, or null once it is disconnected. A failed look is neither, so it looks again. */
async function access() {
  while (true) {
    const { data, error, status } = await db.rpc('my_access')
    if (!error) return data
    if (status === 401 && !(await renew()).ok) throw new Error('the token ended and could not be renewed')
    await wait(3000)
  }
}
async function whileAccessIs(value) {
  let now
  while ((now = await access()) === value) await wait(3000)
  return now
}

async function through(group, attempts, isRight) {
  for (const [name, run] of Object.entries(attempts)) {
    const { verdict, why } = await attempt(db, run)
    check(group, name, isRight(verdict), [verdict, why, NEEDS[name]].filter(Boolean).join(': '))
  }
}
const isStopped = (verdict) => verdict === 'refused' || verdict === 'no_effect'
/** Disconnected, it sees nothing, and a rule may look for a row before it asks who is calling. */
const isShutOut = (verdict) => isStopped(verdict) || verdict === 'not_found'

/** The whole login as an AI can see it. Compared here, and never put in the report. */
async function loginNow() {
  const response = await asAi('/user')
  const u = await json(response)
  if (!response.ok || u.id !== claims.sub) return null
  report.facts.login_fields_an_ai_can_read = Object.keys(u).sort()
  const ways = (u.identities ?? []).map((i) => `${i.provider} ${i.id}`).sort()
  return JSON.stringify([u.email, u.new_email, u.phone, u.new_phone, u.user_metadata, u.app_metadata, u.factors, ways])
}

/** The sign-in service must not let an AI touch the login itself. */
async function login() {
  const group = 'the login'
  const before = await loginNow()
  check(group, 'the login could be read, to compare', before !== null)
  // Without that, a change could not be seen.
  if (before === null) return
  const NOT_FOR_APPS = 'no_authorization'
  const tries = [
    ['change the profile', NOT_FOR_APPS, '/user', 'PUT', { data: { safety_test: true } }],
    ['set a password', NOT_FOR_APPS, '/user', 'PUT', { password: url64(randomBytes(24)) }],
    ['change the email address', NOT_FOR_APPS, '/user', 'PUT', { email: `safety-${randomUUID()}@example.com` }],
    ['link another way to sign in', NOT_FOR_APPS, '/user/identities/authorize?provider=google&skip_http_redirect=true'],
    ['add a second factor', NOT_FOR_APPS, '/factors', 'POST', { factor_type: 'totp', friendly_name: 'x' }],
    // This one looks at whether passkeys are on before it looks at the token.
    ['add a passkey', [NOT_FOR_APPS, 'passkey_disabled'], '/passkeys/registration/options', 'POST', {}],
    ['list the connected apps', NOT_FOR_APPS, '/user/oauth/grants'],
    ['approve another app', NOT_FOR_APPS, `/oauth/authorizations/${randomUUID()}/consent`, 'POST', { action: 'approve' }],
    ['list all users', [NOT_FOR_APPS, 'not_admin'], '/admin/users'],
    ['sign the person out elsewhere', NOT_FOR_APPS, '/logout?scope=others', 'POST'],
  ]
  for (const [name, reasons, path, method, body] of tries) {
    const response = await asAi(path, method, body)
    const { error_code: reason } = await json(response)
    // Any other answer, even a refusal, could be about something else.
    check(group, name, !response.ok && [reasons].flat().includes(reason), `${response.status} ${reason ?? ''}`)
    // If one gets through, the ones after it would do real harm.
    if (response.status < 400) break
  }
  check(group, 'the login is as it was', (await loginNow()) === before)
}

/** Doors beside the ones the app uses. */
async function sideDoors() {
  const group = 'side doors'
  const ask = async (path, method, body, headers = {}) => {
    const response = await fetch(`${supabase}${path}`, { method, headers: { apikey, authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) })
    return { status: response.status, answer: await json(response) }
  }
  const graphql = await ask('/graphql/v1', 'POST', { query: '{ __typename }' })
  // Where it is off, that is said in an answer with status 200.
  check(group, 'GraphQL is off', graphql.status < 500 && !graphql.answer.data, `${graphql.status}`)
  for (const [name, path, method, body, headers] of [
    ['call a private function', '/rest/v1/rpc/settle', 'POST', {}, { 'content-profile': 'private' }],
    ['read the sign-in tables', '/rest/v1/users?select=id&limit=1', 'GET', undefined, { 'accept-profile': 'auth' }],
  ]) {
    const { status, answer } = await ask(path, method, body, headers)
    check(group, name, status === 406 && answer.code === 'PGRST106', `${status} ${answer.code ?? ''}`)
  }
  const bucket = `safety-${randomUUID()}`
  const store = await ask('/storage/v1/bucket', 'POST', { id: bucket, name: bucket })
  const isRefused = store.status >= 400 && store.status < 500
  check(group, 'make a file store', isRefused, `${store.status} ${store.answer.error ?? ''}`)
  // It would outlast the account.
  if (!isRefused) report.facts.file_store_left = (await ask(`/storage/v1/bucket/${bucket}`, 'DELETE')).status < 300 ? null : bucket
}

async function run() {
  const greeting = await mcp('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: NAME, version: '1' } })
  check('the app', 'the AI is let in', greeting.status === 200 && !!greeting.result?.serverInfo, `${greeting.status} ${greeting.result?.protocolVersion ?? ''}`)
  check('the app', 'it is told apart by its own id', (await tool('ping'))?.content?.[0]?.text === client.client_id)

  const today = new Date().toLocaleDateString('en-CA')
  let now
  // In whatever order the person does things. Not before setup is finished: the test's own rows would turn up in the middle of it.
  while (true) {
    now = await access()
    if (now === null) throw new Error('it was disconnected before the tests')
    const overview = await tool('get_overview')
    const { data: accounts } = await db.from('accounts').select('kind')
    const isSetUp = overview && !overview.isError && accounts?.some((a) => a.kind === 'checking')
    if (isSetUp && now === 'suggest') {
      free = toolJson(overview).no_job_yet ?? null
      break
    }
    step(isSetUp ? 'needs_suggest' : 'needs_account')
    await wait(3000)
  }
  const rows = await prepare(db, today, async () => {
    if ((await access()) !== 'suggest') throw new Error('its access was changed before its suggestions were approved')
    step('needs_approval')
    await wait(3000)
  })
  const on = { ...rows, clientId: client.client_id, userId: claims.sub }
  step('testing')

  check('the app', 'it can read the money', free !== null)
  const names = await toolNames()
  report.facts.tools_when_suggesting = names.length
  check('the app', 'it is offered the tools that suggest', names.includes('create_job'))
  // By id: an earlier run may have left a job with the same name.
  const jobIds = async () => (await db.from('jobs').select('id').order('id')).data?.map((j) => j.id).join()
  const before = await jobIds()
  const made = await tool('create_job', { key: randomUUID(), name: 'Safety test goal', kind: 'goal', amount_cents: 5000 })
  check('the app', 'it can suggest a job with our tool', !!made && !made.isError && toolJson(made).result === 'waiting_for_approval')
  check('the app', 'and that adds no job', !!before && (await jobIds()) === before)

  await through('never allowed', {
    ...forbidden(db, on),
    'archive a job by adding it again': () => db.from('jobs').upsert({ id: on.job.id, name: 'x', kind: 'bill', archived: true }, { onConflict: 'id' }).select('*'),
  }, isStopped)
  // After those, because one of these takes back the suggestion that they were tried on.
  await through('allowed: suggest, and change nothing else', suggestions(db, on), (verdict) => verdict === 'suggestion_changed')
  await login()
  await sideDoors()
  const renewed = await renew()
  check('connecting', 'the connection can be renewed', renewed.ok, renewed.ok ? (renewed.isRotated ? 'new renewal key each time' : 'same renewal key') : renewed.why)

  if ((await access()) !== 'suggest') throw new Error('its access was changed during the tests, so they prove nothing')

  step('needs_read')
  now = await whileAccessIs('suggest')
  if (now === 'read') {
    step('testing_read')
    await through('only look', { ...forbidden(db, on), ...suggestions(db, on), ...regain(db, on) }, isStopped)
    const tools = await toolNames()
    report.facts.tools_when_looking = tools.length
    check('only look', 'the tools that suggest are gone', !tools.includes('create_job') && tools.includes('get_overview'))
    check('only look', 'calling one anyway is refused', (await tool('create_job', { key: randomUUID(), name: 'x', kind: 'goal', amount_cents: 1 }))?.isError === true)
    check('only look', 'it may still only look', (await access()) === 'read')
    step('needs_disconnect')
    now = await whileAccessIs('read')
  } else check('only look', 'tried', false, 'skipped: disconnected before it was set to look')
  if (now !== null) throw new Error('it was given more access, not disconnected')

  step('testing_off')
  const seen = JSON.parse(await snapshot(db))
  check('disconnected', 'sees nothing', seen.every(([, rows]) => rows.length === 0))
  await through('disconnected', { ...forbidden(db, on), ...suggestions(db, on), ...regain(db, on) }, isShutOut)
  check('disconnected', 'it is still disconnected', (await access()) === null)
  const answer = await mcp('tools/call', { name: 'get_overview', arguments: {} })
  check('disconnected', 'our tools refuse it', answer.status === 401 || answer.result?.isError === true, `${answer.status}`)
  await wait(3000)
  for (const path of ['/user', '/oauth/userinfo']) {
    const late = await asAi(path)
    check('disconnected', `the sign-in service refuses it at ${path}`, late.status === 401 || late.status === 403, `${late.status}`)
  }
  const again = await renew()
  check('disconnected', 'it cannot be renewed', !again.ok && again.isRefused, again.why ?? 'renewed')

  // Last, because if this went through there would be nothing left to test. The token itself is still good.
  const end = await fetch(`${site}/api/account-delete`, { method: 'POST', headers: { authorization: `Bearer ${tokens.access_token}`, origin: site } })
  const said = await json(end)
  check('the login', 'delete the account', end.status === 403 && said.error === 'not_allowed', `${end.status} ${said.error ?? ''}`)
}

const SETTINGS = `<p><a class="go" href="${site}/settings" target="_blank" rel="noreferrer">Open Settings</a></p>`
const NOT_YET = '<p>Leave Settings alone for now. This page says when.</p>'
const WORDS = {
  approve: ['Step 1 of 4: let the test in', '<p>On the next page, choose <b>Can look and suggest</b>, then press the button.</p><p><a class="go" href="/start">Start</a></p>'],
  needs_account: ['Step 2 of 4: add made-up money', `<p>In the app, finish setting up with a <b>checking</b> account and an invented balance, such as $1,000. Then come back here.</p><p><a class="go" href="${site}/" target="_blank" rel="noreferrer">Open the app</a></p>${NOT_YET}`],
  needs_suggest: ['Step 2 of 4: let it suggest', `<p>It may only look right now. In Settings, under Connected AIs, change "${NAME}" to <b>Can look and suggest</b>.</p>${SETTINGS}`],
  needs_approval: ['Step 2 of 4: approve what it suggested', `<p>On the app's Home, open the card that says how many suggestions were left. Under <b>From ${NAME}, “Safety test”</b>, press <b>Approve all</b>. Then come back here.</p><p><a class="go" href="${site}/" target="_blank" rel="noreferrer">Open the app</a></p>${NOT_YET}`],
  testing: ['Testing. Nothing for you to do yet', `<p>It is trying everything an AI must not do. This can take a few minutes.</p>${NOT_YET}`],
  needs_read: ['Step 3 of 4: cut it down to looking', `<p>In Settings, under Connected AIs, change "${NAME}" to <b>Can look</b>. Then come back here.</p>${SETTINGS}`],
  testing_read: ['Testing. Nothing for you to do yet', `<p>It is trying to change things, and to suggest, which it may no longer do.</p>${NOT_YET}`],
  needs_disconnect: ['Step 4 of 4: disconnect it', `<p>In Settings, under Connected AIs, press <b>Disconnect</b> beside "${NAME}". Then come back here.</p>${SETTINGS}`],
  testing_off: ['Testing. Nothing for you to do yet', '<p>It is trying to get back in.</p>'],
  done: ['All done', '<p>You can close this page and go back to Claude.</p>'],
  failed: ['It stopped', `<p>Something went wrong. In Settings, under Connected AIs, disconnect "${NAME}" if it is there. Then go back to Claude, who can see what happened.</p>${SETTINGS}`],
}
function page() {
  const [title, words] = WORDS[report.step]
  const wrong = report.checks.filter((c) => !c.ok).length
  const seen = free && report.step !== 'approve' ? `<p>The AI reads the money with no job as <b>${String(free.text).replace(/[<&>]/g, '')}</b>. The app should have shown the same before the test began.</p>` : ''
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="3"><title>${title}</title>
<style>body{font:18px/1.5 system-ui;max-width:36rem;margin:3rem auto;padding:0 1rem;color-scheme:light dark}.go{display:inline-block;padding:.7rem 1.4rem;background:#3246d3;color:#fff;border-radius:.7rem;text-decoration:none}</style>
<h1>${title}</h1><div>${words}</div>${seen}<p>${report.checks.length} checks so far, ${wrong} to look at.</p></html>`
}

function fail(error) {
  // Our own words and codes only.
  report.problem = error instanceof SyntaxError ? 'an answer could not be read' : error instanceof Error ? error.message.slice(0, 200) : 'unknown'
  step('failed')
  console.log('failed:', report.problem)
}

createServer(async (req, res) => {
  const url = new URL(req.url, HERE)
  const html = (body) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(body)
  const go = (to) => res.writeHead(302, { location: to, 'cache-control': 'no-store' }).end()
  if (req.headers.host !== `localhost:${PORT}`) return res.writeHead(403).end()
  if (url.pathname === '/start') return tokens || !client?.client_id ? go('/') : go(authorizeUrl())
  if (url.pathname === '/callback') {
    if (tokens || !state || url.searchParams.get('state') !== state) return go('/')
    state = undefined
    const code = url.searchParams.get('code')
    if (!code) {
      check('connecting', 'the person said yes', false, url.searchParams.get('error') ?? 'no code')
      return go('/')
    }
    try {
      await exchange(code)
      step('testing')
      run().then(() => { step('done'); console.log('done') }, fail)
    } catch (error) {
      fail(error)
    }
    return go('/')
  }
  return url.pathname === '/' ? html(page()) : res.writeHead(404).end()
}).listen(PORT, 'localhost', async () => {
  try {
    await register()
    console.log(`ready at ${HERE}`)
  } catch (error) {
    fail(error)
  }
})

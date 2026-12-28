import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import mcp, { handleMcp } from '../../api/mcp.js'
import { APP_NAME } from '../../core/src/config.js'
import { AUDIENCE, ORIGIN, stubServerEnv, testKeys } from './token.js'

let t: Awaited<ReturnType<typeof testKeys>>
beforeAll(async () => {
  t = await testKeys()
})
beforeEach(() => {
  stubServerEnv()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function rpc(method: string, params: object, token?: string) {
  return new Request(`${ORIGIN}/api/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
}

const initialize = (token?: string) =>
  rpc(
    'initialize',
    { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
    token,
  )

describe('/api/mcp', () => {
  it('initializes a session-less server', async () => {
    const res = await handleMcp(initialize(await t.token()), t.keys)
    expect(res.status).toBe(200)
    expect(res.headers.get('mcp-session-id')).toBeNull()
    expect(await res.json()).toMatchObject({ result: { serverInfo: { name: APP_NAME } } })
  })

  it('returns the caller client id from ping', async () => {
    const token = await t.token({ client_id: 'claude-123', aud: AUDIENCE })
    const res = await handleMcp(rpc('tools/call', { name: 'ping', arguments: {} }, token), t.keys)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ result: { content: [{ type: 'text', text: 'claude-123' }] } })
  })

  it('answers 401 without a token and says where to sign in', async () => {
    const res = await mcp.fetch(initialize())
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`,
    )
    expect(res.headers.get('access-control-expose-headers')).toContain('WWW-Authenticate')
  })

  it('answers a CORS preflight before asking for a token', async () => {
    const res = await mcp.fetch(new Request(`${ORIGIN}/api/mcp`, { method: 'OPTIONS' }))
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-headers')).toContain('authorization')
  })

  it('refuses GET rather than holding a stream open', async () => {
    const req = new Request(`${ORIGIN}/api/mcp`, {
      headers: { accept: 'text/event-stream', authorization: `Bearer ${await t.token()}` },
    })
    expect((await handleMcp(req, t.keys)).status).toBe(405)
  })

  it.each([
    ['a body that is not JSON', 'private-content {', 'application/json, text/event-stream', 'Parse error'],
    ['a wrong Accept header', '{}', 'text/plain', 'Not Acceptable'],
  ])('records %s without its content or the token', async (_name, body, accept, reason) => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const token = await t.token()
    const req = new Request(`${ORIGIN}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept, authorization: `Bearer ${token}` },
      body,
    })
    expect((await handleMcp(req, t.keys)).status).toBeGreaterThanOrEqual(400)
    expect(log).toHaveBeenCalledWith('mcp protocol error', 'Error', reason)
    expect(JSON.stringify(log.mock.calls)).not.toContain('private-content')
    expect(JSON.stringify(log.mock.calls)).not.toContain(token)
  })

  it('answers 500, not success, when configuration is missing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubEnv('MCP_AUDIENCE', '')
    const res = await handleMcp(initialize(await t.token()), t.keys)
    expect(res.status).toBe(500)
    expect(log).toHaveBeenCalledWith('mcp request failed', 'MCP_AUDIENCE is not set')
  })
})

import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from '@modelcontextprotocol/sdk/types.js'
import type { JWTVerifyGetKey } from 'jose'
import { APP_NAME } from '../core/src/config.js'
import { LoadError } from '../data/loadLedger.js'
import { AuthError, ConfigError, verifyRequest } from './_lib/auth.js'
import { moneyDb } from './_lib/moneyDb.js'
import { rateLimiter } from './_lib/rateLimit.js'
import type { Caller } from './_lib/tool.js'
import { callTool, INSTRUCTIONS, listTools } from './_lib/tools.js'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'access-control-expose-headers': 'WWW-Authenticate, Mcp-Session-Id, Retry-After',
}

/** What differs in a test. */
interface Outside {
  fetch?: typeof fetch
  now?: () => number
  limiter?: ReturnType<typeof rateLimiter>
}
const limitCalls = rateLimiter()

/**
 * Error messages can quote the request, so only the error's type and the fixed words before the
 * first colon (as in "Not Acceptable: ...") are logged.
 */
function logProtocolError(error: Error) {
  console.warn('mcp protocol error', error.name, /^[A-Za-z -]+(?=:)/.exec(error.message)?.[0] ?? '')
}

/**
 * Stateless: a fresh server and transport for every request, with no session to keep. The SDK's plainer `Server`, because
 * its other one can't leave a tool out of the list and still answer a call to it in our own words.
 */
async function serve(req: Request, caller: Caller): Promise<Response> {
  const server = new Server({ name: APP_NAME, version: '0.1.0' }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS })
  // Also receives the transport's errors: connect() chains them to this handler.
  server.onerror = logProtocolError
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    try {
      return { tools: await listTools(caller) }
    } catch (error) {
      console.error('mcp tools not listed', error instanceof LoadError ? error.code : error instanceof Error ? error.name : 'unknown')
      throw new McpError(ErrorCode.InternalError, 'The tools could not be listed. Try again.')
    }
  })
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => callTool(caller, params.name, params.arguments))
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  try {
    await server.connect(transport)
    return await transport.handleRequest(req)
  } finally {
    await server.close()
  }
}

/** One request can hold several calls. A body that can't be read is counted as one, and refused later. */
async function callsIn(req: Request): Promise<number> {
  try {
    const body: unknown = await req.clone().json()
    return Array.isArray(body) ? Math.max(1, body.length) : 1
  } catch {
    return 1
  }
}

async function respond(req: Request, keys: JWTVerifyGetKey | undefined, { fetch: ask, now = Date.now, limiter = limitCalls }: Outside): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 })
  try {
    const { userId, clientId, token } = await verifyRequest(req, keys)
    // No sessions, so there is no stream to open (GET) or session to end (DELETE).
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST, OPTIONS' } })
    const wait = limiter(JSON.stringify([userId, clientId]), await callsIn(req))
    if (wait !== null) {
      return Response.json({ error: 'Too many calls. Wait, then try again.' }, { status: 429, headers: { 'retry-after': String(wait) } })
    }
    return await serve(req, { db: moneyDb(token, ask), clientId, now: new Date(now()) })
  } catch (error) {
    if (error instanceof AuthError) {
      return Response.json(
        { error: error.message },
        { status: error.status, headers: { 'www-authenticate': error.wwwAuthenticate } },
      )
    }
    // Only our own words about a setting. Any other message could quote the request.
    console.error('mcp request failed', error instanceof ConfigError ? error.message : error instanceof Error ? error.name : 'unknown')
    return Response.json({ error: 'Server error' }, { status: 500 })
  }
}

export async function handleMcp(req: Request, keys?: JWTVerifyGetKey, outside: Outside = {}): Promise<Response> {
  const res = await respond(req, keys, outside)
  for (const [name, value] of Object.entries(CORS)) res.headers.set(name, value)
  return res
}

export default { fetch: (req: Request) => handleMcp(req) }

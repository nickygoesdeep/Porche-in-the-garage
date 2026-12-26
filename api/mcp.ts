import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import type { JWTVerifyGetKey } from 'jose'
import { APP_NAME } from '../core/src/config.js'
import { AuthError, verifyRequest } from './_lib/auth.js'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'access-control-expose-headers': 'WWW-Authenticate, Mcp-Session-Id',
}

/**
 * Error messages can quote the request, so only the error's type and the fixed words before the
 * first colon (as in "Not Acceptable: ...") are logged.
 */
function logProtocolError(error: Error) {
  console.warn('mcp protocol error', error.name, /^[A-Za-z -]+(?=:)/.exec(error.message)?.[0] ?? '')
}

/** Stateless: a fresh server and transport for every request, with no session to keep. */
async function serve(req: Request, clientId: string): Promise<Response> {
  const server = new McpServer({ name: APP_NAME, version: '0.1.0' })
  // Also receives the transport's errors: connect() chains them to this handler.
  server.server.onerror = logProtocolError
  server.registerTool(
    'ping',
    { description: 'Checks the connection. Returns the client id this AI signed in with.' },
    () => ({ content: [{ type: 'text', text: clientId }] }),
  )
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

async function respond(req: Request, keys?: JWTVerifyGetKey): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 })
  try {
    const { clientId } = await verifyRequest(req, keys)
    // No sessions, so there is no stream to open (GET) or session to end (DELETE).
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST, OPTIONS' } })
    return await serve(req, clientId)
  } catch (error) {
    if (error instanceof AuthError) {
      return Response.json(
        { error: error.message },
        { status: error.status, headers: { 'www-authenticate': error.wwwAuthenticate } },
      )
    }
    console.error('mcp request failed', error instanceof Error ? error.message : 'unknown error')
    return Response.json({ error: 'Server error' }, { status: 500 })
  }
}

export async function handleMcp(req: Request, keys?: JWTVerifyGetKey): Promise<Response> {
  const res = await respond(req, keys)
  for (const [name, value] of Object.entries(CORS)) res.headers.set(name, value)
  return res
}

export default { fetch: (req: Request) => handleMcp(req) }

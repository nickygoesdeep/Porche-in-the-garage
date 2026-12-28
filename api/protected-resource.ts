import { issuer, publicOrigin } from './_lib/auth.js'

/** RFC 9728 metadata: tells an AI which server signs people in for /api/mcp. */
function respond(req: Request): Response {
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': 'mcp-protocol-version',
  }
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  try {
    return Response.json(
      { resource: `${publicOrigin()}/api/mcp`, authorization_servers: [issuer()] },
      { headers },
    )
  } catch (error) {
    console.error('resource metadata failed', error instanceof Error ? error.message : 'unknown error')
    return Response.json({ error: 'Server error' }, { status: 500, headers })
  }
}

export default { fetch: respond }

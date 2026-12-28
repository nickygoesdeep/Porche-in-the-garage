import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import protectedResource from '../../api/protected-resource.js'
import { ISSUER, ORIGIN, stubServerEnv } from './token.js'

beforeEach(() => {
  stubServerEnv()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('protected resource metadata', () => {
  it('takes its origin from configuration, not from the request', async () => {
    const res = protectedResource.fetch(
      new Request('https://attacker.example.test/api/protected-resource', {
        headers: { host: 'attacker.example.test' },
      }),
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ resource: `${ORIGIN}/api/mcp`, authorization_servers: [ISSUER] })
  })

  it('answers 500 when configuration is missing', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubEnv('PUBLIC_ORIGIN', '')
    expect(protectedResource.fetch(new Request(`${ORIGIN}/api/protected-resource`)).status).toBe(500)
  })

  it('is served at both well-known paths, and other well-known paths are not the app', () => {
    const { rewrites } = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'))
    for (const source of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/api/mcp',
    ]) {
      expect(rewrites).toContainEqual({ source, destination: '/api/protected-resource' })
    }
    const app = rewrites.find((r: { destination: string }) => r.destination === '/index.html')
    const matches = (path: string) => new RegExp(`^${app.source}$`).test(path)
    expect(matches('/oauth/consent')).toBe(true)
    expect(matches('/.well-known/oauth-authorization-server')).toBe(false)
    expect(matches('/api/mcp')).toBe(false)
  })
})

import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const { headers } = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[]
}
const PATHS = ['/', '/oauth/consent', '/settings', '/settings/delete-account', '/privacy', '/sw.js', '/assets/index.js', '/api/mcp']
const sentWith = (path: string) => headers.filter((h) => new RegExp(`^${h.source}$`).test(path)).flatMap((h) => h.headers)

it('no other site can put any page of this one in a frame, to trick someone into pressing its buttons', () => {
  for (const path of PATHS) {
    // A page can't say this about itself, so it is here. The rest of the policy is written when the site is built.
    expect(sentWith(path), path).toContainEqual({ key: 'Content-Security-Policy', value: "frame-ancestors 'none'" })
    expect(sentWith(path), path).toContainEqual({ key: 'X-Frame-Options', value: 'DENY' })
  }
})

it('no file is taken for another kind, no address is told to another site, and the device keeps its sensors to itself', () => {
  for (const path of PATHS) {
    expect(sentWith(path), path).toContainEqual({ key: 'X-Content-Type-Options', value: 'nosniff' })
    expect(sentWith(path), path).toContainEqual({ key: 'Referrer-Policy', value: 'no-referrer' })
    expect(sentWith(path), path).toContainEqual({ key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' })
  }
})

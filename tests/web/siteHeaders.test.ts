import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const { headers } = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[]
}

it('no other site can put any page of this one in a frame, to trick someone into pressing its buttons', () => {
  for (const path of ['/', '/oauth/consent', '/settings', '/settings/delete-account', '/privacy']) {
    const sent = headers.filter((h) => new RegExp(`^${h.source}$`).test(path)).flatMap((h) => h.headers)
    expect(sent, path).toContainEqual({ key: 'Content-Security-Policy', value: "frame-ancestors 'none'" })
    expect(sent, path).toContainEqual({ key: 'X-Frame-Options', value: 'DENY' })
  }
})

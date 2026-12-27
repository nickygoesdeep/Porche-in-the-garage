import { describe, expect, it } from 'vitest'
import { describeAddress, isSafeAddress } from '../../web/src/lib/returnAddress.js'

describe('where an app sends someone', () => {
  it.each([
    ['https://claude.ai/api/mcp/auth_callback', 'claude.ai', 'https://claude.ai/api/mcp/auth_callback'],
    ['https://claude.ai.evil.test:8443/cb', 'claude.ai.evil.test:8443', 'https://claude.ai.evil.test:8443/cb'],
    ['evilapp://claude.ai/cb', 'an app on this device (evilapp:)', 'evilapp://claude.ai/cb'],
    ['com.example.app:/cb', 'an app on this device (com.example.app:)', 'com.example.app:/cb'],
    ['http://localhost:3000/cb', 'a program on this device (localhost:3000)', 'http://localhost:3000/cb'],
    ['http://127.0.0.1:1/cb', 'a program on this device (127.0.0.1:1)', 'http://127.0.0.1:1/cb'],
    ['https://localhost./cb', 'a program on this device (localhost.)', 'https://localhost./cb'],
    ['https://go.localhost/cb', 'a program on this device (go.localhost)', 'https://go.localhost/cb'],
  ])('describes %s', (address, where, shown) => {
    expect(describeAddress(address)).toEqual({ where, address: shown, isLookAlike: false, isShortened: false })
  })

  it('shows letters that only look like others for what they are, and says so', () => {
    // The first a is Cyrillic.
    expect(describeAddress('https://cl\u0430ude.ai/cb')).toEqual({ where: 'xn--clude-5ve.ai', address: 'https://xn--clude-5ve.ai/cb', isLookAlike: true, isShortened: false })
  })

  it('prints nothing that could change the order it is read in', () => {
    for (const address of ['https://evil.test/\u202Eia.edualc//:sptth', 'evilapp://x\u202Eia.edualc/\u2066cb', 'https://evil.test/?to=\u202Ex']) {
      expect(describeAddress(address).address).toMatch(/^[\x21-\x7e]+$/)
    }
  })

  it('keeps what could send someone further, but not the code meant for the app', () => {
    expect(describeAddress('https://ai.test/go?next=https%3A%2F%2Fevil.test&code=secret&state=s#x').address).toBe('https://ai.test/go?next=https%3A%2F%2Fevil.test')
  })

  it.each(['https://a-rather-long-name.for-a-site.example.test:8443', 'evilapp://claude.ai'])('shortens a very long path on %s, and says so', (start) => {
    const shown = describeAddress(`${start}/${'x'.repeat(5_000)}?next=1`)
    expect(shown.address).toMatch(/x…$/)
    expect(shown.address.startsWith(`${start}/x`)).toBe(true)
    expect(shown.address.length).toBeLessThan(start.length + 110)
    expect(shown.isShortened).toBe(true)
  })

  it('goes nowhere with a name in front of the site', () => {
    for (const bad of ['https://claude.ai@evil.test/cb', 'https://claude.ai:x@evil.test/cb', 'evilapp://claude.ai@x/cb']) expect(isSafeAddress(bad), bad).toBe(false)
  })
})

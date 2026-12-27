const LOCAL = /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/
/** Something that would run here, or open a file. */
const NEVER = ['javascript:', 'data:', 'vbscript:', 'blob:', 'file:', 'about:', 'filesystem:']

/** A page of its own, or an app on this device. Never something that would run here, be readable on the way, or start with a name made to look like the site. */
export function isSafeAddress(address: unknown): address is string {
  if (typeof address !== 'string' || !URL.canParse(address)) return false
  const { protocol, hostname, username, password } = new URL(address)
  if (username || password) return false
  if (protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  return !NEVER.includes(protocol)
}

/**
 * Says where an address leads. Only a website has a host that means anything: an app on this device can put any name there.
 * The address is written as the browser reads it, in plain letters only, so nothing in it can change how it looks.
 */
export function describeAddress(address: string): { where: string; address: string; isLookAlike: boolean } {
  const url = new URL(address)
  url.hash = ''
  // Meant for the app alone.
  for (const secret of ['code', 'state']) if (url.searchParams.has(secret)) url.searchParams.delete(secret)
  const isSite = url.protocol === 'https:' || url.protocol === 'http:'
  const where = !isSite ? `an app on this device (${url.protocol})` : LOCAL.test(url.hostname) ? `a program on this device (${url.host})` : url.host
  return { where, address: url.href, isLookAlike: isSite && /(^|\.)xn--/.test(url.hostname) }
}

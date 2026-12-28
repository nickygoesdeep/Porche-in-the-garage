const LOCAL = /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/
/** As much of a path as is shown. */
const LONGEST = 100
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
 * The address is written as the browser reads it, in plain letters only, so nothing in it can change how it looks. A long path
 * is cut, never what comes before it.
 */
export function describeAddress(address: string): { where: string; address: string; isLookAlike: boolean; isShortened: boolean } {
  const url = new URL(address)
  url.hash = ''
  // Meant for the app alone.
  for (const secret of ['code', 'state']) if (url.searchParams.has(secret)) url.searchParams.delete(secret)
  const isSite = url.protocol === 'https:' || url.protocol === 'http:'
  const where = !isSite ? `an app on this device (${url.protocol})` : LOCAL.test(url.hostname.replace(/\.$/, '')) ? `a program on this device (${url.host})` : url.host
  const start = url.host ? `${url.protocol}//${url.host}` : url.protocol
  const isShortened = url.href.length > start.length + LONGEST
  const shown = isShortened ? `${url.href.slice(0, start.length + LONGEST)}…` : url.href
  return { where, address: shown, isLookAlike: isSite && /(^|\.)xn--/.test(url.hostname), isShortened }
}

import { fileURLToPath } from 'node:url'
import { build, type Rolldown } from 'vite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const KEY = 'sb_publishable_invented_for_tests'
const configFile = fileURLToPath(new URL('../../vite.config.ts', import.meta.url))

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://backend.test')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', KEY)
})
afterEach(() => vi.unstubAllEnvs())

/** Builds the site as for real, except that nothing is written, and returns its files. */
async function buildSite() {
  const { output } = (await build({ configFile, logLevel: 'silent', build: { write: false } })) as Rolldown.RolldownOutput
  return output
}

async function buildPage(): Promise<string> {
  const page = (await buildSite()).find((file) => file.fileName === 'index.html')
  return page?.type === 'asset' ? String(page.source) : ''
}

it('the page allows its own files and this database, and nothing else', { timeout: 30_000 }, async () => {
  const page = await buildPage()
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(page)?.[1]?.replaceAll('&#39;', "'")
  expect(policy?.split('; ').sort()).toEqual([
    "base-uri 'none'", "connect-src 'self' https://backend.test", "default-src 'none'", "font-src 'self'", "form-action 'none'", "img-src 'self' data:",
    "manifest-src 'self'", "object-src 'none'", "script-src 'self'", "style-src 'self'", "worker-src 'self'",
  ])
  // It counts only for what comes after it.
  expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.search(/<(script|link)/))
  expect(page.indexOf('charset')).toBeLessThan(1024)
})

it('serves its own fonts, and puts none inside the css, where the policy would stop it', { timeout: 30_000 }, async () => {
  const output = await buildSite()
  const css = output.flatMap((file) => (file.type === 'asset' && file.fileName.endsWith('.css') ? [String(file.source)] : [])).join()
  expect(css).toContain('Hanken Grotesk')
  expect(css).not.toContain('data:font')
  const fonts = output.map((file) => file.fileName).filter((name) => name.endsWith('.woff2'))
  expect(fonts.map((name) => /^assets\/hanken-grotesk-(.+)-wght-normal-/.exec(name)?.[1]).toSorted()).toEqual(['latin', 'latin-ext', 'vietnamese'])
})

it.each([
  'sb_secret_invented', 'eyJ.an-old-kind-of-key.invented', ' sb_publishable_invented', '', 'sb_publishable_x sb_secret_y', 'sb_publishable_x\nsb_secret_y',
  'sb_publishable_xsb_secret_y',
])('is not built with the key %j, and its value is not printed', async (key) => {
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', key)
  const failure = await buildPage().then(() => null, (error: Error) => error)
  expect(failure?.message).toContain('VITE_SUPABASE_PUBLISHABLE_KEY must be one key that starts with sb_publishable_')
  if (key) expect(`${failure}${failure?.stack}`).not.toContain(key.trim())
})

it.each(['', 'backend.test', 'http://backend.test', "https://x.test; script-src *"])('is not built with the address %j', async (url) => {
  vi.stubEnv('VITE_SUPABASE_URL', url)
  await expect(buildPage()).rejects.toThrow('VITE_SUPABASE_URL must be')
})

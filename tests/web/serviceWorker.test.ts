import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const ORIGIN = 'https://app.test'
const pathOf = (request: string | { url: string }) =>
  new URL(typeof request === 'string' ? request : request.url, ORIGIN).pathname

/** Runs the real worker with a cache whose disk can fill up, and a site that can publish a new build. */
function start() {
  const disk = { full: false }
  const site = new Map<string, string>()
  const stored = new Map<string, Response>()
  const publish = (build: string, font?: string) => {
    site.clear()
    site.set('/', `${font ? `<link rel="stylesheet" href="/assets/${build}.css">` : ''}<script src="/assets/${build}.js"></script>`)
    site.set(`/assets/${build}.js`, build)
    if (!font) return
    site.set(`/assets/${build}.css`, `@font-face{src:url(/assets/${font}.woff2)format("woff2")}`)
    site.set(`/assets/${font}.woff2`, font)
  }
  const load = async (request: string | { url: string }) => {
    const path = pathOf(request)
    const body = site.get(path)
    const headers = { 'content-type': body?.startsWith('<') ? 'text/html' : 'text/javascript' }
    return new Response(body ?? '', { status: body === undefined ? 404 : 200, headers })
  }
  const cache = {
    match: async (request: string | { url: string }) => stored.get(pathOf(request))?.clone(),
    keys: async () => [...stored.keys()].map((path) => ({ url: ORIGIN + path })),
    delete: async (request: string | { url: string }) => stored.delete(pathOf(request)),
    async put(request: string | { url: string }, response: Response) {
      if (disk.full) throw new DOMException('no room', 'QuotaExceededError')
      stored.set(pathOf(request), response)
    },
  }
  const caches = { open: async () => cache, match: cache.match, delete: async () => stored.clear() }
  const listeners: Record<string, (event: unknown) => void> = {}
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (name: string, listener: (event: unknown) => void) => void (listeners[name] = listener),
    skipWaiting() {},
    clients: { claim() {} },
  }
  runInNewContext(readFileSync('web/public/sw.js', 'utf8'), { self, caches, fetch: load, URL, console: { warn() {} } })

  async function send(name: string, request?: object): Promise<Response | undefined> {
    const waiting: Promise<unknown>[] = []
    let answer: Promise<Response> | undefined
    listeners[name]!({
      request,
      waitUntil: (work: Promise<unknown>) => void waiting.push(work),
      respondWith: (response: Promise<Response>) => void (answer = response),
    })
    const response = await answer
    await Promise.all(waiting)
    return response
  }
  const open = (path: string) => send('fetch', { method: 'GET', url: ORIGIN + path, mode: path === '/' ? 'navigate' : 'cors' })
  return { disk, site, publish, stored, install: () => send('install'), open }
}

describe('the offline copy of the app', () => {
  it('replaces the last build once the new one is stored', async () => {
    const app = start()
    app.publish('one')
    await app.install()
    expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/one.js'])
    app.publish('two')
    await app.open('/')
    expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/two.js'])
  })

  it('still answers from the network when the disk is full, and keeps the last whole copy', async () => {
    const app = start()
    app.publish('one')
    await app.install()
    app.publish('two')
    app.disk.full = true
    expect(await (await app.open('/'))!.text()).toContain('two')
    expect(await (await app.open('/assets/two.js'))!.text()).toBe('two')
    expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/one.js'])
    expect(await app.stored.get('/')!.clone().text()).toContain('one')
  })

  it('refuses a page sent in place of a built file, and keeps the last whole copy', async () => {
    const app = start()
    app.publish('one')
    await app.install()
    app.publish('two')
    app.site.set('/assets/two.js', '<p>Not here</p>')
    await app.open('/')
    expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/one.js'])
    expect(await app.stored.get('/')!.clone().text()).toContain('one')
  })

  it("keeps a build's fonts from the start, and lets the last build's go", async () => {
    const app = start()
    app.publish('one', 'old')
    await app.install()
    expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/old.woff2', '/assets/one.css', '/assets/one.js'])
    app.publish('two', 'new')
    await app.open('/')
    expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/new.woff2', '/assets/two.css', '/assets/two.js'])
  })

  it('keeps a font that both builds use', async () => {
    const app = start()
    app.publish('one', 'same')
    await app.install()
    app.publish('two', 'same')
    await app.open('/')
    expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/same.woff2', '/assets/two.css', '/assets/two.js'])
  })

  it('adds the fonts to a build that an earlier worker stored without them', async () => {
    const app = start()
    app.publish('one', 'new')
    await app.install()
    app.stored.delete('/assets/new.woff2')
    await app.install()
    expect([...app.stored.keys()]).toContain('/assets/new.woff2')
  })

  it('keeps the last whole copy when a font of the new build is missing', async () => {
    const app = start()
    app.publish('one', 'old')
    await app.install()
    app.publish('two', 'new')
    app.site.delete('/assets/new.woff2')
    await app.open('/')
    expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/old.woff2', '/assets/one.css', '/assets/one.js'])
  })
})

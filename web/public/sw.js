// Keeps a copy of the app itself (never anyone's data) so it opens without a connection.
// Only the page and its built files are handled. Everything else goes straight to the network.
const CACHE = 'app-files'
const PAGE = '/'

async function savePage(response) {
  const cache = await caches.open(CACHE)
  const saved = await cache.match(PAGE, { ignoreVary: true })
  const html = await response.clone().text()
  // A new page means a new build, whose files all have new names. The old ones are of no use.
  if (saved && (await saved.text()) !== html) {
    await caches.delete(CACHE)
  }
  await (await caches.open(CACHE)).put(PAGE, response)
  return html
}

async function openPage(request) {
  try {
    const response = await fetch(request)
    const isApp = response.ok && response.headers.get('content-type')?.includes('text/html')
    if (isApp) await savePage(response.clone())
    return response
  } catch (error) {
    const saved = await caches.match(PAGE, { ignoreVary: true })
    if (saved) return saved
    throw error
  }
}

async function openFile(request) {
  // Built files are named by their content, so a saved one is right whatever headers it was asked for with.
  const saved = await caches.match(request, { ignoreVary: true })
  if (saved) return saved
  const response = await fetch(request)
  // A file from an old build is answered with the page itself, which must not be kept as that file.
  const isFile = response.ok && !response.headers.get('content-type')?.includes('text/html')
  if (isFile) await (await caches.open(CACHE)).put(request, response.clone())
  return response
}

self.addEventListener('install', (event) => {
  self.skipWaiting()
  const save = async () => {
    const html = await savePage(await fetch(PAGE))
    const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((found) => found[1])
    await (await caches.open(CACHE)).addAll(files)
  }
  event.waitUntil(save())
})

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== 'GET' || origin !== self.location.origin) return
  if (/^\/(api|oauth|\.well-known)\//.test(pathname)) return
  if (request.mode === 'navigate') event.respondWith(openPage(request))
  else if (pathname.startsWith('/assets/')) event.respondWith(openFile(request))
})

// Keeps a copy of the app itself (never anyone's data) so it opens without a connection.
// Only the page and its built files are handled. Everything else goes straight to the network.
// Keeping a copy is a bonus: when it fails, a full disk for instance, the answer still goes through.
const CACHE = 'app-files'
const PAGE = '/'

const record = (what) => (error) => console.warn(what, error.name)

// Built files are named by their content, so a saved one is right whatever headers it was asked for with.
const find = (request) => caches.match(request, { ignoreVary: true }).catch(record('could not read the offline copy'))

const isPage = (response) => response.ok && !!response.headers.get('content-type')?.includes('text/html')

const fontsIn = (css) => [...css.matchAll(/url\(["']?(\/assets\/[^"')]+\.woff2)["']?\)/g)].map((found) => found[1])

async function fetchAll(files) {
  const answers = await Promise.all(files.map((file) => fetch(file)))
  // A site part way through an update can answer a missing file with the page itself.
  if (answers.some((answer) => !answer.ok || isPage(answer))) throw new TypeError('a built file is missing')
  return answers
}

/**
 * Stores a build: its files, the fonts its styles name, then its page. Only when all are stored does the last build go.
 * `again` stores it even when the page is the one already kept, since an earlier worker may have kept it without its fonts.
 */
async function keepBuild(page, again = false) {
  const cache = await caches.open(CACHE)
  const html = await page.clone().text()
  const saved = await cache.match(PAGE, { ignoreVary: true })
  if (!again && saved && (await saved.text()) === html) return
  const before = await cache.keys()
  const named = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((found) => found[1])
  const first = await fetchAll(named)
  const styles = await Promise.all(first.filter((_, i) => named[i].endsWith('.css')).map((answer) => answer.clone().text()))
  const fonts = [...new Set(styles.flatMap(fontsIn))]
  const files = [...named, ...fonts]
  const answers = [...first, ...(await fetchAll(fonts))]
  await Promise.all(files.map((file, i) => cache.put(file, answers[i])))
  await cache.put(PAGE, page)
  for (const request of before) {
    const { pathname } = new URL(request.url)
    if (pathname !== PAGE && !files.includes(pathname)) await cache.delete(request)
  }
}

async function keepFile(request, response) {
  const cache = await caches.open(CACHE)
  await cache.put(request, response)
}

async function openPage(event) {
  try {
    const response = await fetch(event.request)
    if (isPage(response)) event.waitUntil(keepBuild(response.clone()).catch(record('could not keep the app offline')))
    return response
  } catch (error) {
    const saved = await find(PAGE)
    if (saved) return saved
    throw error
  }
}

async function openFile(event) {
  const saved = await find(event.request)
  if (saved) return saved
  const response = await fetch(event.request)
  // A file from an old build is answered with the page itself, which must not be kept as that file.
  if (response.ok && !isPage(response)) {
    event.waitUntil(keepFile(event.request, response.clone()).catch(record('could not keep a file offline')))
  }
  return response
}

self.addEventListener('install', (event) => {
  self.skipWaiting()
  const save = async () => {
    const page = await fetch(PAGE)
    if (isPage(page)) await keepBuild(page, true)
  }
  event.waitUntil(save().catch(record('could not keep the app offline')))
})

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== 'GET' || origin !== self.location.origin) return
  if (/^\/(api|oauth|\.well-known)\//.test(pathname)) return
  if (request.mode === 'navigate') event.respondWith(openPage(event))
  else if (pathname.startsWith('/assets/')) event.respondWith(openFile(event))
})

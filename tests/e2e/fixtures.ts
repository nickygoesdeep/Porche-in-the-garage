import { expect, test as base, type Page, type Route } from '@playwright/test'
import type { Caller } from '../db/harness.js'
import { handleDelete } from '../../api/account-delete.js'
import { BACKEND_URL, createBackend, SERVICE_KEY, type FakeBackend } from './fakeBackend.js'

/**
 * `refused` never reaches the database. `lost` is saved, but the reply never arrives. `late` fails like the
 * others, and reaches the database only when `deliverLate` is called.
 */
type Failure = { method: string; path: string; how: 'refused' | 'lost' | 'late'; times: number }

export interface Network {
  /** Makes the next matching requests fail. `path` is the end of the address, such as `/accounts`. */
  fail(method: string, path: string, how?: Failure['how'], times?: number): void
  /** Keeps the next request to `path` waiting, a POST unless said, until the returned function says what becomes of it. Its `reached` is done once there is one. */
  hold(path: string, method?: string): ((how: 'dropped' | 'sent') => void) & { reached: Promise<void> }
  /** Lets the `late` requests through at last, and returns how each was answered. */
  deliverLate(): Promise<{ status: number; message: string }[]>
  /** No connection at all, as the browser and the app both see it. */
  setOffline(offline: boolean): Promise<void>
}

interface Fixtures {
  person: Caller
  /** What the site's own policy stopped, as "directive address". A test that leaves any here fails. */
  stopped: string[]
  network: Network
}

/** An AI's own site. */
export const CLIENT_URL = 'https://ai.test'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
}

export const test = base.extend<Fixtures, { backend: FakeBackend }>({
  backend: [async ({}, use) => use(await createBackend()), { scope: 'worker', timeout: 60_000 }],

  // A new person for every test, whether or not it asks, so nobody meets another test's money.
  person: [
    async ({ backend }, use) => {
      const person = await backend.db.person()
      backend.signInAs(person)
      await use(person)
    },
    { auto: true },
  ],

  // Applies to every test, so nothing the app does can need more than its policy allows.
  stopped: [
    async ({ context, baseURL }, use) => {
      const stopped: string[] = []
      await context.exposeBinding('policyStopped', (_source, what: string) => void stopped.push(what))
      await context.addInitScript((site) => {
        if (location.origin !== site) return
        const { policyStopped } = window as unknown as { policyStopped: (what: string) => void }
        document.addEventListener('securitypolicyviolation', (event) => policyStopped(`${event.effectiveDirective} ${event.blockedURI}`))
      }, baseURL)
      await use(stopped)
      expect(stopped, "stopped by the site's own policy").toEqual([])
    },
    { auto: true },
  ],

  // Applies to every test, so no request can leave this machine.
  network: [
    async ({ backend, context, baseURL }, use) => {
      const failures: Failure[] = []
      const late: Request[] = []
      const held: { path: string; method: string; reach: () => void; released: Promise<'dropped' | 'sent'> }[] = []
      let offline = false
      const answer = async (route: Route) => {
        const sent = route.request()
        const { pathname } = new URL(sent.url())
        const failure = failures.find((f) => f.times > 0 && f.method === sent.method() && pathname.endsWith(f.path))
        const slow = held.findIndex((h) => h.method === sent.method() && pathname.endsWith(h.path))
        if (slow >= 0) {
          const [hold] = held.splice(slow, 1)
          hold!.reach()
          if ((await hold!.released) === 'dropped') return route.abort('connectionfailed')
        }
        if (offline) return route.abort('internetdisconnected')
        if (failure) failure.times--
        if (failure?.how === 'refused') return route.abort('connectionfailed')
        const body = sent.postData()
        const request = new Request(sent.url(), { method: sent.method(), headers: sent.headers(), body })
        if (failure?.how === 'late') {
          late.push(request)
          return route.abort('connectionreset')
        }
        const response = await (pathname === '/api/account-delete' ? deleteAccount(request) : backend.handle(request))
        if (failure) return route.abort('connectionreset')
        await route.fulfill({
          status: response.status,
          headers: { ...Object.fromEntries(response.headers), ...CORS },
          body: await response.text(),
        })
      }
      // Our own server's code, as it runs on the site, asking this backend instead of Supabase.
      const deleteAccount = async (request: Request) => {
        return handleDelete(request, { keys: backend.keys, fetch: async (input, init) => backend.handle(new Request(input, init)) })
      }
      Object.assign(process.env, { PUBLIC_ORIGIN: baseURL, SUPABASE_URL: BACKEND_URL, SUPABASE_SERVICE_KEY: SERVICE_KEY })
      await context.route((url) => url.origin === baseURL && url.pathname.startsWith('/api/'), answer)
      const outside: string[] = []
      await context.route(
        (url) => url.origin !== baseURL,
        async (route) => {
          if (route.request().url().startsWith(BACKEND_URL)) return answer(route)
          // Where the apps in these tests send people back to.
          if (route.request().url().startsWith(CLIENT_URL)) return route.fulfill({ contentType: 'text/html', body: '<h1>Back at the app</h1>' })
          outside.push(route.request().url())
          await route.abort()
        },
      )
      await use({
        fail: (method, path, how = 'refused', times = 1) => void failures.push({ method, path, how, times }),
        hold: (path, method = 'POST') => {
          let release!: (how: 'dropped' | 'sent') => void
          let reach!: () => void
          const reached = new Promise<void>((resolve) => (reach = resolve))
          held.push({ path, method, reach, released: new Promise((resolve) => (release = resolve)) })
          return Object.assign((how: 'dropped' | 'sent') => release(how), { reached })
        },
        deliverLate: async () => {
          const answers = []
          for (const request of late.splice(0)) {
            const response = await backend.handle(request)
            answers.push({ status: response.status, message: String((await response.json())?.message ?? '') })
          }
          return answers
        },
        setOffline: async (value) => {
          offline = value
          await context.setOffline(value)
        },
      })
      expect(outside, 'requests to other sites').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

export async function signIn(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Continue with Google' }).click()
}

export async function addAccount(page: Page, kind: string, name: string, amount: string, paying?: string): Promise<void> {
  await page.getByLabel('What kind of account is it?').selectOption({ label: kind })
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel(/^How much/).fill(amount)
  if (paying) await page.getByRole('radio', { name: paying }).check()
  await page.getByRole('button', { name: 'Add account' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}

export const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })

/** What the app says under the title of every screen. A screen can have words of its own about what was just saved. */
export const notices = (page: Page) => page.locator('.notices')

/** The same words for screen readers, in one place that stays from screen to screen. */
export const spoken = (page: Page) => page.locator('.unseen[role=status]')

/** Signs in and goes all the way through setup with one $3,000 checking account and one job holding it all. */
export async function finishSetup(page: Page): Promise<void> {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('checkbox', { name: 'Emergency fund' }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await giveAll(page, 'Emergency fund')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Finish setup' }).click()
  await expect(heading(page, 'All your money has a job')).toBeVisible()
}

export async function giveAll(page: Page, job: string): Promise<void> {
  await page.getByLabel('To', { exact: true }).selectOption({ label: job })
  await page.getByRole('button', { name: 'All of it' }).click()
  await page.getByRole('button', { name: 'Move money' }).click()
}

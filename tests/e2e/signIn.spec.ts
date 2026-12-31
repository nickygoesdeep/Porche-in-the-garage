import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { faint, faults, filled } from './faults.js'
import { CLIENT_URL, expect, heading, signIn, test } from './fixtures.js'
import { usd, World, type Where } from './world.js'

const google = (page: Page) => page.getByRole('button', { name: 'Continue with Google' })
const alert = (page: Page) => page.getByRole('alert')
const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' })
const NOT_FINISHED = "Google sign-in didn't finish"

/** Someone whose one account says whose money is on screen. */
async function world(where: Where, account: string): Promise<void> {
  const w = new World(where)
  await w.account(account, 'checking', usd(3000))
  await w.ready()
}

/** Every address Back and Forward could open. */
async function visited(page: Page): Promise<string[]> {
  const browser = await page.context().newCDPSession(page)
  const { entries } = await browser.send('Page.getNavigationHistory')
  await browser.detach()
  return entries.map((entry) => entry.url)
}
/** Nothing a sign-in puts in an address is left in any of them. */
const expectClean = async (page: Page) => {
  for (const address of await visited(page)) expect(address).not.toMatch(/[?&#](access_token|refresh_token|code|error|error_description)=/)
}

test.describe("a link with someone else's session in it", () => {
  const RETURNS = ['/', '/settings/delete-account', `/oauth/consent?authorization_id=${randomUUID()}`]

  test('signs nobody in', async ({ page, backend }) => {
    const stranger = await backend.db.person()
    for (const path of RETURNS) {
      await page.goto('about:blank')
      await page.goto(`${path}#${new URLSearchParams(await backend.sessionFor(stranger))}`)
      await expect(google(page)).toBeVisible()
      await expect.poll(() => page.url()).not.toContain('access_token')
      await page.reload()
      await expect(google(page)).toBeVisible()
    }
    await expectClean(page)
  })

  test("doesn't take the place of who is signed in", async ({ page, backend, person }) => {
    await world({ backend, person }, 'My own')
    const stranger = await backend.db.person()
    await world({ backend, person: stranger }, 'Not mine')
    await signIn(page)
    await expect(menu(page)).toBeVisible()
    for (const planted of [`#${new URLSearchParams(await backend.sessionFor(stranger))}`, `?code=${randomUUID()}`]) {
      await page.goto('about:blank')
      await page.goto(`/accounts${planted}`)
      await expect(page.getByRole('heading', { name: 'My own' })).toBeVisible()
      await expect(page.getByText('Not mine')).toHaveCount(0)
      await page.reload()
      await expect(page.getByRole('heading', { name: 'My own' })).toBeVisible()
    }
    await expectClean(page)
  })
})

test('the front page has the map beside the words when wide, and under them on a phone', async ({ page }, info) => {
  await page.goto('/')
  await expect(heading(page, 'Know what your money is for')).toBeVisible()
  const title = (await heading(page, 'Know what your money is for').boundingBox())!
  const map = (await page.locator('.blocks').boundingBox())!
  const wide = info.project.name === 'desktop'
  expect(map.x > title.x + title.width).toBe(wide)
  expect(map.y > title.y + title.height).toBe(!wide)
  expect(Math.round(map.height)).toBe(wide ? 380 : 230)
  await expect(page.locator('.block.free')).toContainText('$412')
  expect(await filled(page)).toEqual(['Continue with Google'])
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
  }
})

test('signing in leaves nothing in the history that would sign anyone in, and Back still works', async ({ page, backend, person }) => {
  await world({ backend, person }, 'My own')
  await signIn(page)
  await expect(menu(page)).toBeVisible()
  await expectClean(page)
  await page.goBack()
  await expect(menu(page)).toBeVisible()
  await expect(google(page)).toHaveCount(0)
  await page.goForward()
  await expect(menu(page)).toBeVisible()
  await expectClean(page)
})

test('comes back to the same request to connect, and leaves nothing else in its address', async ({ page, backend }) => {
  const id = backend.askToConnect({ id: randomUUID(), name: 'Helper', backTo: `${CLIENT_URL}/cb` })
  await page.goto(`/oauth/consent?authorization_id=${id}`)
  await google(page).click()
  await expect(page.getByText('An app calling itself Helper')).toBeVisible()
  await expect(page).toHaveURL(`/oauth/consent?authorization_id=${id}`)
  await expectClean(page)
})

for (const how of ['refused', 'lost'] as const) {
  test(`says so when the last step of signing in is ${how}, and signs in the next time`, async ({ page, backend, person, network }) => {
    await world({ backend, person }, 'My own')
    network.fail('POST', '/token', how)
    await signIn(page)
    await expect(alert(page)).toContainText(NOT_FINISHED)
    await expect(page).toHaveURL('/')
    await expectClean(page)
    await google(page).click()
    await expect(menu(page)).toBeVisible()
  })
}

test('says so on the page for connecting an AI too, and keeps the request', async ({ page, backend, network }) => {
  const id = backend.askToConnect({ id: randomUUID(), name: 'Helper', backTo: `${CLIENT_URL}/cb` })
  network.fail('POST', '/token')
  await page.goto(`/oauth/consent?authorization_id=${id}`)
  await google(page).click()
  await expect(alert(page)).toContainText(NOT_FINISHED)
  await expect(page).toHaveURL(`/oauth/consent?authorization_id=${id}`)
  await google(page).click()
  await expect(page.getByText('An app calling itself Helper')).toBeVisible()
})

test('says so to someone who has to sign in again to delete their account', async ({ page, backend, person, network }) => {
  await world({ backend, person }, 'My own')
  backend.signedInAgo(3600)
  await signIn(page)
  await expect(menu(page)).toBeVisible()
  await page.goto('/settings/delete-account')
  await page.getByLabel('Type "delete" to confirm').fill('delete')
  await page.getByRole('button', { name: 'Delete my account for good' }).click()
  network.fail('POST', '/token')
  await page.getByRole('button', { name: 'Sign in with Google again' }).click()
  await expect(alert(page)).toContainText("That sign-in with Google didn't finish.")
  await expect(page).toHaveURL('/settings/delete-account')
  backend.signedInAgo(0)
  await page.getByRole('button', { name: 'Sign in with Google again' }).click()
  await expect(heading(page, 'Delete your account')).toBeVisible()
  await expect(alert(page)).toHaveCount(0)
  await expectClean(page)
  await page.getByLabel('Type "delete" to confirm').fill('delete')
  await page.getByRole('button', { name: 'Delete my account for good' }).click()
  await expect(page.getByText('Your account is deleted')).toBeVisible()
})

test('a sign-in started in another browser is not finished here, and says so', async ({ page }) => {
  await page.goto(`/?code=${randomUUID()}`)
  await expect(alert(page)).toContainText(NOT_FINISHED)
  await expect(page).toHaveURL('/')
  await expectClean(page)
})

test('a refusal is not said again when the page is opened again', async ({ page, backend }) => {
  backend.signInAs(null)
  await signIn(page)
  await expect(alert(page)).toContainText(NOT_FINISHED)
  await expect(page).toHaveURL('/')
  await page.reload()
  await expect(google(page)).toBeVisible()
  await expect(alert(page)).toHaveCount(0)
})

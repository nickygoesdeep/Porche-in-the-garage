import type { Page } from '@playwright/test'
import { DAY0, test } from './clock.js'
import { addAccount, expect, heading, notices, signIn } from './fixtures.js'
import { usd, World } from './world.js'

/** Changes screen without loading the page, which can't be done offline. */
const go = (page: Page, path: string) =>
  page.evaluate((to) => {
    window.history.pushState(null, '', to)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, path)

const places = (page: Page) =>
  page.evaluate(() => {
    const box = (e: Element) => e.getBoundingClientRect()
    const all = [...document.querySelectorAll('.notices[role=status]')]
    const notice = box(all[0]!)
    const rest = [...document.querySelectorAll('main .card, main .money-map')].map(box).filter((r) => r.width > 0)
    return { count: all.length, isUnderTitle: notice.top >= box(document.querySelector('h1')!).bottom, isAboveTheRest: rest.every((r) => r.top >= notice.bottom) }
  })
const RIGHT = { count: 1, isUnderTitle: true, isAboveTheRest: true }

test('a notice stands under the title and above the first panel, on every screen', async ({ page, backend, person, clock, network }) => {
  const w = new World({ backend, person })
  w.today = DAY0
  await w.account('Everyday', 'checking', usd(1000))
  const rent = await w.job('Rent', 'bill', { target: usd(500) }, usd(400))
  const [bought] = await w.spend('Rent', usd(12))
  await w.ready()
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  // The code for this one is fetched when first wanted.
  await go(page, '/activity/import')
  await expect(heading(page, 'Import a bank file')).toBeVisible()
  await go(page, '/')
  // There before it has anything to say, so that a change in it is read out.
  await expect(notices(page)).toHaveText('')
  await network.setOffline(true)
  await expect(notices(page)).toContainText("You're offline.")
  // Home's title may stand in its first panel, so only what follows is checked.
  expect(await places(page)).toMatchObject({ count: 1, isAboveTheRest: true })

  const paths = [
    '/give', '/suggestions', '/jobs', `/jobs/${rent}`, '/jobs/00000000-0000-4000-8000-000000000000', '/activity', `/activity/${bought}`,
    '/activity/00000000-0000-4000-8000-000000000000', '/activity/check', '/activity/import', '/activity/imports', '/activity/rules', '/accounts',
    '/settings', '/settings/ai-log', '/settings/delete-account', '/check-in',
  ]
  for (const path of paths) {
    await go(page, path)
    await expect(page.getByRole('heading', { level: 1 }), path).toBeFocused()
    await expect(notices(page), path).toContainText("You're offline.")
    expect(await places(page), path).toEqual(RIGHT)
  }
  await expect(heading(page, 'Catch up with your bank')).toBeVisible()
})

test('on every step of setup, and in its settings', async ({ page, network }) => {
  const offline = async (step: string) => {
    await expect(heading(page, step)).toBeVisible()
    await network.setOffline(true)
    await expect(notices(page), step).toContainText("You're offline.")
    expect(await places(page), step).toEqual(RIGHT)
    // Every step has a panel for it to stand above.
    expect(await page.locator('main .card:visible').count(), step).toBeGreaterThan(0)
  }
  const online = async () => {
    await network.setOffline(false)
    await expect(notices(page)).toHaveText('')
  }
  const press = (name: string | RegExp) => page.getByRole('button', { name }).click()
  await signIn(page)
  await offline('Add your accounts')
  await online()
  await addAccount(page, 'Checking', 'Everyday', '300')
  await offline('Add your accounts')
  await online()
  await press('Continue')
  await offline('Pick some jobs')
  await online()
  await page.getByRole('checkbox', { name: 'Groceries' }).check()
  await press('Continue')
  await offline('Give your money jobs')
  await online()
  await press(/^Leave/)
  await offline('Pick your check-in day')
  await go(page, '/settings')
  await expect(heading(page, 'Settings')).toBeFocused()
  expect(await places(page)).toEqual(RIGHT)
})

test('where the money cannot be loaded, news of a save in doubt still stands under the title', async ({ page, person, network }) => {
  // A save from before the app was closed, that can't be found out about.
  network.fail('POST', '/settle_write', 'refused', 20)
  await page.addInitScript(([id, key]) => {
    if (Object.keys(localStorage).some((k) => k.startsWith('sb-'))) localStorage.setItem(`unsettled:${key}`, id!)
  }, [person.sub, crypto.randomUUID()])
  network.fail('GET', '/accounts', 'refused', 8)
  await signIn(page)
  await expect(heading(page, 'Something went wrong')).toBeVisible({ timeout: 15_000 })
  await page.reload()
  await expect(notices(page)).toContainText("We couldn't confirm that was saved.", { timeout: 15_000 })
  await expect(heading(page, 'Something went wrong')).toBeVisible({ timeout: 15_000 })
  expect(await places(page)).toMatchObject({ count: 1, isUnderTitle: true })
  const notice = (await notices(page).boundingBox())!
  const problem = (await page.getByRole('alert').boundingBox())!
  expect(problem.y).toBeGreaterThanOrEqual(notice.y + notice.height)
})

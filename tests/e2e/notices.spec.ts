import type { Page } from '@playwright/test'
import { DAY0, test } from './clock.js'
import { expect, heading, notices, signIn } from './fixtures.js'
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

test('in setup too, and in its settings', async ({ page, network }) => {
  await signIn(page)
  await expect(heading(page, 'Add your accounts')).toBeVisible()
  await network.setOffline(true)
  await expect(notices(page)).toContainText("You're offline.")
  expect(await places(page)).toEqual(RIGHT)
  await go(page, '/settings')
  await expect(heading(page, 'Settings')).toBeFocused()
  expect(await places(page)).toEqual(RIGHT)
})

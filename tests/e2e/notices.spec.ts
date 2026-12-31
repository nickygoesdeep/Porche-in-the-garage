import type { Page } from '@playwright/test'
import { saveProfile } from '../../data/profile.js'
import { finishCheckin } from '../../data/writes.js'
import { DAY0, test } from './clock.js'
import { addAccount, expect, heading, notices, signIn, spoken } from './fixtures.js'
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
    const all = [...document.querySelectorAll('.notices')]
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

test('on every step of the check-in, before it and after it', async ({ page, backend, person, clock, network }) => {
  const w = new World({ backend, person })
  w.today = DAY0
  await w.account('Everyday', 'checking', usd(1000))
  const dining = await w.job('Dining', 'spending', {}, usd(400))
  await saveProfile(w.db, person.sub, { timezone: 'America/Chicago', checkinDay: 0 })
  await finishCheckin(w.db, {
    dueDate: DAY0, finishedOn: DAY0, settled: null, key: crypto.randomUUID(),
    next: { kind: 'limit', targetId: dining, amount: usd(80), text: 'Dining under $80', payTold: null },
  })
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  const press = (name: string | RegExp) => page.getByRole('button', { name }).click()
  const stands = async (step: string) => {
    await expect(heading(page, step)).toBeVisible()
    await expect(notices(page), step).toContainText("You're offline.")
    expect(await places(page), step).toEqual(RIGHT)
  }
  await go(page, '/check-in')
  await network.setOffline(true)
  await stands('Your next check-in is Sunday, Jan 10')
  await network.setOffline(false)

  // Something to do in each of the six.
  await clock.to('2027-01-10T18:00:00Z', w)
  await w.job('Phone', 'bill', { target: usd(45), dueDate: '2027-01-14', repeat: 'monthly' })
  await w.job('Fun', 'spending')
  await w.spend('Fun', usd(38))
  await w.spend(null, usd(12))
  await page.goto('/check-in')
  await expect(heading(page, 'Catch up with your bank')).toBeVisible()
  await network.setOffline(true)
  const steps = [
    ['Catch up with your bank', 'Continue'], ['Things to check', /^Leave/], ['Cover overspending', /^Leave/], ['Give your money jobs', /^Leave/],
    ['How did your promise go?', 'Continue'],
  ] as const
  for (const [step, on] of steps) {
    await stands(step)
    // Every step has a panel for it to stand above.
    expect(await page.locator('main .card:visible').count(), step).toBeGreaterThan(0)
    await press(on)
  }
  await stands("This week's promise")
  // How the last one went stands on the page itself, under the notice too.
  const last = (await page.getByText('Last week: Dining under $80').boundingBox())!
  const notice = (await notices(page).boundingBox())!
  expect(last.y).toBeGreaterThanOrEqual(notice.y + notice.height)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await network.setOffline(false)
  await press('Finish check-in')
  await expect(heading(page, 'Your check-in is done')).toBeVisible()
  await network.setOffline(true)
  await stands('Your check-in is done')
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
  // What someone can still do there.
  for (const [path, title] of [['/settings', 'Your account'], ['/settings/delete-account', 'Delete your account']] as const) {
    await go(page, path)
    await expect(heading(page, title)).toBeVisible()
    await expect(notices(page), path).toContainText("We couldn't confirm that was saved.")
    expect(await places(page), path).toEqual(RIGHT)
  }
})

test('what became of a save is read out by one part that lasts, and by nothing else', async ({ page, backend, person, clock, network }) => {
  const w = new World({ backend, person })
  w.today = DAY0
  await w.account('Everyday', 'checking', usd(1000))
  await w.job('Dining', 'spending', {}, usd(400))
  await w.ready()
  await clock.to('2027-01-04T18:00:00Z')
  // A save from before the app was closed, there as they come back from Google, that can't be found out about at first.
  network.fail('POST', '/settle_write')
  await page.addInitScript(([id, key]) => {
    if (Object.keys(localStorage).some((k) => k.startsWith('sb-'))) localStorage.setItem(`unsettled:${key}`, id!)
  }, [person.sub, crypto.randomUUID()])
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  const UNKNOWN = "We couldn't confirm that was saved. Most changes have to wait until we know."
  const NEWS = "Your last change wasn't saved. You can make it again."
  await expect(spoken(page)).toHaveText(UNKNOWN)
  // Only what is new in it is read, not all of it again.
  await expect(spoken(page)).toHaveAttribute('aria-atomic', 'false')
  const [region, inside] = [await spoken(page).elementHandle(), await spoken(page).locator('p').elementHandle()]
  const lasts = async (what: typeof region) => expect(await what!.evaluate((e) => e.isConnected)).toBe(true)
  for (const path of ['/jobs', '/settings', '/check-in', '/']) {
    await go(page, path)
    await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible()
    await expect(notices(page), path).toContainText(UNKNOWN)
    await expect(spoken(page), path).toHaveCount(1)
    await lasts(region)
    // The words are still the ones that were read out, so they aren't read again.
    await lasts(inside)
    await expect(page.locator('[role=status], [aria-live], [role=alert]').filter({ hasText: UNKNOWN }), path).toHaveCount(1)
  }
  await notices(page).getByRole('button', { name: 'Check again' }).click()
  await expect(notices(page)).toContainText(NEWS)
  await expect(spoken(page)).toHaveText(NEWS)
  await go(page, '/jobs')
  await expect(heading(page, 'Jobs')).toBeFocused()
  await expect(spoken(page)).toHaveText(NEWS)
  await lasts(region)
  await network.setOffline(true)
  await expect(spoken(page)).toContainText("You're offline.")
  await network.setOffline(false)
  await expect(spoken(page)).toHaveText(NEWS)
  await notices(page).getByRole('button', { name: /^Dismiss/ }).click()
  await expect(spoken(page)).toHaveText('')
  await lasts(region)
})

/** Where the icon stands beside the first line of words, and whether it is red. */
const icons = (page: Page) =>
  notices(page).locator('.notice').evaluateAll((all) => {
    const probe = document.createElement('i')
    probe.style.color = 'var(--warning)'
    document.body.append(probe)
    const red = getComputedStyle(probe).color
    probe.remove()
    return all.map((notice) => {
      const icon = notice.querySelector('.icon')!
      const words = document.createRange()
      words.selectNodeContents(notice.querySelector('p')!)
      const [box, line] = [icon.getBoundingClientRect(), words.getClientRects()[0]!]
      const isLevel = Math.abs((box.top + box.bottom) / 2 - (line.top + line.bottom) / 2) <= 1.5
      return { isLevel, isRed: getComputedStyle(icon).color === red, isInk: getComputedStyle(notice.querySelector('p')!).color !== red }
    })
  })

test("a notice's icon is level with its first line, and red only when something is wrong", async ({ page, backend, person, clock, network }) => {
  const w = new World({ backend, person })
  w.today = DAY0
  await w.account('Everyday', 'checking', usd(1000))
  await w.ready()
  await saveProfile(w.db, person.sub, { timezone: 'Asia/Tokyo', checkinDay: 0 })
  await clock.to('2027-01-04T18:00:00Z')
  network.fail('POST', '/settle_write')
  await page.addInitScript(([id, key]) => {
    if (Object.keys(localStorage).some((k) => k.startsWith('sb-'))) localStorage.setItem(`unsettled:${key}`, id!)
  }, [person.sub, crypto.randomUUID()])
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(notices(page)).toContainText("We couldn't confirm that was saved.")
  await expect(notices(page)).toContainText('Your days here follow Tokyo time')
  const [RED, INK] = [{ isLevel: true, isRed: true, isInk: true }, { isLevel: true, isRed: false, isInk: true }]
  expect(await icons(page)).toEqual([RED, INK])
  await network.setOffline(true)
  await expect(notices(page)).toContainText("You're offline.")
  expect(await icons(page)).toEqual([INK, RED, INK])
})

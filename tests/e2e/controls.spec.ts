import type { Page } from '@playwright/test'
import { DAY0, test } from './clock.js'
import { expect, signIn } from './fixtures.js'
import { usd, World, type Where } from './world.js'

const open = async (page: Page, path: string) => {
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

async function world(where: Where): Promise<World> {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(1000))
  const visa = await w.account('Visa', 'card', usd(-900), usd(900))
  await w.job('Emergency fund for the whole of my family', 'goal', {}, usd(300))
  await w.job('Visa debt', 'debt', { accountId: visa })
  await w.ready()
  return w
}

/** Points just inside a field's outline and across it that don't put the person in the field. */
async function deadPoints(page: Page, label: string): Promise<string[]> {
  const field = page.getByLabel(label, { exact: true })
  const box = page.locator('.box', { has: field })
  // Clear of the tabs, which stay at the bottom of the screen.
  await box.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  const { x, y, width, height } = (await box.boundingBox())!
  const isSelect = await field.evaluate((e) => e.tagName === 'SELECT')
  const dead: string[] = []
  for (const left of [2, 8, 16, 24, width / 2, width - 24, width - 8, width - 2]) {
    for (const top of [4, height / 2, height - 4]) {
      const at = { x: x + left, y: y + top }
      const onButton = await page.evaluate((p) => !!document.elementFromPoint(p.x, p.y)?.closest('button'), at)
      if (onButton) continue
      // The browser opens a select pressed anywhere on it, in a window of its own that a test can't look into.
      if (isSelect) {
        if (!(await field.evaluate((e, p) => document.elementFromPoint(p.x, p.y) === e, at))) dead.push(`${label} at ${left}, ${top}`)
        continue
      }
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      await page.mouse.click(at.x, at.y)
      if (!(await field.evaluate((e) => document.activeElement === e))) dead.push(`${label} at ${left}, ${top}`)
    }
  }
  return dead
}

test('a date has the background of its box, so that Safari can draw an empty one paler than a filled one', async ({ page, backend, person }) => {
  await world({ backend, person })
  await open(page, '/activity')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const date = page.getByLabel('Date', { exact: true })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const [own, box] = await date.evaluate((e) => [e, e.closest('.box')!].map((x) => getComputedStyle(x).backgroundColor))
    expect(own).toBe(box)
    expect(own).toBe(colorScheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(27, 32, 31)')
  }
  // It stays inside the outline, round corners and all.
  const [inner, outer] = await date.evaluate((e) => [e, e.closest('.box')!].map((x) => x.getBoundingClientRect().toJSON()))
  expect([inner.left - outer.left, inner.top - outer.top, outer.right - inner.right, outer.bottom - inner.bottom].map(Math.round)).toEqual([1, 1, 1, 1])
  expect(await date.evaluate((e) => getComputedStyle(e).borderRadius)).toBe('8px')
})

for (const text of [16, 32]) {
  test(`a press anywhere inside its outline reaches the field, with text at ${text}`, async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    const browser = await page.context().newCDPSession(page)
    await browser.send('Page.setFontSizes', { fontSizes: { standard: text } })
    await open(page, '/give')
    const dead = [...(await deadPoints(page, 'From')), ...(await deadPoints(page, 'To')), ...(await deadPoints(page, 'Amount'))]
    await page.getByRole('button', { name: 'All of it' }).click()
    await expect(page.getByLabel('Amount', { exact: true })).not.toHaveValue('')
    await page.goto(`/jobs/${w.jobs['Visa debt']!}`)
    await page.getByRole('button', { name: 'Edit' }).click()
    dead.push(...(await deadPoints(page, 'Name')), ...(await deadPoints(page, 'Interest rate')))
    expect(dead).toEqual([])
  })
}

test('with high contrast on, only the browser draws the marks, and finished steps still differ', async ({ page, backend, person, clock }) => {
  const w = new World({ backend, person })
  w.today = DAY0
  await w.account('Everyday', 'checking', usd(1000))
  await w.job('Dining', 'spending', {}, usd(300))
  await w.ready()
  await backend.db.as(person, (sql) =>
    sql("insert into promises (kind, job_id, amount, text, made_on) values ('limit', $1, 8000, '', $2)", [w.jobs.Dining, DAY0]),
  )
  await w.spend('Dining', usd(50))
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.emulateMedia({ forcedColors: 'active' })

  const bars = (parts: string) =>
    page.locator(parts).evaluateAll((all) =>
      all.map((e) => {
        const { borderTopWidth, borderTopStyle, borderTopColor, backgroundColor } = getComputedStyle(e)
        const behind = getComputedStyle(document.body).backgroundColor
        return { isDone: e.className === 'done', isOutlined: borderTopStyle === 'solid' && parseFloat(borderTopWidth) >= 1 && borderTopColor !== behind, isFilled: backgroundColor !== behind }
      }),
    )
  const seen = (all: Awaited<ReturnType<typeof bars>>) => {
    expect(new Set(all.map((b) => b.isDone))).toEqual(new Set([true, false]))
    for (const bar of all) expect(bar).toEqual({ isDone: bar.isDone, isOutlined: true, isFilled: bar.isDone })
  }
  await open(page, '/')
  await expect(page.locator('.parts .done')).toHaveCount(3)
  seen(await bars('.parts span'))
  await page.goto('/check-in')
  await expect(page.locator('.progress .done')).toHaveCount(1)
  seen(await bars('.progress span'))

  await page.goto('/accounts')
  await page.getByRole('button', { name: 'Add an account' }).click()
  await page.getByLabel('What kind of account is it?').selectOption({ label: 'Credit card' })
  await page.getByLabel(/^How much/).fill('100')
  for (const mark of ['radio', 'checkbox'] as const) {
    await page.getByRole(mark).first().check()
    const drawn = await page.getByRole(mark, { checked: true }).first().evaluate((e) => ({ browser: getComputedStyle(e).appearance, ours: getComputedStyle(e, '::after').content }))
    expect(drawn, mark).toEqual({ browser: 'auto', ours: 'none' })
  }
})

test.describe('without the offline copy, which would answer with the font', () => {
  test.use({ serviceWorkers: 'block' })

  test('a choice is measured again when the font arrives late', async ({ page, backend, person }) => {
    await world({ backend, person })
    const words = 'Emergency fund for the whole of my family ($300)'
    const wide = () =>
      page.getByLabel('From', { exact: true }).evaluate((select, text) => {
        const { fontWeight, fontSize, fontFamily } = getComputedStyle(select)
        const pen = document.createElement('canvas').getContext('2d')!
        pen.font = `${fontWeight} ${fontSize} ${fontFamily}`
        return pen.measureText(text).width
      }, words)
    await open(page, '/give')
    await page.evaluate(() => document.fonts.ready)
    const withFont = await wide()

    let arrive!: () => void
    const late = new Promise<void>((resolve) => (arrive = resolve))
    await page.route(/\.woff2$/, async (route) => {
      await late
      await route.continue()
    })
    await page.reload()
    const from = page.getByLabel('From', { exact: true })
    await from.selectOption({ label: words })
    const without = await wide()
    expect(Math.abs(withFont - without), 'the two fonts must differ for this to show anything').toBeGreaterThan(4)
    // Between the two widths, so that the words are cut in one font only.
    await from.evaluate((select, room) => {
      const { paddingLeft, paddingRight } = getComputedStyle(select)
      select.style.flex = 'none'
      select.style.boxSizing = 'border-box'
      select.style.width = `${room + parseFloat(paddingLeft) + parseFloat(paddingRight)}px`
    }, (withFont + without) / 2)
    const whole = page.locator('.field', { has: from }).locator('.hint')
    await expect(whole).toHaveCount(without > withFont ? 1 : 0)
    arrive()
    await expect(whole).toHaveCount(withFont > without ? 1 : 0)
  })
})

test('with high contrast on, the bar of a job still shows how full it is', async ({ page, backend, person }) => {
  const w = new World({ backend, person })
  await w.account('Everyday', 'checking', usd(1000))
  await w.job('Dining', 'spending', { target: usd(200) }, usd(100))
  await w.ready()
  await page.emulateMedia({ forcedColors: 'active' })
  await open(page, '/jobs')
  const bar = await page.locator('.meter').evaluate((e) => {
    const behind = getComputedStyle(document.body).backgroundColor
    const { borderTopStyle, borderTopColor } = getComputedStyle(e)
    const part = e.firstElementChild!
    return { isOutlined: borderTopStyle === 'solid' && borderTopColor !== behind, isFilled: getComputedStyle(part).backgroundColor !== behind, share: part.clientWidth / e.clientWidth }
  })
  expect(bar).toEqual({ isOutlined: true, isFilled: true, share: 0.5 })
})

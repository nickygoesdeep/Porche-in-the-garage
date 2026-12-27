import { expect, finishSetup, test } from './fixtures.js'

test("the site's policy stops code and requests that aren't its own", async ({ page, stopped }) => {
  await finishSetup(page)
  expect(stopped).toEqual([])
  const got = await page.evaluate(async () => {
    const script = document.createElement('script')
    script.textContent = 'window.ran = true'
    document.body.append(script)
    const base = document.createElement('base')
    base.href = 'https://elsewhere.test/'
    document.head.append(base)
    const isSent = await fetch('https://elsewhere.test/', { method: 'POST', body: 'money' }).then(() => true, () => false)
    return { ran: 'ran' in window, isSent, base: document.baseURI }
  })
  expect(got).toMatchObject({ ran: false, isSent: false, base: expect.stringContaining('localhost') })
  await expect.poll(() => stopped.map((what) => what.split(' ')[0]).sort()).toEqual(['base-uri', 'connect-src', 'script-src-elem'])
  stopped.length = 0
})

test('every page is sent with the headers it has on the real site', async ({ page }) => {
  const response = await page.goto('/')
  expect(response!.headers()).toMatchObject({
    'content-security-policy': "frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': expect.stringContaining('camera=()'),
  })
})

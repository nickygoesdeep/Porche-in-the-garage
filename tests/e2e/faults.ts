import type { Page } from '@playwright/test'

/** Text running past the edge of its panel, box or block, text lying on other text, amounts and words cut in two, anything wider than the screen, and targets under 44px. */
export const faults = (page: Page) =>
  page.evaluate(async () => {
    // The order can change with the width, and a day in a list only has its real height once it was drawn, a moment after.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    // The blocks of the map glide to a new place, and pass over each other on the way.
    await Promise.allSettled(document.getAnimations().map((a) => a.finished))
    const found: string[] = []
    // A phone zooms out to fit a page that is too wide, so its window says it fits.
    if (document.documentElement.scrollWidth > Math.min(window.innerWidth, screen.width)) {
      const wide = [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > screen.width)
      found.push(`the page is wider than the screen: ${wide.at(-1)?.outerHTML.slice(0, 200)}`)
    }
    for (const box of document.querySelectorAll<HTMLElement>('.job-line, .go-line, .account-summary, .work-head, .suggestion, .waiting-link, .bills li, .latest li, .figure, .figures [role=row] > *, .card, .inset, .box, .notice, .block, .free-money, .txn, .txn-head, .to-check, .flow-line, .month')) {
      const outer = box.getBoundingClientRect()
      if (outer.width === 0) continue
      for (const text of box.querySelectorAll<HTMLElement>('span, strong, p, h2, dd, a, button')) {
        const inner = text.getBoundingClientRect()
        if (inner.width === 0 || text.closest('.unseen')) continue
        if (inner.right > outer.right + 1 || inner.bottom > outer.bottom + 1) found.push(`spills: ${text.textContent}`)
      }
    }
    // A name cut short with dots is meant to be wider than its space.
    for (const words of document.querySelectorAll<HTMLElement>('.block:not(.cut) > *, .block.cut > strong')) {
      if (words.clientWidth > 0 && words.scrollWidth > words.clientWidth + 1) found.push(`spills: ${words.parentElement!.textContent}`)
    }
    for (const words of document.querySelectorAll<HTMLElement>('.bills .words, .job-line .words, .job-status .words')) {
      const icon = words.querySelector('.icon')?.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(words.querySelector(':scope > span')!)
      const first = range.getClientRects()[0]
      const card = words.closest('.card')!
      const inside = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight)
      if ([...range.getClientRects()].some((r) => r.right > inside + 1)) found.push(`past its padding: ${words.textContent}`)
      if (icon && first && (first.top > icon.bottom || icon.top > first.bottom)) found.push(`icon alone: ${words.textContent}`)
    }
    for (const amount of document.querySelectorAll<HTMLElement>('strong, p, td, dd, span')) {
      if (amount.children.length > 0 || !/^[-\u2212+]?\$[\d,.]+$/.test(amount.textContent) || amount.closest('.unseen')) continue
      const range = document.createRange()
      range.selectNodeContents(amount)
      if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) found.push(`an amount cut in two: ${amount.textContent}`)
    }
    // No real word is so long that it needs cutting. An invented name of 40 letters is, and so is a web address.
    const LONGEST_WORD = 20
    for (const box of document.querySelectorAll<HTMLElement>('main, nav, header')) {
      const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
      while (texts.nextNode()) {
        const text = texts.currentNode
        if (text.parentElement!.closest('.unseen, .address, option, script, style')) continue
        for (const { 0: word, index } of text.textContent!.matchAll(/[\p{L}\p{N}']+/gu)) {
          const range = document.createRange()
          range.setStart(text, index)
          range.setEnd(text, index + word.length)
          const pieces = [...range.getClientRects()].filter((r) => r.width > 0)
          const isCut = new Set(pieces.map((r) => Math.round(r.top))).size > 1
          if (isCut && word.length <= LONGEST_WORD) found.push(`a word cut in two: ${word}, in ${text.textContent}`)
        }
      }
    }
    // Where letters can be, line by line: from the top of a capital to the foot of a g. Boxes may touch or overlap a little where lines stand close.
    const pen = document.createElement('canvas').getContext('2d')!
    const lines: { text: Text; isTab: boolean; left: number; right: number; top: number; bottom: number }[] = []
    const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (all.nextNode()) {
      const text = all.currentNode as Text
      const element = text.parentElement!
      if (!text.data.trim() || element.closest('.unseen, option, script, style') || !element.checkVisibility({ contentVisibilityAuto: true })) continue
      const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(element)
      const isTab = element.closest('nav') !== null
      pen.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
      const ink = pen.measureText('Hg')
      const range = document.createRange()
      range.selectNodeContents(text)
      for (const r of range.getClientRects()) {
        const line = { text, isTab, left: r.left, right: r.right, top: r.top + ink.fontBoundingBoxAscent - ink.actualBoundingBoxAscent, bottom: r.top + ink.fontBoundingBoxAscent + ink.actualBoundingBoxDescent }
        // What a box cuts off isn't drawn.
        for (let e: Element | null = element; e && e !== document.body; e = e.parentElement) {
          if (getComputedStyle(e).overflowX === 'visible') continue
          const box = e.getBoundingClientRect()
          line.left = Math.max(line.left, box.left)
          line.right = Math.min(line.right, box.right)
          line.top = Math.max(line.top, box.top)
          line.bottom = Math.min(line.bottom, box.bottom)
        }
        if (line.right > line.left && line.bottom > line.top) lines.push(line)
      }
    }
    lines.sort((a, b) => a.top - b.top)
    lines.forEach((a, i) => {
      for (const b of lines.slice(i + 1)) {
        if (b.top > a.bottom - 1) break
        // The page scrolls under the tabs, so its words may be where theirs are. Two of the tabs' own words may not.
        if (a.isTab !== b.isTab) continue
        if (a.text !== b.text && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1) found.push(`lies on other text: ${b.text.data} on ${a.text.data}`)
      }
    })
    for (const target of document.querySelectorAll<HTMLElement>('button, a:not(p a), select, input')) {
      const { width, height } = (target.closest('label') ?? target).getBoundingClientRect()
      if (width > 0 && (width < 44 || height < 44)) found.push(`small target: ${target.outerHTML.slice(0, 100)}`)
    }
    return found
  })

/** Words that can't be told from what is behind them: under 4.5:1, or 3:1 when they are large. */
export const faint = (page: Page) =>
  page.evaluate(() => {
    const parts = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number)
    const light = (color: string) => {
      const [r, g, b] = parts(color).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number]
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const behind = (from: Element) => {
      for (let e: Element | null = from; e; e = e.parentElement) {
        const color = getComputedStyle(e).backgroundColor
        if (parts(color)[3] !== 0) return color
      }
      return 'rgb(255, 255, 255)'
    }
    const found: string[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const element = walker.currentNode.parentElement!
      // What can't be used is meant to look it.
      if (!walker.currentNode.textContent!.trim() || element.closest('.unseen, script, style, option, :disabled') || !element.checkVisibility()) continue
      const style = getComputedStyle(element)
      const [low, high] = [light(style.color), light(behind(element))].sort((a, b) => a - b) as [number, number]
      const size = parseFloat(style.fontSize)
      const needed = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5
      const ratio = (high + 0.05) / (low + 0.05)
      if (ratio < needed) found.push(`${ratio.toFixed(2)}: ${walker.currentNode.textContent}`)
    }
    return found
  })

/** The words on each filled button that can be pressed. A screen has one at most. */
export const filled = (page: Page) =>
  page.locator('.button:not(.outline, .text, :disabled):visible').allTextContents()

/** How wide the panels are, leaving out any inside another. */
export const panelWidths = (page: Page) =>
  page.locator('main .card').evaluateAll((all) => [
    ...new Set(all.filter((e) => !e.parentElement!.closest('.card')).map((e) => Math.round(e.getBoundingClientRect().width))),
  ])

/** The text size set in the browser. Set it before the app is opened. */
export async function setTextSize(page: Page, size: 16 | 32) {
  const browser = await page.context().newCDPSession(page)
  await browser.send('Page.setFontSizes', { fontSizes: { standard: size } })
}

/** What is wrong with the screen as it is now, at each width the design names. Nothing wrong is {}. */
export async function faultsAtEveryWidth(page: Page) {
  const all: Record<number, string[]> = {}
  for (const width of [320, 390, 900, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    const found = await faults(page)
    if (found.length > 0) all[width] = found
  }
  return all
}

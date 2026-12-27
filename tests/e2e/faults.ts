import type { Page } from '@playwright/test'

/** Text running past the edge of its tile or card, amounts and words cut in two, anything wider than the screen, and targets under 44px. */
export const faults = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = []
    // A phone zooms out to fit a page that is too wide, so its window says it fits.
    if (document.documentElement.scrollWidth > Math.min(window.innerWidth, screen.width)) {
      const wide = [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > screen.width)
      found.push(`the page is wider than the screen: ${wide.at(-1)?.outerHTML.slice(0, 200)}`)
    }
    for (const box of document.querySelectorAll<HTMLElement>('.tile, .card, .block, .free-money, .txn')) {
      const outer = box.getBoundingClientRect()
      if (outer.width === 0) continue
      for (const text of box.querySelectorAll<HTMLElement>('span, strong, p, h2, dd, a, button')) {
        const inner = text.getBoundingClientRect()
        if (inner.width === 0 || text.closest('.unseen')) continue
        if (inner.right > outer.right + 1 || inner.bottom > outer.bottom + 1) found.push(`spills: ${text.textContent}`)
      }
    }
    for (const words of document.querySelectorAll<HTMLElement>('.bills .words')) {
      const icon = words.querySelector('.icon')?.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(words.querySelector(':scope > span')!)
      const first = range.getClientRects()[0]
      const card = words.closest('.card')!
      const inside = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight)
      if ([...range.getClientRects()].some((r) => r.right > inside + 1)) found.push(`past its padding: ${words.textContent}`)
      if (icon && first && (first.top > icon.bottom || icon.top > first.bottom)) found.push(`icon alone: ${words.textContent}`)
    }
    for (const amount of document.querySelectorAll<HTMLElement>('strong, p, td, span')) {
      if (amount.children.length > 0 || !/^-?\$[\d,.]+$/.test(amount.textContent) || amount.closest('.unseen')) continue
      const range = document.createRange()
      range.selectNodeContents(amount)
      if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) found.push(`an amount cut in two: ${amount.textContent}`)
    }
    // A word that has room on a line of its own never needs cutting. A longer one, such as a name of 40 letters, does.
    // So does a web address, which is one long word.
    for (const box of document.querySelectorAll<HTMLElement>('.card, .tile, .block, .notice, .lead, .title')) {
      const style = getComputedStyle(box)
      const room = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
      while (texts.nextNode()) {
        const text = texts.currentNode
        if (text.parentElement!.closest('.unseen, .address, option, script, style')) continue
        for (const { 0: word, index } of text.textContent!.matchAll(/[\p{L}\p{N}']+/gu)) {
          const range = document.createRange()
          range.setStart(text, index)
          range.setEnd(text, index + word.length)
          const pieces = [...range.getClientRects()].filter((r) => r.width > 0)
          const width = pieces.reduce((sum, r) => sum + r.width, 0)
          if (new Set(pieces.map((r) => Math.round(r.top))).size > 1 && (width <= room || word.length <= 12)) found.push(`a word cut in two: ${word}`)
        }
      }
    }
    for (const target of document.querySelectorAll<HTMLElement>('main button, main a:not(p a), select, input')) {
      const { width, height } = (target.closest('label') ?? target).getBoundingClientRect()
      if (width > 0 && (width < 44 || height < 44)) found.push(`small target: ${target.outerHTML.slice(0, 100)}`)
    }
    return found
  })

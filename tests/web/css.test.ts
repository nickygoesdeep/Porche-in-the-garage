import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { appCss, cssFiles } from './css.js'

it('theme.css only loads the other files, each of them once', () => {
  const theme = readFileSync('web/src/theme.css', 'utf8')
  expect(theme.trim().split('\n').filter((line) => !line.startsWith('@import '))).toEqual([])
  expect(cssFiles().toSorted()).toEqual(readdirSync('web/src/styles').map((name) => `./styles/${name}`).toSorted())
})

it('uses three weights only, and says so for what a browser makes bold by itself', () => {
  // The @font-face rules give the whole range the file holds.
  const css = appCss().replaceAll(/@font-face \{[^}]*\}/g, '')
  const weights = [...css.matchAll(/font-weight: ([^;]+);|font: (\d+) /g)].map((found) => found[1] ?? found[2])
  expect([...new Set(weights)].toSorted()).toEqual(['400', '500', '600'])
  expect(css).toMatch(/h1,\s*h2,\s*h3,\s*h4,\s*strong,\s*b \{\s*font-weight: 600;/)
})

it('loads what is general before what is for one part', () => {
  const at = (name: string) => cssFiles().indexOf(`./styles/${name}.css`)
  expect(at('controls')).toBeLessThan(at('lists'))
  expect(at('shell')).toBeLessThan(at('money'))
  expect(appCss()).not.toMatch(/\.aside\b/)
})

it('takes away the outline of a field only where its box can have one instead', () => {
  const css = appCss().replace(/\/\*[\s\S]*?\*\//g, '')
  /** What stands in the block that starts with these words. */
  const inside = (start: string) => {
    const from = css.indexOf(start)
    if (from < 0) return ''
    let depth = 0
    for (let i = css.indexOf('{', from); i < css.length; i++) {
      if (css[i] === '{') depth++
      if (css[i] === '}' && --depth === 0) return css.slice(from, i + 1)
    }
    return ''
  }
  const withHas = inside('@supports selector(:has(*))')
  expect(withHas).toMatch(/\.box input,\s*\.box select \{\s*outline: 0;/)
  expect(css.replace(withHas, '')).not.toMatch(/outline: 0;/)
  // The field for a file can't be seen, so its button shows the focus.
  expect(inside('@supports not selector(:has(*))')).toMatch(/\.file-choice \.button:focus-within \{\s*outline: 2px solid var\(--action-text\);/)
})

it('starts a date at the left on an iPhone, which would put it in the middle', () => {
  expect(appCss()).toMatch(/\.box input::-webkit-date-and-time-value \{\s*margin: 0;\s*text-align: left;\s*\}/)
})

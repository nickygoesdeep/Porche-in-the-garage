import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { appCss, cssFiles } from './css.js'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const under = (dir: string, end: RegExp) =>
  readdirSync(new URL(dir, root), { recursive: true, encoding: 'utf8' }).filter((f) => end.test(f)).map((f) => read(`${dir}/${f}`)).join('\n')

const css = appCss().replace(/\/\*[\s\S]*?\*\//g, '')
const code = under('web/src', /\.tsx?$/)
const isIn = (text: string, name: string) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(text)
/** The classes in what comes before each `{`, so that a decimal in a value is not taken for one. */
const classes = [...new Set([...css.matchAll(/([^{}]+)\{/g)].flatMap(([, rule]) => [...rule!.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]!)))]
/** Put together in `fields.tsx` from the kind of field. */
const BUILT = ['money-input', 'percent-input']

it('has these files of css and no others, in this order', () => {
  const FILES = ['fonts', 'tokens', 'base', 'controls', 'lists', 'map', 'shell', 'money', 'activity', 'steps', 'ai', 'settings']
  expect(cssFiles()).toEqual(FILES.map((name) => `./styles/${name}.css`))
})

it('styles nothing that no screen has', () => {
  expect(classes.length).toBeGreaterThan(50)
  expect(classes.filter((c) => !BUILT.includes(c) && !isIn(code, c))).toEqual([])
})

it('defines no colour that nothing uses', () => {
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!))
  const used = new Set([...`${css}\n${code}`.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]!))
  expect([...defined].filter((t) => !used.has(t))).toEqual([])
})

it('has nothing left of the old look', () => {
  const OLD = ['tile', 'tiles', 'tile-top', 'tile-foot', 'tile-name', 'tile-amount', 'tile-words', 'level', 'chip', 'rail-only', 'two-wide', 'done-cards', 'step-actions', 'starters', 'aside']
  expect(classes.filter((c) => OLD.includes(c))).toEqual([])
  expect(css).not.toMatch(/--(selected|good|block-ink|warning-on-fill|[\w-]+-fill)\b|Bricolage|px dashed var\(--action/)
  expect(read('package.json')).not.toContain('bricolage')
})

it('the browser checks look for parts that are really there', () => {
  // After a rename they would still pass, while looking at less.
  const lists = [...read('tests/e2e/faults.ts').matchAll(/(?:querySelectorAll(?:<\w+>)?|closest|querySelector|locator)\('([^']+)'\)/g)].map((m) => m[1]!)
  const names = [...new Set(lists.flatMap((l) => [...l.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]!)))]
  expect(names.length).toBeGreaterThan(5)
  expect(names.filter((n) => !isIn(code, n))).toEqual([])
})

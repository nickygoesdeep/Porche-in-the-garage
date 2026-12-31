import { readdirSync, readFileSync } from 'node:fs'
import ts from 'typescript'
import { expect, it } from 'vitest'
import { appCss, cssFiles } from './css.js'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const sources = readdirSync(new URL('web/src', root), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => read(`web/src/${f}`))

const css = appCss().replace(/\/\*[\s\S]*?\*\//g, '')
/** The classes in what comes before each `{`, so that a decimal in a value is not taken for one. */
const classes = [...new Set([...css.matchAll(/([^{}]+)\{/g)].flatMap(([, rule]) => [...rule!.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]!)))]

/** Put together while the app runs, from a kind of job or field or the tone of some words. */
const BUILT = ['bill', 'spending', 'goal', 'debt', 'soon', 'money-input', 'percent-input']

/** The words in an expression that can end up in the class: not what is only compared with, nor a piece that is stuck to a value. */
function wordsIn(node: ts.Node): string[] {
  if (ts.isStringLiteralLike(node)) return node.text.split(/\s+/)
  if (ts.isTemplateExpression(node)) {
    const pieces = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)]
    const whole = pieces.flatMap((text, i) => text.replace(i > 0 ? /^\S+/ : /^$/, '').replace(i < pieces.length - 1 ? /\S+$/ : /$^/, '').split(/\s+/))
    return [...whole, ...node.templateSpans.flatMap((span) => wordsIn(span.expression))]
  }
  if (ts.isBinaryExpression(node) && /^[!=]==?$/.test(node.operatorToken.getText())) return []
  const found: string[] = []
  node.forEachChild((child) => void found.push(...wordsIn(child)))
  return found
}

/** Every class name that is given to an element: in `className`, as an attribute or in props that are passed on. */
function namesGiven(files: string[]): Set<string> {
  const names = new Set(BUILT)
  const look = (node: ts.Node) => {
    if ((ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) && node.name.getText() === 'className' && node.initializer) {
      for (const word of wordsIn(node.initializer)) if (word) names.add(word)
    }
    node.forEachChild(look)
  }
  for (const text of files) look(ts.createSourceFile('a.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX))
  return names
}
const given = namesGiven(sources)

/** The classes that the browser checks look for. */
const lists = [...read('tests/e2e/faults.ts').matchAll(/(?:querySelectorAll(?:<\w+>)?|closest|querySelector|locator)\('([^']+)'\)/g)].map((m) => m[1]!)
const checked = [...new Set(lists.flatMap((l) => [...l.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]!)))]

it('has these files of css and no others, in this order', () => {
  const FILES = ['fonts', 'tokens', 'base', 'controls', 'lists', 'map', 'shell', 'money', 'activity', 'steps', 'ai', 'settings']
  expect(cssFiles()).toEqual(FILES.map((name) => `./styles/${name}.css`))
})

it('styles nothing that no screen has', () => {
  expect(classes.length).toBeGreaterThan(50)
  expect(classes.filter((c) => !given.has(c))).toEqual([])
})

it('defines no colour that nothing uses', () => {
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!))
  const used = new Set([...`${css}\n${sources.join('\n')}`.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]!))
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
  expect(checked.length).toBeGreaterThan(5)
  expect(checked.filter((n) => !given.has(n))).toEqual([])
})

it('sees a class that was given another name, also when its word is still used for other things', () => {
  for (const name of ['txn', 'card', 'block', 'notice', 'figure', 'month', 'inset', 'box', 'suggestion', 'bills', 'latest', 'job-line', 'free-money']) {
    expect(classes, name).toContain(name)
    expect(checked, name).toContain(name)
    // In every className, and nowhere else.
    const word = new RegExp(`(?<![\\w-])${name}(?![\\w-])`, 'g')
    const renamed = sources.map((text) => text.replace(/className(?:=|: )(?:"[^"]*"|'[^']*'|\{[^\n]*)/g, (all) => all.replace(word, 'renamed')))
    expect(renamed.join('\n'), name).not.toBe(sources.join('\n'))
    const left = namesGiven(renamed)
    expect(checked.filter((n) => !left.has(n)), name).toEqual([name])
    expect(classes.filter((c) => !left.has(c)), name).toEqual([name])
  }
})

it('keeps no built name that no css has', () => {
  expect(BUILT.filter((name) => !classes.includes(name))).toEqual([])
})

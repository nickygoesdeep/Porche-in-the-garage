import { expect, it } from 'vitest'
import { appCss } from './css.js'

const css = appCss()
const [light, dark] = css.split('prefers-color-scheme: dark').map(
  (part) => Object.fromEntries([...part.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, hex]) => [name!, hex!])),
)

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].toSorted((x, y) => x - y)
  return (high! + 0.05) / (low! + 0.05)
}

const THEMES: [string, Record<string, string>][] = [['light', { ...light }], ['dark', { ...light, ...dark }]]
const TINTS = ['bill-tint', 'spending-tint', 'goal-tint']

it.each(THEMES)('text can be read on everything it stands on, in %s', (_name, colors) => {
  const pairs = {
    ink: ['card', 'ground', 'track', ...TINTS], muted: ['card', 'ground', 'track'], 'action-text': ['card', 'ground'],
    warning: ['card', 'ground', ...TINTS], 'on-action': ['action'],
  }
  for (const [text, behind] of Object.entries(pairs)) {
    for (const on of behind) expect(contrast(colors[text] ?? '#000000', colors[on] ?? '#000000'), `${text} on ${on}`).toBeGreaterThanOrEqual(4.5)
  }
})

it.each(THEMES)('fields, buttons and steps still to do can be seen, in %s', (_name, colors) => {
  for (const edge of ['field', 'action']) {
    for (const on of ['card', 'ground', 'track']) expect(contrast(colors[edge] ?? '#000000', colors[on] ?? '#000000'), `${edge} on ${on}`).toBeGreaterThanOrEqual(3)
  }
  for (const bar of ['progress', 'parts']) expect(css).toMatch(new RegExp(`\\.${bar} span \\{[^}]*box-shadow: inset 0 0 0 1px var\\(--field\\)`))
})

it.each(['light', 'dark'])('has every colour of the design, in %s', (name) => {
  const DESIGN = {
    light: { ground: '#f3f5f4', card: '#ffffff', ink: '#1b2321', muted: '#5d6865', line: '#e6eae8', edge: '#dfe4e2', field: '#7b8783', track: '#e9edeb', action: '#1d5b63', 'on-action': '#ffffff', 'action-text': '#1d5b63', warning: '#a63d2f', bill: '#6d93c4', spending: '#d6a94f', goal: '#5b9a8b', 'bill-tint': '#dae5f3', 'spending-tint': '#f5e8c9', 'goal-tint': '#d5e7e2', hatch: '#dde3e0' },
    dark: { ground: '#121615', card: '#1b201f', ink: '#edf1ef', muted: '#a3aeaa', line: '#2a3130', edge: '#2a3130', field: '#7a8782', track: '#2d3534', action: '#8fc9cf', 'on-action': '#0f2428', 'action-text': '#8fc9cf', warning: '#f0a093', bill: '#83a7d6', spending: '#d9b267', goal: '#6fae9f', 'bill-tint': '#2c3d54', 'spending-tint': '#51432a', 'goal-tint': '#2a4841', hatch: '#333c3a' },
  }
  expect(name === 'light' ? light : dark).toMatchObject(DESIGN[name as 'light' | 'dark'])
})

it('uses no colour that is not there', () => {
  const made = new Set([...css.matchAll(/(--[\w-]+):/g)].map((found) => found[1]))
  expect([...css.matchAll(/var\((--[\w-]+)/g)].map((found) => found[1]).filter((name) => !made.has(name))).toEqual([])
})

it.each([
  ['light', { ...light }],
  ['dark', { ...light, ...dark }],
])('what is done stands out from what is still to do, and from its card, in %s', (_name, colors) => {
  expect(contrast(colors.progress ?? '#000000', colors.todo!)).toBeGreaterThanOrEqual(3)
  for (const behind of ['card', 'ground']) expect(contrast(colors.progress ?? '#000000', colors[behind]!), behind).toBeGreaterThanOrEqual(3)
  for (const bar of ['progress', 'parts']) expect(css).toMatch(new RegExp(`\\.${bar} \\.done \\{[^}]*background: var\\(--progress\\)`))
})

it('sizes text in rem, so that it follows the size chosen in the browser', () => {
  expect(css).not.toMatch(/font(-size)?:[^;]*\dpx/)
})

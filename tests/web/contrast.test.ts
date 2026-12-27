import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const css = readFileSync(new URL('../../web/src/theme.css', import.meta.url), 'utf8')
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

it.each([
  ['light', { ...light }],
  ['dark', { ...light, ...dark }],
])('text on a tile can be read over every fill in %s', (_name, colors) => {
  for (const text of ['ink', 'warning-on-fill']) {
    for (const fill of ['card', 'bill-fill', 'bill-fill-short', 'spending-fill', 'goal-fill']) {
      expect(contrast(colors[text] ?? '#000000', colors[fill]!), `${text} on ${fill}`).toBeGreaterThanOrEqual(4.5)
    }
  }
  expect(css).toMatch(/\.tile\.warned \.tile-words \{\s*color: var\(--warning-on-fill\)/)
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

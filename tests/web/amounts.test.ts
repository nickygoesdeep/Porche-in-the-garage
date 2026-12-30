import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import { exact, held, paid } from '../../web/src/lib/amounts.js'

it.each([
  [165_000, '$1,650.00'], [-1690, '\u2212$16.90'], [0, '$0.00'], [-0, '$0.00'], [5, '$0.05'], [-220_510, '\u2212$2,205.10'], [123_456_789, '$1,234,567.89'],
])('writes %i cents in a list as %s', (cents, text) => expect(exact(cents)).toBe(text))

it.each([[-8412, '$84.12'], [215_000, '+$2,150.00'], [0, '$0.00']])('writes a purchase of %i cents as %s', (cents, text) => {
  expect(paid(cents)).toBe(text)
})

it.each([[10_000, '$100'], [-28_371, '\u2212$283.71'], [-3800, '\u2212$38'], [0, '$0']])('writes %i cents held by a job in a choice as %s', (cents, text) => {
  expect(held(cents)).toBe(text)
})

it('always shows two decimals, and never loses a cent', () => {
  fc.assert(
    fc.property(fc.integer({ min: -1e11, max: 1e11 }), (cents) => {
      expect(exact(cents)).toMatch(/^\u2212?\$\d{1,3}(,\d{3})*\.\d\d$/)
      expect(Number(exact(cents).replace('\u2212', '-').replaceAll(/[$,.]/g, ''))).toBe(cents === 0 ? 0 : cents)
    }),
  )
})

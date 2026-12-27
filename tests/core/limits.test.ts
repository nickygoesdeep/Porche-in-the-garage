import { describe, expect, it } from 'vitest'
import { cutTo, lengthOf } from '../../core/src/limits.js'

describe('cutTo', () => {
  it('leaves what fits, and cuts the rest as the database counts', () => {
    expect(cutTo('Nimbus Mobile', 13)).toBe('Nimbus Mobile')
    expect(cutTo('Nimbus Mobile', 7)).toBe('Nimbus')
    expect(cutTo('x'.repeat(400), 100)).toBe('x'.repeat(100))
    expect(lengthOf(cutTo('\u{1F600}'.repeat(400), 100))).toBe(100)
  })

  it('never splits what reads as one character', () => {
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'
    expect(cutTo(`ab${family}`, 6)).toBe('ab')
    expect(cutTo('cafe\u0301', 4)).toBe('caf')
  })
})

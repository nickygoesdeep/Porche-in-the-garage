import { describe, expect, it } from 'vitest'
import { rateLimiter } from '../../api/_lib/rateLimit.js'

const at = (over: Partial<Parameters<typeof rateLimiter>[0]> = {}) => {
  let time = 1_000_000
  const take = rateLimiter({ now: () => time, ...over })
  return { take, wait: (ms: number) => void (time += ms) }
}
const times = (count: number, run: () => unknown) => Array.from({ length: count }, run)

describe('rateLimiter', () => {
  it('allows 60 a minute, then says how long to wait', () => {
    const { take, wait } = at()
    expect(times(60, () => take('a'))).toEqual(times(60, () => null))
    expect(take('a')).toBe(60)
    wait(45_500)
    expect(take('a')).toBe(15)
    wait(14_500)
    expect(take('a')).toBeNull()
  })

  it('counts any 60 seconds, not each minute of the clock, and a refused call is not counted', () => {
    const { take, wait } = at()
    times(30, () => take('a'))
    wait(40_000)
    times(30, () => take('a'))
    times(100, () => expect(take('a')).toBe(20))
    wait(20_000)
    expect(times(30, () => take('a'))).toEqual(times(30, () => null))
    expect(take('a')).toBe(40)
  })

  it('keeps each caller apart', () => {
    const { take } = at()
    times(60, () => take('a'))
    expect(take('b')).toBeNull()
  })

  it('counts several calls sent together as that many', () => {
    const { take } = at()
    expect(take('a', 59)).toBeNull()
    expect(take('a', 2)).toBe(60)
    expect(take('a', 1)).toBeNull()
    expect(take('b', 61)).toBe(60)
  })

  it('remembers a limited number of callers, and forgets the one quiet the longest', () => {
    const { take } = at({ most: 1, mostCallers: 2 })
    take('a')
    take('b')
    expect(take('a')).toBe(60)
    take('c')
    expect(take('b')).toBeNull()
    expect(take('c')).toBe(60)
  })
})

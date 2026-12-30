import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiSuggestion } from '../../data/aiSuggestions.js'
import { readCopy, writeCopy, type AppData } from '../../web/src/lib/savedCopy.js'
import { ledger } from '../core/build.js'

/** A browser's store with room for so many characters. */
function store(room: number) {
  const kept = new Map<string, string>()
  const target = {
    getItem: (key: string) => kept.get(key) ?? null,
    removeItem: (key: string) => void kept.delete(key),
    setItem: (key: string, value: string) => {
      const others = [...kept].filter(([k]) => k !== key).reduce((sum, [k, v]) => sum + k.length + v.length, 0)
      if (others + key.length + value.length > room) throw new DOMException('full', 'QuotaExceededError')
      kept.set(key, value)
    },
  }
  // Object.keys lists what is kept, as it does on the real one.
  return new Proxy(target, {
    ownKeys: () => [...kept.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  })
}

const suggestions = (size: number) => [{ id: 's', content: 'x'.repeat(size) } as unknown as AiSuggestion]
const data = (size: number): AppData => ({ ledger: ledger({}), profile: null, checkins: [], promises: [], rules: [], imports: [], dismissed: [], suggestions: suggestions(size), loadedAt: 1 })
const use = (room: number) => {
  vi.stubGlobal('localStorage', store(room))
  localStorage.setItem('sb-test-auth-token', JSON.stringify({ user: { id: 'me' } }))
}

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the saved copy', () => {
  it('keeps suggestions with the rest', () => {
    use(100_000)
    writeCopy('me', data(100))
    expect(readCopy('me')).toEqual(data(100))
  })

  it('keeps the money and marks the suggestions as missing when they do not fit', () => {
    use(10_000)
    writeCopy('me', data(20_000))
    expect(readCopy('me')).toEqual({ ...data(0), suggestions: null })
  })

  it('never lets suggestions fill the store that signing in and saving need too', () => {
    use(5_000_000)
    writeCopy('me', data(4_900_000))
    expect(readCopy('me')?.suggestions).toBeNull()
  })

  it('keeps nothing when not even the money fits, so no older money is shown', () => {
    use(1_000)
    writeCopy('me', { ...data(0), suggestions: [] })
    expect(readCopy('me')).not.toBeNull()
    writeCopy('me', { ...data(0), rules: [{ text: 'x'.repeat(2_000) }] as never })
    expect(readCopy('me')).toBeNull()
  })
})

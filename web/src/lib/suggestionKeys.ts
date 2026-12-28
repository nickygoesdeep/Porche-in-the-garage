import type { Suggestion } from '../../../core/src/suggest.js'

/**
 * Each suggestion with a key of its own for a list. One job can be suggested twice, for this month and the
 * next, so the key counts how many times that job has come up.
 */
export function withKeys(suggestions: Suggestion[]): { suggestion: Suggestion; key: string }[] {
  const seen = new Map<string, number>()
  return suggestions.map((suggestion) => {
    const move = `${suggestion.fromJobId}-${suggestion.toJobId}`
    const count = (seen.get(move) ?? 0) + 1
    seen.set(move, count)
    return { suggestion, key: `${move}-${count}` }
  })
}

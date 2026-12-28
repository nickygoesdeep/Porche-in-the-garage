import type { Cents } from './types.js'

const NUMBER = /^(\d+|[1-9]\d{0,2}(?:,\d{3})+)?(?:\.(\d{1,2}))?$/

/** Cents from text such as "$1,204.00", "(45.10)", "45.10-" or "45.10 DR"; null for anything unclear. */
export function parseAmount(raw: string): Cents | null {
  let text = raw.trim().replace('\u2212', '-')
  const signs: boolean[] = []
  const strip = (pattern: RegExp, negative: boolean) => {
    const rest = text.replace(pattern, '$1')
    if (rest !== text) signs.push(negative)
    text = rest
  }
  strip(/^\((.*)\)$/, true)
  strip(/^(.*\S)\s*DR$/i, true)
  strip(/^(.*\S)\s*CR$/i, false)
  strip(/^(.*)-$/, true)
  strip(/^(\$?)-/, true)
  strip(/^(\$?)\+/, false)

  const [, whole = '', fraction = ''] = NUMBER.exec(text.replace('$', '')) ?? []
  if (signs.length > 1 || text.lastIndexOf('$') > 0 || whole + fraction === '') return null
  const cents = Number(whole.replaceAll(',', '') + fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) return null
  return signs[0] && cents !== 0 ? -cents : cents
}

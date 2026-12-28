import type { Cents } from './types.js'

/** "$200", "$1,204.50", "-$38": cents are shown only when there are any. */
export function formatCents(cents: Cents): string {
  const size = Math.abs(cents)
  const rest = size % 100
  const dollars = String((size - rest) / 100).replace(/\B(?=(\d{3})+$)/g, ',')
  return `${cents < 0 ? '-' : ''}$${dollars}${rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`}`
}

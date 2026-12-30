import type { Block, BlockItem } from './blockLayout.js'

export interface KeyEntry {
  kind: 'bill' | 'spending' | 'goal' | 'free'
  name: string
}

/** What the map's colours mean: only the kinds drawn, and the free money when its block can't say so itself. */
export function mapKey(items: BlockItem[], blocks: Block[]): KeyEntry[] {
  const has = (kind: BlockItem['kind']) => blocks.some((b) => b.kind === kind)
  const key: KeyEntry[] = []
  if (has('bill')) key.push({ kind: 'bill', name: 'Bills' })
  if (has('spending')) key.push({ kind: 'spending', name: 'Spending' })
  if (has('debt')) key.push({ kind: 'goal', name: 'Goals and debt' })
  else if (has('goal')) key.push({ kind: 'goal', name: 'Goals' })
  if (items.some((i) => i.kind === 'free') && !blocks.some((b) => b.kind === 'free' && b.said)) key.push({ kind: 'free', name: 'No job yet' })
  return key
}

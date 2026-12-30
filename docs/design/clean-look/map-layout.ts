/** web/src/lib/blockLayout.ts with the changes the clean look needs. squarify and worstShape are the app's own. */
import { formatCents } from '../../../../core/src/money.js'
import type { Cents, Job } from '../../../../core/src/types.js'

export interface BlockItem { id: string; label: string; amount: Cents; kind: Job['kind'] | 'free' }
interface Rect { x: number; y: number; width: number; height: number }
/** `said` is how its words are set, or null when they don't fit: then it is drawn plain. */
export interface Block extends BlockItem, Rect { said: { padding: number; cut: boolean } | null; radius: number }
type Weighed = BlockItem & { weight: number }

/** CHANGED: one size of text, the same for name and amount, instead of five pairs from 13/15 to 19/36. Only the padding gives. */
export const LABEL = 14
export const LINE = 1.3
const PADDINGS = [10, 6]
/** CHANGED from 6. */
export const GAP = 3
const RADIUS = 5
/** NEW: no block is drawn smaller than this share of the map, so the smallest can still be seen. */
const LEAST_SHARE = 0.004
/** CHANGED from 44: a cut name shows at least about six letters. */
const LEAST_CUT_WIDTH = 56

/** CHANGED: measured from Hanken Grotesk at 500, a little over. */
function textWidth(text: string, size = LABEL): number {
  let ems = 0
  for (const char of text) {
    if (/[ .,:;'!|iIjl]/.test(char)) ems += 0.29
    else if (/[frt()\/-]/.test(char)) ems += 0.44
    else if (/[MW]/.test(char)) ems += 0.98
    else if (/[mw@%]/.test(char)) ems += 0.88
    else if (/[A-Z&]/.test(char)) ems += 0.76
    else if (/[\x20-\x7e]/.test(char)) ems += 0.6
    else ems += 1.2
  }
  return ems * size
}

function linesNeeded(label: string, width: number): number | null {
  let lines = 1, used = 0
  for (const word of label.trim().split(/\s+/)) {
    const wide = textWidth(word)
    if (wide > width) return null
    const joined = used === 0 ? wide : used + textWidth(' ') + wide
    if (joined > width) lines++
    used = joined > width ? wide : joined
  }
  return lines
}

/** CHANGED: whole name first, then cut on one line, then null. It no longer fails the whole map. */
function wordsFor({ label, amount, kind }: BlockItem, { width, height }: Rect): Block['said'] {
  for (const cut of [false, true]) for (const padding of PADDINGS) {
    const inner = width - GAP - 2 * padding
    const lines = cut ? (inner >= LEAST_CUT_WIDTH ? 1 : null) : linesNeeded(label, inner)
    // The free money's amount is the large figure above the map.
    const isFree = kind === 'free'
    if (lines === null || (isFree && cut) || (!isFree && textWidth(formatCents(amount)) > inner)) continue
    if ((lines + (isFree ? 0 : 1)) * LABEL * LINE + 2 * padding + GAP <= height) return { padding, cut }
  }
  return null
}

const total = (items: Weighed[]) => items.reduce((sum, i) => sum + i.weight, 0)

function worstShape(row: Weighed[], side: number, areaPerCent: number): number {
  const depth = (total(row) * areaPerCent) / side
  return Math.max(...row.map((i) => {
    const length = (i.weight * areaPerCent) / depth
    return Math.max(length / depth, depth / length)
  }))
}

function squarify(items: Weighed[], space: Rect): Rect[] {
  if (items.length === 0) return []
  const { x, y, width, height } = space
  const areaPerCent = (width * height) / total(items)
  const side = Math.min(width, height)
  let count = 1
  while (count < items.length && worstShape(items.slice(0, count + 1), side, areaPerCent) <= worstShape(items.slice(0, count), side, areaPerCent)) count++
  const row = items.slice(0, count)
  const isLast = count === items.length
  const tall = width >= height
  const depth = isLast ? (tall ? width : height) : (total(row) * areaPerCent) / side
  let at = 0
  const rects = row.map((i): Rect => {
    const length = (i.weight / total(row)) * side
    const rect = tall ? { x, y: y + at, width: depth, height: length } : { x: x + at, y, width: length, height: depth }
    at += length
    return rect
  })
  const rest = tall ? { x: x + depth, y, width: width - depth, height } : { x, y: y + depth, width, height: height - depth }
  return [...rects, ...squarify(items.slice(count), rest)]
}

/** CHANGED: every amount is drawn. Nothing is folded into "N others" and nothing is left out; `unsaid` are the blocks without words, largest first. */
export function layoutBlocks(given: BlockItem[], size: { width: number; height: number }): { blocks: Block[]; unsaid: BlockItem[] } {
  const all = given.reduce((sum, i) => sum + i.amount, 0)
  const items = given.toSorted((a, b) => b.amount - a.amount).map((i): Weighed => ({ ...i, weight: Math.max(i.amount, all * LEAST_SHARE) }))
  const rects = squarify(items, { x: 0, y: 0, ...size })
  const blocks = items.map((item, i): Block => {
    const rect = rects[i]!
    return { ...item, ...rect, said: wordsFor(item, rect), radius: Math.min(RADIUS, (Math.min(rect.width, rect.height) - GAP) / 4) }
  })
  return { blocks, unsaid: blocks.filter((b) => !b.said && b.kind !== 'free') }
}

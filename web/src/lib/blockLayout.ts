import { formatCents } from '../../../core/src/money.js'
import type { Cents, Job } from '../../../core/src/types.js'

/** `free` is money with no job yet. Amounts are above zero. */
export interface BlockItem {
  id: string
  label: string
  amount: Cents
  kind: Job['kind'] | 'free'
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** `said` is how its words are set, or null when they don't fit: then it is drawn plain. `cut` is a name on one line, cut short with dots. */
export interface Block extends BlockItem, Rect {
  said: { padding: number; cut: boolean } | null
  radius: number
}

type Weighed = BlockItem & { weight: number }

/** One size of text for name and amount, the same as `.block` in map.css. Only the padding gives. */
const LABEL = 14
const LINE = 1.3
const PADDINGS = [10, 6]
/** Space between blocks. Each block gives up half of it on every side. */
export const GAP = 3
const RADIUS = 5
/** A block narrower or lower than this can't be made out. */
const LEAST_SIDE = 4
/** No block is drawn smaller than this share of the map, so the smallest can still be seen. */
const LEAST_SHARE = 0.004
/** Room for about six letters and the dots. */
const LEAST_CUT_WIDTH = 56

/** Measured from Hanken Grotesk at 500, a little over, so what fits here fits on screen. */
export function textWidth(text: string): number {
  let ems = 0
  for (const char of text) {
    if (/[ .,:;'!|iIjl]/.test(char)) ems += 0.29
    else if (/[frt()/-]/.test(char)) ems += 0.44
    else if (/[MW]/.test(char)) ems += 0.98
    else if (/[mw@%]/.test(char)) ems += 0.88
    else if (char === 'Q') ems += 0.8
    else if (char === '#') ems += 0.72
    else if (/[A-Z&]/.test(char)) ems += 0.76
    else if (/[\x20-\x7e]/.test(char)) ems += 0.6
    else ems += 1.2
  }
  return ems * LABEL
}

/** Lines the label takes when wrapped at spaces, or null when one word is wider than the space. */
function linesNeeded(label: string, width: number): number | null {
  let lines = 1
  let used = 0
  for (const word of label.trim().split(/\s+/)) {
    const wide = textWidth(word)
    if (wide > width) return null
    const joined = used === 0 ? wide : used + textWidth(' ') + wide
    if (joined > width) lines++
    used = joined > width ? wide : joined
  }
  return lines
}

/** The whole name if there is room, then the name cut on one line, then nothing. An amount is never cut, and neither is "No job yet". */
function wordsFor({ label, amount, kind }: BlockItem, { width, height }: Rect, freeAmount: boolean): Block['said'] {
  const isFree = kind === 'free'
  const hasAmount = !isFree || freeAmount
  for (const cut of isFree ? [false] : [false, true]) {
    for (const padding of PADDINGS) {
      const inner = width - GAP - 2 * padding
      const oneLine = inner >= LEAST_CUT_WIDTH ? 1 : null
      const lines = cut ? oneLine : linesNeeded(label, inner)
      if (lines === null || (hasAmount && textWidth(formatCents(amount)) > inner)) continue
      if ((lines + (hasAmount ? 1 : 0)) * LABEL * LINE + 2 * padding + GAP <= height) return { padding, cut }
    }
  }
  return null
}

/**
 * Largest first, in and out. The smallest are raised until each has its least share of the whole, with what was
 * added counted in. Never so many are raised that they take more than half the map: this matters from 126 amounts.
 */
function weigh(items: BlockItem[]): Weighed[] {
  const least = Math.min(LEAST_SHARE, 0.5 / items.length)
  let own = items.reduce((sum, i) => sum + i.amount, 0)
  let raised = 0
  while (raised < items.length - 1) {
    const { amount } = items[items.length - 1 - raised]!
    if (amount >= (least * own) / (1 - raised * least)) break
    own -= amount
    raised++
  }
  const floor = (least * own) / (1 - raised * least)
  return items.map((item, i) => ({ ...item, weight: i < items.length - raised ? item.amount : floor }))
}

const total = (items: Weighed[]): number => items.reduce((sum, i) => sum + i.weight, 0)

/** How far from square the worst block would be if these filled a strip along the shorter side. */
function worstShape(row: Weighed[], side: number, areaPerCent: number): number {
  const depth = (total(row) * areaPerCent) / side
  return Math.max(...row.map((i) => {
    const length = (i.weight * areaPerCent) / depth
    return Math.max(length / depth, depth / length)
  }))
}

/** Fills the space with one rectangle per item, as near to square as it can. Items come largest first. */
function squarify(items: Weighed[], space: Rect): Rect[] {
  if (items.length === 0) return []
  const { x, y, width, height } = space
  const areaPerCent = (width * height) / total(items)
  const side = Math.min(width, height)
  let count = 1
  while (
    count < items.length &&
    worstShape(items.slice(0, count + 1), side, areaPerCent) <= worstShape(items.slice(0, count), side, areaPerCent)
  ) {
    count++
  }
  const row = items.slice(0, count)
  const isLast = count === items.length
  const tall = width >= height
  const depth = isLast ? (tall ? width : height) : (total(row) * areaPerCent) / side
  let at = 0
  const rects = row.map((i): Rect => {
    const length = (i.weight / total(row)) * side
    const rect = tall
      ? { x, y: y + at, width: depth, height: length }
      : { x: x + at, y, width: length, height: depth }
    at += length
    return rect
  })
  const rest = tall ? { x: x + depth, y, width: width - depth, height } : { x, y: y + depth, width, height: height - depth }
  return [...rects, ...squarify(items.slice(count), rest)]
}

const leastSide = ({ width, height }: Rect): number => Math.min(width, height) - GAP

/**
 * Blocks sized by amount, filling the whole space. Every amount is drawn, unless its block would be too thin to
 * see: then the smallest go first. `unsaid` are the jobs without words, drawn or not, largest first, to be named
 * beside the map. The free money is never among them. `freeAmount` is whether its block shows its amount.
 */
export function layoutBlocks(
  given: BlockItem[],
  size: { width: number; height: number },
  freeAmount = false,
): { blocks: Block[]; unsaid: BlockItem[] } {
  const items = given.toSorted((a, b) => b.amount - a.amount)
  let blocks: Block[] = []
  for (let kept = items.length; kept > 0; kept--) {
    const shown = items.slice(0, kept)
    const rects = squarify(weigh(shown), { x: 0, y: 0, ...size })
    if (rects.some((rect) => leastSide(rect) < LEAST_SIDE)) continue
    blocks = shown.map((item, i) => {
      const rect = rects[i]!
      return { ...item, ...rect, said: wordsFor(item, rect, freeAmount), radius: Math.min(RADIUS, leastSide(rect) / 4) }
    })
    break
  }
  const said = new Set(blocks.filter((b) => b.said).map((b) => b.id))
  return { blocks, unsaid: items.filter((i) => i.kind !== 'free' && !said.has(i.id)) }
}

/** Where a map is: on Home, above the form that gives money jobs, or on the front page. */
export type MapPlace = 'home' | 'give' | 'front'

const MANY = 10

/** In sixteenths of a rem, like the width. `isWide` is the whole screen, and counts only on the front page. */
export function mapHeight(place: MapPlace, width: number, count: number, isWide: boolean): number {
  if (place === 'front' && isWide) return 380
  if (width > 600) return count > MANY ? 264 : 216
  if (place === 'give') return 192
  return count > MANY ? 300 : 230
}

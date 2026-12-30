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

export interface Block extends BlockItem, Rect {
  labelSize: number
  amountSize: number
  padding: number
  /** The label has no room even on several lines, so it is shown on one and cut short with dots. */
  cut: boolean
}

interface TextSize {
  labelSize: number
  amountSize: number
  padding: number
  minWidth: number
}

/** Largest first. A label never goes below 13. */
const SIZES: TextSize[] = [
  { labelSize: 19, amountSize: 36, padding: 12, minWidth: 230 },
  { labelSize: 15, amountSize: 28, padding: 12, minWidth: 0 },
  { labelSize: 15, amountSize: 22, padding: 10, minWidth: 0 },
  { labelSize: 13, amountSize: 17, padding: 9, minWidth: 0 },
  { labelSize: 13, amountSize: 15, padding: 8, minWidth: 0 },
]
export const LABEL_LINE = 1.2
const AMOUNT_LINE = 1.15

/** A little wider than the font really is at its heaviest, so what fits here fits on screen. */
function textWidth(text: string, size: number): number {
  let ems = 0
  for (const char of text) {
    if (/[#Q]/.test(char)) ems += 0.8
    else if (/[ .,:;'!|iIjl]/.test(char)) ems += 0.36
    else if (/[mwMW@%]/.test(char)) ems += 1.02
    else if (/[A-Z&]/.test(char)) ems += 0.78
    else if (/[\x20-\x7e]/.test(char)) ems += 0.66
    else ems += 1.2
  }
  return ems * size
}

/** Lines the label takes when wrapped at spaces, or null when one word is wider than the space. */
function linesNeeded(label: string, size: number, width: number): number | null {
  let lines = 1
  let used = 0
  for (const word of label.trim().split(/\s+/)) {
    const wide = textWidth(word, size)
    if (wide > width) return null
    const joined = used === 0 ? wide : used + textWidth(' ', size) + wide
    if (joined > width) lines++
    used = joined > width ? wide : joined
  }
  return lines
}

/** Room for a few letters and the dots. */
const LEAST_CUT_WIDTH = 44

function sizeFor({ label, amount }: BlockItem, { width, height }: Rect, mayCut: boolean): (TextSize & { cut: boolean }) | null {
  for (const size of SIZES) {
    const { labelSize, amountSize, padding, minWidth } = size
    const inner = width - GAP - 2 * padding
    const wrapped = linesNeeded(label, labelSize, inner)
    const lines = wrapped ?? (mayCut && inner >= LEAST_CUT_WIDTH ? 1 : null)
    const fits =
      width >= minWidth &&
      lines !== null &&
      textWidth(formatCents(amount), amountSize) <= inner &&
      lines * labelSize * LABEL_LINE + amountSize * AMOUNT_LINE + 2 * padding + GAP <= height
    if (fits) return { ...size, cut: wrapped === null }
  }
  return null
}

/** Space between blocks. Each block gives up half of it on every side. */
export const GAP = 6

const total = (items: BlockItem[]): Cents => items.reduce((sum, i) => sum + i.amount, 0)

/** How far from square the worst block would be if these filled a strip along the shorter side. */
function worstShape(row: BlockItem[], side: number, areaPerCent: number): number {
  const depth = (total(row) * areaPerCent) / side
  return Math.max(...row.map((i) => {
    const length = (i.amount * areaPerCent) / depth
    return Math.max(length / depth, depth / length)
  }))
}

/** Fills the space with one rectangle per item, as near to square as it can. Items come largest first. */
function squarify(items: BlockItem[], space: Rect): Rect[] {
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
    const length = (i.amount / total(row)) * side
    const rect = tall
      ? { x, y: y + at, width: depth, height: length }
      : { x: x + at, y, width: length, height: depth }
    at += length
    return rect
  })
  const rest = tall ? { x: x + depth, y, width: width - depth, height } : { x, y: y + depth, width, height: height - depth }
  return [...rects, ...squarify(items.slice(count), rest)]
}

function draw(items: BlockItem[], space: Rect, mayCut: boolean): Block[] | null {
  const rects = squarify(items, space)
  const blocks: Block[] = []
  for (const [i, item] of items.entries()) {
    const size = sizeFor(item, rects[i]!, mayCut)
    if (!size) return null
    const { labelSize, amountSize, padding, cut } = size
    blocks.push({ ...item, ...rects[i]!, labelSize, amountSize, padding, cut })
  }
  return blocks
}

/** Every item, folding as few of the smallest jobs together as will make all the labels fit. */
function drawAll(items: BlockItem[], space: Rect, mayCut: boolean): Block[] | null {
  const jobs = items.filter((i) => i.kind !== 'free')
  const whole = draw(items, space, mayCut)
  if (whole) return whole
  // At least two are folded together, and the largest job always stands on its own.
  for (let folded = 2; folded < jobs.length; folded++) {
    const small = jobs.slice(-folded)
    const others: BlockItem = { id: 'others', label: `${folded} others`, amount: total(small), kind: small[0]!.kind }
    const blocks = draw([...items.filter((i) => !small.includes(i)), others], space, mayCut)
    if (blocks) return blocks
  }
  return null
}

/**
 * Blocks sized by amount. A job too small for its label joins "N others", and if that isn't enough long
 * names are cut short. When even the others are too small, the smallest amounts are left out and returned
 * as `undrawn`, to be listed in words. The free money is never folded into the others.
 */
export function layoutBlocks(given: BlockItem[], size: { width: number; height: number }): { blocks: Block[]; undrawn: BlockItem[] } {
  const items = given.toSorted((a, b) => b.amount - a.amount)
  const space = { x: 0, y: 0, ...size }
  for (let kept = items.length; kept > 0; kept--) {
    const shown = items.slice(0, kept)
    const blocks = drawAll(shown, space, false) ?? drawAll(shown, space, true)
    if (blocks) return { blocks, undrawn: items.slice(kept) }
  }
  return { blocks: [], undrawn: items }
}

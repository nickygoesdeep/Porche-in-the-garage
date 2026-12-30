import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { formatCents } from '../../core/src/money.js'
import { GAP, layoutBlocks, mapHeight, textWidth, type Block, type BlockItem } from '../../web/src/lib/blockLayout.js'

const item = (label: string, amount: number, kind: BlockItem['kind'] = 'spending'): BlockItem => ({ id: label, label, amount, kind })
/** 322 by 230, with the gap that hangs over the edge. */
const PHONE = { width: 325, height: 233 }
const labels = (items: BlockItem[]) => items.map((i) => i.label)
const share = (b: Block, { width, height }: { width: number; height: number }) => (b.width * b.height) / (width * height)

describe('layoutBlocks', () => {
  it('draws every job, and lists the ones without words, largest first', () => {
    const { blocks, unsaid } = layoutBlocks(
      [
        item('Electric', 6_000, 'bill'), item('Emergency fund', 620_000, 'goal'), item('Rent', 165_000, 'bill'), item('Trip to Lisbon', 140_000, 'goal'),
        item('Groceries', 26_305), item('Gas', 10_770), item('No job yet', 382_188, 'free'),
      ],
      PHONE,
    )
    expect(labels(blocks)).toEqual(['Emergency fund', 'No job yet', 'Rent', 'Trip to Lisbon', 'Groceries', 'Gas', 'Electric'])
    expect(labels(blocks.filter((b) => b.said))).toEqual(['Emergency fund', 'No job yet', 'Rent', 'Trip to Lisbon'])
    expect(labels(unsaid)).toEqual(['Groceries', 'Gas', 'Electric'])
  })

  it('cuts a long name rather than leave out words that have room for the amount', () => {
    const { blocks, unsaid } = layoutBlocks([item('Rent or mortgage', 140_000, 'bill'), item('No job yet', 494_300, 'free')], { width: 364, height: 220 })
    expect(blocks.map((b) => [b.label, b.said?.cut])).toEqual([['No job yet', false], ['Rent or mortgage', true]])
    expect(unsaid).toEqual([])
  })

  it('leaves out what would be under 4 wide, and still names it', () => {
    const { blocks, unsaid } = layoutBlocks([item('Fund', 1_000_000), item('Gas', 10), item('Fun', 5)], PHONE)
    expect(labels(blocks)).toEqual(['Fund'])
    expect(labels(unsaid)).toEqual(['Gas', 'Fun'])
  })

  it('draws tiny jobs once enough of them stand side by side', () => {
    const tiny = [70, 60, 50, 40, 30, 20, 10].map((amount) => item(`Job ${amount}`, amount))
    const { blocks, unsaid } = layoutBlocks([item('Fund', 1_000_000), ...tiny], PHONE)
    expect(blocks).toHaveLength(8)
    expect(labels(unsaid)).toEqual(labels(tiny))
    for (const b of blocks.slice(1)) expect(share(b, PHONE)).toBeCloseTo(0.004, 6)
  })

  it('never puts the free money among the ones without words', () => {
    const { blocks, unsaid } = layoutBlocks([item('Fund', 1_000_000), item('Gas', 9_000), item('No job yet', 10, 'free')], PHONE)
    expect(labels(blocks)).toEqual(['Fund'])
    expect(labels(unsaid)).toEqual(['Gas'])
  })

  it('needs room for the free amount only where it is shown', () => {
    // A fifth of the map: 62 wide, where the name fits on three lines and $100,000.25 on none.
    const given = [item('Fund', 40_000_100, 'goal'), item('No job yet', 10_000_025, 'free')]
    const free = (shown: boolean) => layoutBlocks(given, PHONE, shown).blocks.find((b) => b.kind === 'free')!
    expect(free(false).said).toEqual({ padding: 10, cut: false })
    expect(free(true).said).toBeNull()
  })

  it('keeps at least half the map for true shares however many jobs there are', () => {
    const many = Array.from({ length: 299 }, (_, i) => item(`Job ${i}`, 1))
    const { blocks } = layoutBlocks([item('Fund', 100_000_000), ...many], PHONE)
    expect(share(blocks[0]!, PHONE)).toBeGreaterThan(0.5)
  })

  it('has nothing to draw without money', () => {
    expect(layoutBlocks([], PHONE)).toEqual({ blocks: [], unsaid: [] })
  })

  it('fills the map, in proportion above the smallest size, with every block wide enough to see', () => {
    const rows = fc.array(fc.tuple(fc.string({ minLength: 1, maxLength: 40 }), fc.integer({ min: 1, max: 1e8 })), { minLength: 1, maxLength: 40 })
    const heights = fc.constantFrom(192, 216, 230, 264, 300, 380)
    fc.assert(
      fc.property(rows, fc.integer({ min: 120, max: 1200 }), heights, fc.boolean(), (rows, width, height, freeAmount) => {
        const given = rows.map(([label, amount], i) => ({ ...item(label, amount), id: String(i), kind: i === 0 ? ('free' as const) : ('bill' as const) }))
        const { blocks, unsaid } = layoutBlocks(given, { width, height }, freeAmount)
        const left = given.filter((i) => !blocks.some((b) => b.id === i.id))
        const said = new Set(blocks.filter((b) => b.said).map((b) => b.id))

        // Every amount is a block with words, or is named under the map. Only the free money can be neither.
        expect(blocks.length + left.length).toBe(given.length)
        expect(unsaid.map((i) => i.id).toSorted()).toEqual(given.filter((i) => i.kind !== 'free' && !said.has(i.id)).map((i) => i.id).toSorted())
        expect(unsaid.map((i) => i.amount)).toEqual(unsaid.map((i) => i.amount).toSorted((a, b) => b - a))
        // What is left out is never larger than something drawn.
        expect(Math.max(0, ...left.map((i) => i.amount))).toBeLessThanOrEqual(Math.min(...blocks.map((b) => b.amount)))

        // The largest is never raised, so it gives the scale. The others are at that scale, or at exactly 0.4%.
        const perCent = share(blocks[0]!, { width, height }) / blocks[0]!.amount
        expect(blocks.reduce((sum, b) => sum + share(b, { width, height }), 0)).toBeCloseTo(1, 6)
        for (const b of blocks) {
          expect(share(b, { width, height })).toBeCloseTo(Math.max(0.004, b.amount * perCent), 6)
          expect(Math.min(b.width, b.height) - GAP).toBeGreaterThanOrEqual(4)
          expect(b.x).toBeGreaterThanOrEqual(-0.01)
          expect(b.y).toBeGreaterThanOrEqual(-0.01)
          expect(b.x + b.width).toBeLessThanOrEqual(width + 0.01)
          expect(b.y + b.height).toBeLessThanOrEqual(height + 0.01)
          if (!b.said) continue
          const room = b.width - GAP - 2 * b.said.padding
          if (b.kind !== 'free' || freeAmount) expect(textWidth(formatCents(b.amount))).toBeLessThanOrEqual(room)
          if (b.said.cut) {
            expect(b.kind).not.toBe('free')
            expect(room).toBeGreaterThanOrEqual(56)
          }
        }
      }),
    )
  })
})

it('allows for the two widest letters that are easy to miss', () => {
  expect(textWidth('#')).toBeCloseTo(0.72 * 14)
  expect(textWidth('Q')).toBeCloseTo(0.8 * 14)
})

it.each([
  ['home', 362, 10, false, 230], ['home', 362, 11, false, 300],
  ['home', 600, 10, false, 230], ['home', 601, 10, true, 216], ['home', 824, 11, true, 264],
  ['give', 362, 7, false, 192], ['give', 362, 11, false, 192], ['give', 680, 7, true, 216], ['give', 680, 11, true, 264],
  ['front', 362, 4, false, 230], ['front', 800, 4, false, 216], ['front', 560, 4, true, 380],
] as const)('on %s, %i wide with %i amounts, the map has the height the design gives it', (place, width, count, isWide, height) => {
  expect(mapHeight(place, width, count, isWide)).toBe(height)
})

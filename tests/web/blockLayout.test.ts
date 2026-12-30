import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { layoutBlocks, type Block, type BlockItem } from '../../web/src/lib/blockLayout.js'

const item = (label: string, amount: number, kind: BlockItem['kind'] = 'spending'): BlockItem => ({ id: label, label, amount, kind })
const PHONE = { width: 358, height: 296 }
const labels = (blocks: Block[]) => blocks.map((b) => b.label)

describe('layoutBlocks', () => {
  it('draws the chosen look: big jobs, the free money, and the small ones together', () => {
    const { blocks, undrawn } = layoutBlocks(
      [
        item('Emergency fund', 215_000, 'goal'), item('Rent', 140_000, 'bill'), item('Groceries', 21_200),
        item('Gas', 6_400), item('Visa debt', 6_000, 'debt'), item('Phone', 4_500, 'bill'), item('No job yet', 41_200, 'free'),
      ],
      PHONE,
    )
    expect(labels(blocks)).toEqual(['Emergency fund', 'Rent', 'No job yet', '4 others'])
    expect(blocks[3]).toMatchObject({ amount: 38_100, kind: 'spending' })
    expect(undrawn).toEqual([])
  })

  it('shortens a long name rather than leave out a job that has room for its amount', () => {
    const { blocks, undrawn } = layoutBlocks([item('Rent or mortgage', 140_000, 'bill'), item('No job yet', 494_300, 'free')], { width: 364, height: 220 })
    expect(blocks.map((b) => [b.label, b.cut])).toEqual([['No job yet', false], ['Rent or mortgage', true]])
    expect(undrawn).toEqual([])
  })

  // Each width is one where the words would seem to fit if the sign were counted like others of its sort.
  it.each([['#', 206], ['Q', 228]])('leaves enough room for %s, a wide sign of the font', (sign, width) => {
    const [block] = layoutBlocks([item(sign.repeat(20), 100_000)], { width, height: 200 }).blocks
    expect(block!.cut).toBe(true)
  })

  it('lists what is too small even together, never hiding it', () => {
    const { blocks, undrawn } = layoutBlocks([item('Fund', 1_000_000), item('Gas', 10), item('Fun', 5)], PHONE)
    expect(labels(blocks)).toEqual(['Fund'])
    expect(undrawn.map((i) => i.label)).toEqual(['Gas', 'Fun'])
  })

  it('never folds the free money into the others', () => {
    const { blocks, undrawn } = layoutBlocks([item('Fund', 1_000_000), item('Gas', 9_000), item('No job yet', 10, 'free')], PHONE)
    expect(labels(blocks).join()).not.toContain('others')
    expect(undrawn.map((i) => i.label)).toContain('No job yet')
  })

  it('has nothing to draw without money', () => {
    expect(layoutBlocks([], PHONE)).toEqual({ blocks: [], undrawn: [] })
  })

  it('fits every block, in proportion, and accounts for every cent', () => {
    const items = fc.array(fc.tuple(fc.string({ minLength: 1, maxLength: 40 }), fc.integer({ min: 1, max: 1e8 })), { minLength: 1, maxLength: 12 })
    fc.assert(
      fc.property(items, fc.integer({ min: 280, max: 1100 }), (rows, width) => {
        const given = rows.map(([label, amount], i) => ({ ...item(label, amount), id: String(i), kind: i === 0 ? ('free' as const) : ('bill' as const) }))
        const { blocks, undrawn } = layoutBlocks(given, { width, height: 300 })
        const total = (list: { amount: number }[]) => list.reduce((sum, i) => sum + i.amount, 0)
        expect(total(blocks) + total(undrawn)).toBe(total(given))
        for (const b of blocks) {
          expect(b.x).toBeGreaterThanOrEqual(-0.01)
          expect(b.y).toBeGreaterThanOrEqual(-0.01)
          expect(b.x + b.width).toBeLessThanOrEqual(width + 0.01)
          expect(b.y + b.height).toBeLessThanOrEqual(300.01)
          expect((b.width * b.height) / (width * 300)).toBeCloseTo(b.amount / total(blocks), 5)
          expect(b.labelSize).toBeGreaterThanOrEqual(13)
        }
      }),
    )
  })
})

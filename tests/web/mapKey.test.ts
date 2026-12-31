import { expect, it } from 'vitest'
import { layoutBlocks, type BlockItem } from '../../web/src/lib/blockLayout.js'
import { mapKey } from '../../web/src/lib/mapKey.js'

const item = (label: string, amount: number, kind: BlockItem['kind']): BlockItem => ({ id: label, label, amount, kind })
const names = (items: BlockItem[]) => mapKey(items, layoutBlocks(items, { width: 325, height: 233 }).blocks).map((k) => k.name)
const FUND = item('House deposit', 8_640_000, 'goal')

it('names only the kinds on the map, in one order', () => {
  expect(names([item('Trip', 900, 'goal'), item('Gas', 800, 'spending'), item('Rent', 700, 'bill')])).toEqual(['Bills', 'Spending', 'Goals'])
  expect(names([item('Rent', 700, 'bill')])).toEqual(['Bills'])
  expect(names([item('Trip', 900, 'goal'), item('Visa debt', 800, 'debt')])).toEqual(['Goals and debt'])
})

it('names the free money only when its block has no room for words, or is not drawn', () => {
  expect(names([item('Rent', 700, 'bill'), item('No job yet', 700, 'free')])).toEqual(['Bills'])
  const small = [item('Rent', 165_000, 'bill'), item('Trip', 140_000, 'goal'), item('No job yet', 41_206, 'free'), item('Gas', 10_770, 'spending')]
  expect(names([FUND, ...small])).toEqual(['Bills', 'Spending', 'Goals', 'No job yet'])
  expect(names([FUND, item('No job yet', 5, 'free')])).toEqual(['Goals', 'No job yet'])
})

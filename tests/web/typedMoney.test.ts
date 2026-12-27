import { describe, expect, it } from 'vitest'
import { moneyText, readMoney } from '../../web/src/lib/typedMoney.js'

describe('readMoney', () => {
  it.each([
    ['3000', 300_000],
    ['$1,204.50', 120_450],
    [' 12.5 ', 1_250],
    ['.99', 99],
    ['0', 0],
    ['1000000000', 100_000_000_000],
  ])('reads %j', (typed, cents) => expect(readMoney(typed)).toEqual({ cents }))

  it.each(['', '  ', '12,34', '1.005', 'about 50', '1 000', '(20)', '20 CR', '20-', '-20', '\u221220', '1000000000.01', '1e3', '$'])(
    'refuses %j with a reason',
    (typed) => expect(readMoney(typed)).toEqual({ problem: expect.any(String) }),
  )

  it('writes an amount the way it can be typed back', () => {
    expect([300_000, 120_450, 0].map(moneyText)).toEqual(['3,000', '1,204.50', '0'])
    expect(readMoney(moneyText(120_450))).toEqual({ cents: 120_450 })
  })
})

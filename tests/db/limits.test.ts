import type { SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { parseCsv, type CsvMap, type DraftTxn } from '../../core/src/csv.js'
import { formatCents } from '../../core/src/money.js'
import { FIRST_DATE, LAST_DATE, MOST_CENTS, MOST_MAP, MOST_NAME, MOST_TEXT } from '../../core/src/limits.js'
import { addJob } from '../../data/jobs.js'
import { importTxns } from '../../data/writes.js'
import { seed, type World } from './fixtures.js'
import { createDb } from './harness.js'

// One row the database can't hold makes it refuse a whole file, so a file is read by the same limits.

let w: World
let me: SupabaseClient
beforeAll(async () => {
  const db = await createDb()
  w = await seed(db)
  me = db.client(w.me)
}, 60_000)

const MAP: CsvMap = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'YMD', flipSign: false }
const read = (date: string, amount: string, description: string, map = MAP) =>
  parseCsv(`${map.date},Description,Amount\n${date},"${description}","${amount}"\n`, map, w.checking)
const save = (row: DraftTxn, map = MAP) => importTxns(me, w.checking, [row], map, randomUUID())
const cents = (amount: number) => formatCents(amount)

describe('reading a file and saving it agree', () => {
  it('on what is just small enough', async () => {
    const rows = [
      read(FIRST_DATE, '-1.00', 'Shop'), read(LAST_DATE, '-1.00', 'Shop'),
      read('2026-01-05', cents(MOST_CENTS), 'Shop'), read('2026-01-05', cents(-MOST_CENTS), 'Shop'),
      read('2026-01-05', '-1.00', 'x'.repeat(MOST_TEXT)),
      // No letters, so the whole of it is the name too.
      read('2026-01-05', '-1.00', '7'.repeat(MOST_TEXT)),
      // Two units each to the browser, one character to the database.
      read('2026-01-05', '-1.00', '\u{1F600}'.repeat(MOST_TEXT)),
      // Six characters each in the row's own name for itself.
      read('2026-01-05', '-1.00', '\u0001'.repeat(MOST_TEXT)),
    ]
    for (const { rows: [row], errors } of rows) {
      expect(errors).toEqual([])
      expect((await save(row!)).added).toBe(1)
    }
  })

  it('on what is just too much, which is refused with a reason', async () => {
    const good = read('2026-01-05', '-1.00', 'Shop').rows[0]!
    const cases: [ReturnType<typeof read>, string, Partial<DraftTxn>][] = [
      [read('1899-12-31', '-1.00', 'Shop'), 'date is too long ago', { date: '1899-12-31' }],
      [read('2200-01-02', '-1.00', 'Shop'), 'date is too far away', { date: '2200-01-02' }],
      [read('2026-01-05', cents(MOST_CENTS + 1), 'Shop'), 'amount is over a billion dollars', { amount: MOST_CENTS + 1 }],
      [read('2026-01-05', cents(-MOST_CENTS - 1), 'Shop'), 'amount is over a billion dollars', { amount: -MOST_CENTS - 1 }],
      [read('2026-01-05', '-1.00', 'x'.repeat(MOST_TEXT + 1)), 'description is over 1,000 characters', { description: 'x'.repeat(MOST_TEXT + 1) }],
      [read('2026-01-05', '-1.00', '7'.repeat(MOST_TEXT + 1)), 'description is over 1,000 characters', { merchant: '7'.repeat(MOST_TEXT + 1) }],
    ]
    for (const [{ rows, errors }, reason, over] of cases) {
      expect(rows).toEqual([])
      expect(errors).toEqual([{ line: 2, reason }])
      await expect(save({ ...good, ...over, fingerprint: randomUUID() })).rejects.toMatchObject({ code: 'invalid' })
    }
  })

  it('on column names too long to remember', async () => {
    const named = (length: number) => ({ ...MAP, date: 'D'.repeat(length) })
    const shortest = JSON.stringify(named(0)).length
    // The database puts a space after each colon and comma.
    const spaces = Object.keys(MAP).length * 2 - 1
    const most = named(MOST_MAP - shortest - spaces)
    const fits = read('2026-01-06', '-1.00', 'Shop', most)
    expect(fits.errors).toEqual([])
    expect((await save(fits.rows[0]!, most)).added).toBe(1)
    const over = named(most.date.length + 1)
    expect(read('2026-01-06', '-1.00', 'Shop', over)).toEqual({ rows: [], errors: [{ line: 1, reason: 'the column names are too long' }] })
    await expect(save({ ...fits.rows[0]!, fingerprint: 'other' }, over)).rejects.toMatchObject({ code: 'invalid' })
  })
})

it('a job name holds as many characters as the app cuts one to', async () => {
  const add = (length: number) => addJob(me, { name: '\u{1F600}'.repeat(length), kind: 'goal', target: null, dueDate: null, repeat: null, accountId: null }, randomUUID())
  await add(MOST_NAME)
  await expect(add(MOST_NAME + 1)).rejects.toMatchObject({ code: 'invalid' })
})

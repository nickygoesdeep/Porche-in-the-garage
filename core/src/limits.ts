import type { Cents } from './types.js'

/**
 * The most the database holds, as its own checks have it. Whatever is over one is refused where it is typed or
 * read, because one row the database can't hold would make it refuse everything saved with it.
 * `tests/db/limits.test.ts` checks that the two agree.
 */

/** A billion dollars, either way. */
export const MOST_CENTS: Cents = 100_000_000_000
export const FIRST_DATE = '1900-01-01'
export const LAST_DATE = '2200-01-01'
/** Characters in a description or a merchant. */
export const MOST_TEXT = 1_000
/** Characters in the name of a job or an account. */
export const MOST_NAME = 100
/** Characters in the columns remembered for an account, as the database writes them. */
export const MOST_MAP = 4_000

/** How long a text is to the database, which counts whole characters: an emoji is one, not two. */
export const lengthOf = (text: string): number => [...text].length

/** The start of a text, at most this long to the database. What reads as one character, such as a joined emoji, is never split. */
export function cutTo(text: string, most: number): string {
  let [kept, room] = ['', most]
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)) {
    room -= lengthOf(segment)
    if (room < 0) break
    kept += segment
  }
  return kept.trim()
}

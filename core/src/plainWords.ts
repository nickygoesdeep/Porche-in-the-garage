const fewAccents = (text: string): string => text.replace(/(\p{M}{2})\p{M}+/gu, '$1')

/**
 * Text that someone else chose, without what can disguise it: hidden characters, which can turn it back to front or make
 * it look like something else, line breaks, and towers of accents. What is shown and what is saved both go through here,
 * so they are the same. Gaps stay as wide as they were, because a shop's name is told from its city by one.
 */
export const plainWords = (text: string): string =>
  fewAccents(
    fewAccents(text.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]/gu, ' '))
      // This can take one letter apart into a letter and an accent, so they are counted again after it.
      .normalize('NFC'),
  ).trim()

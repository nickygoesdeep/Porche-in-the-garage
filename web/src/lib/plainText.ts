/**
 * Text that someone else chose, made safe to read: no hidden characters, which can turn it back to front or make it look
 * like something else, no line breaks, no towers of accents, and no more than `most` characters. React shows it as text.
 */
export function plainText(text: unknown, most: number): string {
  const tidy = String(text ?? '')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .trim()
    .normalize('NFC')
  const characters = [...tidy]
  return characters.length > most ? `${characters.slice(0, most - 1).join('').trimEnd()}…` : tidy
}

/** What an AI's app calls itself. Nothing checks that it is true. */
export const agentName = (name: unknown): string => plainText(name, 60) || 'An app with no name'

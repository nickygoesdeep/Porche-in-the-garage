import { tidyText } from '../../../core/src/dedupe.js'
import { plainWords } from '../../../core/src/plainWords.js'

/** Text that someone else chose, made safe to read, on one line and of no more than `most` characters. React shows it as text. */
export function plainText(text: unknown, most: number): string {
  const tidy = tidyText(plainWords(String(text ?? '')))
  const characters = [...tidy]
  return characters.length > most ? `${characters.slice(0, most - 1).join('').trimEnd()}…` : tidy
}

/** What an AI's app calls itself. Nothing checks that it is true. */
export const agentName = (name: unknown): string => plainText(name, 60) || 'An app with no name'

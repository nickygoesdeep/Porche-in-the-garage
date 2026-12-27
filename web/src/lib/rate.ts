/** A yearly interest rate someone typed, in percent. Blank means they don't know it. */
export function readRate(typed: string): { apr: number | null } | { problem: string } {
  const text = typed.trim().replace(/\s*%$/, '')
  if (text === '') return { apr: null }
  // The most the database keeps is 999, with three decimals.
  if (!/^\d{1,3}(\.\d{1,3})?$/.test(text)) return { problem: "That can't be read as a rate. Type it like 22.99." }
  return { apr: Number(text) }
}

export const rateText = (apr: number | null): string => (apr === null ? '' : String(apr))

import { formatCents } from '../../../core/src/money.js'
import type { promiseProgress, Promise_ } from '../../../core/src/promises.js'
import type { Ledger } from '../../../core/src/types.js'
import type { Words } from './jobWords.js'

/** "$150 to the Visa": what was promised, in a few words. */
export function promiseTitle({ kind, targetId, amount, text }: Promise_, l: Ledger): string {
  if (kind === 'own_words' || amount === null) return text
  const rows = kind === 'pay_debt' ? l.accounts : l.jobs
  const name = rows.find((r) => r.id === targetId)?.name ?? 'something since removed'
  return kind === 'limit' ? `${name} under ${formatCents(amount)}` : `${formatCents(amount)} to ${name}`
}

/** How it is going so far. A miss is only ever said as the number. */
export function promiseWords({ kind }: Promise_, { actual, result }: ReturnType<typeof promiseProgress>): Words {
  if (kind === 'own_words') return { text: "You'll say how it went", tone: 'plain' }
  const verb = kind === 'pay_debt' ? 'paid' : kind === 'save' ? 'saved' : 'spent'
  return { text: `${formatCents(actual)} ${verb}`, tone: result === 'kept' ? 'good' : result === 'missed' ? 'warning' : 'plain' }
}

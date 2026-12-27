import { formatCents } from '../../../core/src/money.js'
import { gapOf, howItWent, newChargesOn, payNeeded, type promiseProgress, type Promise_, type Settlement } from '../../../core/src/promises.js'
import type { Ledger } from '../../../core/src/types.js'
import type { Words } from './jobWords.js'

/** "$150 to the Visa": what was promised, in a few words. */
export function promiseTitle({ kind, targetId, amount, text }: Pick<Promise_, 'kind' | 'targetId' | 'amount' | 'text'>, l: Ledger): string {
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

/** How a promise ended: one line, and a second when that needs explaining. A miss is only ever the numbers. */
export function endWords(p: Promise_, went: ReturnType<typeof howItWent>, said: Pick<Settlement, 'result' | 'decidedBy'>): { line: Words; more?: string } {
  if (went === null || p.amount === null) return { line: said.result === 'kept' ? { text: 'Kept', tone: 'good' } : { text: 'Not this time', tone: 'plain' } }
  const { actual, because } = went
  const counted = `${formatCents(actual)} of ${formatCents(p.amount)}`
  if (said.decidedBy === 'user') return { line: { text: 'Kept, as you said', tone: 'good' }, more: `The app counted ${counted}.` }
  if (because === 'cleared') return { line: { text: "Kept: it's all paid off", tone: 'good' }, more: `${formatCents(actual)} came off the old balance.` }
  if (because === 'paid_as_told') {
    const paid = `You paid the ${formatCents(p.payTold!)} you planned`
    if (actual === 0) return { line: { text: 'Kept', tone: 'good' }, more: `${paid}; new purchases used it up.` }
    return { line: { text: 'Kept', tone: 'good' }, more: `${paid}. ${formatCents(actual)} of it came off the old balance. New purchases used the rest.` }
  }
  if (because !== null) return { line: { text: `Kept: ${counted}`, tone: 'good' } }
  if (actual < 0) return { line: { text: `${formatCents(-actual)} more was taken out than put in`, tone: 'plain' } }
  return { line: { text: `${counted}, ${formatCents(gapOf(p, actual))} ${p.kind === 'limit' ? 'over' : 'short'}`, tone: 'plain' } }
}

/** What has to be paid for this much to come off a debt, and why. */
export function payWords(p: Pick<Promise_, 'kind' | 'targetId' | 'amount'>, l: Ledger): string {
  const name = l.accounts.find((a) => a.id === p.targetId)?.name ?? ''
  const pay = formatCents(payNeeded(p, l))
  const charges = newChargesOn(l, p.targetId)
  if (charges === 0) return `That means paying ${pay} to ${name}.`
  return `${formatCents(p.amount ?? 0)} off the old balance means paying ${pay} to ${name}, because ${formatCents(charges)} is new purchases.`
}

/**
 * The same for one already settled: the number is the one recorded then, whatever has been entered since. Why it was
 * kept isn't recorded, so when the figures no longer show it, only the result is said. `next` is the promise after it.
 */
export function settledWords(p: Promise_, l: Ledger, reviewDate: string, next: Promise_ | null): ReturnType<typeof endWords> {
  const said = { result: p.result === 'kept' ? 'kept' : 'missed', decidedBy: p.decidedBy ?? 'app' } as const
  if (p.actual === null) return endWords(p, null, said)
  const isShort = gapOf(p, p.actual) > 0
  const now = howItWent(p, l, reviewDate, next)
  const because = said.result === 'missed' ? null : !isShort ? 'amount' : now?.actual === p.actual ? now.because : null
  if (said.result === 'kept' && said.decidedBy === 'app' && because === null) return endWords(p, null, said)
  return endWords(p, { actual: p.actual, result: said.result, because }, said)
}

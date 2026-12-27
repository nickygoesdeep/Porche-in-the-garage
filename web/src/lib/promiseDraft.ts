import { payNeeded, type Promise_ } from '../../../core/src/promises.js'
import { formatCents } from '../../../core/src/money.js'
import { outstanding } from '../../../core/src/shortfall.js'
import { promiseTargets, type PromiseIdea } from '../../../core/src/suggestPromise.js'
import type { Ledger } from '../../../core/src/types.js'
import type { FinishCheckin } from '../../../data/writes.js'
import { promiseTitle } from './promiseWords.js'
import { moneyText, readMoney } from './typedMoney.js'

/** The promise being chosen, as typed. `choice` is an idea's key, their own, none this week, or nothing yet. */
export interface PromiseDraft {
  choice: string | null
  kind: Promise_['kind']
  targetId: string
  amount: string
  text: string
}
export type PromiseErrors = Partial<Record<'choice' | 'target' | 'amount' | 'text', string>>

export const OWN = 'own'
export const NONE = 'none'
export const noDraft: PromiseDraft = { choice: null, kind: 'limit', targetId: '', amount: '', text: '' }

export const ideaKey = ({ kind, targetId }: Pick<PromiseIdea, 'kind' | 'targetId'>): string => `${kind} ${targetId}`

export const draftFrom = (idea: PromiseIdea): PromiseDraft => ({
  choice: ideaKey(idea), kind: idea.kind, targetId: idea.targetId, amount: moneyText(idea.amount), text: '',
})

/** What finishing the check-in would save, or what needs correcting. No promise is `next: null`. */
export function readPromise(d: PromiseDraft, l: Ledger): { next: FinishCheckin['next'] } | { errors: PromiseErrors } {
  if (d.choice === null) return { errors: { choice: 'Pick a promise, or no promise this week.' } }
  if (d.choice === NONE) return { next: null }
  if (d.kind === 'own_words') {
    const text = d.text.trim()
    return text === '' ? { errors: { text: 'Type what you will do.' } } : { next: { kind: d.kind, targetId: null, amount: null, text, payTold: null } }
  }
  const errors: PromiseErrors = {}
  if (!promiseTargets(l, d.kind).some((t) => t.id === d.targetId)) errors.target = 'Choose what it is about.'
  const read = readMoney(d.amount)
  if ('problem' in read) return { errors: { ...errors, amount: read.problem } }
  if (read.cents === 0) errors.amount = 'Type an amount above $0.'
  const owed = d.kind === 'pay_debt' && !errors.target ? outstanding({ accountId: d.targetId }, l) : null
  if (owed !== null && read.cents > owed) errors.amount = `There is ${formatCents(owed)} to pay off.`
  if (Object.keys(errors).length > 0) return { errors }
  const promise = { kind: d.kind, targetId: d.targetId, amount: read.cents, text: '' }
  return { next: { ...promise, text: promiseTitle(promise, l), payTold: d.kind === 'pay_debt' ? payNeeded(promise, l) : null } }
}

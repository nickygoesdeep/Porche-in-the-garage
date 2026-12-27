import { formatCents } from '../../../core/src/money.js'
import type { Account, AccountKind, Cents } from '../../../core/src/types.js'
import type { NewAccount } from '../../../data/accounts.js'
import { moneyText, readMoney } from './typedMoney.js'

/** What the account form holds. The amount is typed without a sign. */
export interface AccountFields {
  kind: AccountKind
  name: string
  amount: string
  /** The balance runs the unusual way for this kind: an overdrawn account, or a card in credit. */
  reversed: boolean
  paying: 'now' | 'over_time' | 'some' | null
  payingNow: string
}

export const KIND_NAMES: Record<AccountKind, string> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  card: 'Credit card',
  loan: 'Loan',
  investment: 'Investment',
  property: 'Property',
  other: 'Something else',
}

export const isOwed = (kind: AccountKind): boolean => kind === 'card' || kind === 'loan'

/** The question for a balance that runs the unusual way. Kinds without one never do. */
export const REVERSED_LABELS: Partial<Record<AccountKind, string>> = {
  checking: 'This account is overdrawn',
  savings: 'This account is overdrawn',
  card: 'The card is in credit: it owes me',
  other: 'I owe this',
}

export type FieldErrors = Partial<Record<'name' | 'amount' | 'paying' | 'payingNow', string>>

/** The signed balance for an amount typed without one. */
export function signedBalance({ kind, reversed }: Pick<AccountFields, 'kind' | 'reversed'>, cents: Cents): Cents {
  const flipped = reversed && REVERSED_LABELS[kind] !== undefined
  return isOwed(kind) !== flipped && cents !== 0 ? -cents : cents
}

/** Whether a signed balance runs the unusual way for its kind. */
export const runsReversed = (kind: AccountKind, balance: Cents): boolean => balance !== 0 && balance < 0 !== isOwed(kind)

/** Whether the form must ask how a card's balance is being paid off. */
export function asksHowPaid(f: AccountFields): boolean {
  const amount = readMoney(f.amount)
  return f.kind === 'card' && !f.reversed && 'cents' in amount && amount.cents > 0
}

/** A balance in words, so that a minus sign never has to say that money is owed. */
export function balanceWords(kind: AccountKind, balance: Cents): string {
  if (balance < 0) return `You owe ${formatCents(-balance)}`
  return isOwed(kind) && balance > 0 ? `${formatCents(balance)} in credit` : formatCents(balance)
}

/** What to say once a balance is entered. */
export const savedBalance = ({ name, kind }: Pick<Account, 'name' | 'kind'>, balance: Cents): string =>
  balance < 0 ? `You owe ${formatCents(-balance)} on ${name} now.` : `${name} is now ${balanceWords(kind, balance)}.`

export function readAccountFields(f: AccountFields): { value: Omit<NewAccount, 'startDate'> } | { errors: FieldErrors } {
  const errors: FieldErrors = {}
  const name = f.name.trim()
  if (name === '') errors.name = 'Give the account a name.'
  const amount = readMoney(f.amount)
  if ('problem' in amount) errors.amount = amount.problem

  const startBalance = 'cents' in amount ? signedBalance(f, amount.cents) : 0
  let startCarriedDebt = 0
  if (asksHowPaid(f)) {
    const owed = -startBalance
    if (f.paying === null) errors.paying = 'Choose how you are paying it off.'
    if (f.paying === 'over_time') startCarriedDebt = owed
    if (f.paying === 'some') {
      const now = readMoney(f.payingNow)
      if ('problem' in now) errors.payingNow = now.problem
      else if (now.cents === 0 || now.cents >= owed) errors.payingNow = `Type an amount between $0 and ${formatCents(owed)}.`
      else startCarriedDebt = owed - now.cents
    }
  }
  return Object.keys(errors).length > 0 ? { errors } : { value: { name, kind: f.kind, startBalance, startCarriedDebt } }
}

export const emptyAccountFields = (kind: AccountKind = 'checking'): AccountFields => ({
  kind,
  name: '',
  amount: '',
  reversed: false,
  paying: null,
  payingNow: '',
})

/** The form filled in with an account's starting figures. */
export function fieldsOf({ kind, name, startBalance, startCarriedDebt }: Account): AccountFields {
  const owed = -startBalance
  const some = startCarriedDebt > 0 && startCarriedDebt < owed
  return {
    kind,
    name,
    amount: moneyText(startBalance),
    reversed: runsReversed(kind, startBalance),
    paying: kind !== 'card' || owed <= 0 ? null : some ? 'some' : startCarriedDebt === 0 ? 'now' : 'over_time',
    payingNow: some ? moneyText(owed - startCarriedDebt) : '',
  }
}

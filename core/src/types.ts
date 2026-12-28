/** Integer cents. Signed: money owed is negative. */
export type Cents = number

export type AccountKind = 'checking' | 'savings' | 'cash' | 'card' | 'loan' | 'investment' | 'property' | 'other'

/** `startCarriedDebt` is positive: the part of a card's starting balance being paid over time. */
export interface Account {
  id: string
  name: string
  kind: AccountKind
  startDate: string
  startBalance: Cents
  startCarriedDebt: Cents
  apr: number | null
  /** Closed: its balance is zero and it takes no new transactions. */
  archived: boolean
}

/** A balance the user entered for a tracked account. */
export interface Snapshot {
  accountId: string
  date: string
  balance: Cents
  createdAt: string
}

/** Signed like its transaction: negative for a purchase, positive for a refund. */
export interface Split {
  jobId: string | null
  amount: Cents
}

/**
 * A transfer is two rows sharing `transferId`. `debtPortion` sits on card rows:
 * positive lowers carried debt, negative raises it (a balance transfer in).
 * Rows with `counted: false` are history and affect no balance or job. `importBatchId` is the import that
 * added a row, or null. `adjustment` marks the difference added when a balance was corrected. `importedAs` is what
 * the bank called the merchant when the row was imported, whatever `merchant` says since.
 */
export interface Txn {
  id: string
  accountId: string
  date: string
  amount: Cents
  description: string
  merchant: string
  confirmed: boolean
  counted: boolean
  transferId: string | null
  debtPortion: Cents
  splits: Split[]
  createdAt: string
  importBatchId: string | null
  adjustment: boolean
  importedAs: string | null
}

/** Money moved between jobs; `null` is "no job yet". */
export interface Assignment {
  id: string
  fromJobId: string | null
  toJobId: string | null
  amount: Cents
  date: string
  createdAt: string
}

export type Repeat = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly'

/**
 * Two are for bills. `paidThrough`: every due date up to and including it is paid, whatever the payments say.
 * `paymentsAfter`: payments up to and including that date are used up, and count toward nothing from now on.
 */
export interface Job {
  id: string
  name: string
  kind: 'bill' | 'spending' | 'goal' | 'debt'
  target: Cents | null
  dueDate: string | null
  repeat: Repeat | null
  accountId: string | null
  archived: boolean
  paidThrough: string | null
  paymentsAfter: string | null
}

export interface Ledger {
  accounts: Account[]
  snapshots: Snapshot[]
  txns: Txn[]
  jobs: Job[]
  assignments: Assignment[]
}

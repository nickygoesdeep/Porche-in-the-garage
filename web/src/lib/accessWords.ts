import type { Access } from '../../../data/agents.js'

export const ACCESS_NAMES: Record<Access, string> = { read: 'Can look', edit: 'Can look and make changes' }

export const ACCESS_OPTIONS: { value: Access; label: string; hint: string }[] = [
  { value: 'read', label: ACCESS_NAMES.read, hint: "It can see all of your accounts, balances, transactions, jobs, check-ins and promises. It can't change anything." },
  {
    value: 'edit',
    label: ACCESS_NAMES.edit,
    hint: 'It can also add transactions, jobs and promises, move money between jobs, change your jobs, and correct or check transactions. You can see each change in Settings and undo it, unless something has changed since.',
  },
]

/** True of both. */
export const NEVER = "Either way, it can't move real money, finish a check-in, change what it's allowed to do, or delete your account."

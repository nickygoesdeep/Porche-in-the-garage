import type { Access } from '../../../data/agents.js'

export const ACCESS_NAMES: Record<Access, string> = { read: 'Can look', edit: 'Can look and make changes' }

/** Every table an AI may read. A test compares this with the database's own rules. */
export const WHAT_AN_AI_SEES =
  'all your accounts, balances, transactions, jobs, check-ins, promises, rules, imports and suggestions you turned down, what it has suggested itself, and your timezone and check-in day'

/** Supabase puts these in every token, whatever the app asked for. */
export const WHO_YOU_ARE = 'It also gets the name, picture and email address of your Google account.'

export const ACCESS_OPTIONS: { value: Access; label: string; hint: string }[] = [
  { value: 'read', label: ACCESS_NAMES.read, hint: `It can see ${WHAT_AN_AI_SEES}. It can't change anything.` },
  {
    value: 'edit',
    label: ACCESS_NAMES.edit,
    hint: "It can also add transactions, jobs and promises, move money between jobs, change a job's name, amount or dates, and change which job a transaction is for or who it was with. Only you can mark a transaction as checked or archive a job, and it has no tool for marking a bill paid. You can see each change in Settings and undo it, unless something has changed since.",
  },
]

/** True of both. */
export const NEVER = "Either way, it can't move real money, finish a check-in, change what it's allowed to do, or delete your account."

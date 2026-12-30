import type { Access } from '../../../data/agents.js'

export const ACCESS_NAMES: Record<Access, string> = { read: 'Can look', suggest: 'Can look and suggest' }

/** Every table an AI may read. A test compares this with the database's own rules. */
export const WHAT_AN_AI_SEES =
  "all your accounts, balances, transactions, jobs, check-ins, promises, rules and imports, the app's own suggestions you turned down, what it has suggested itself, the log of what you approved from it, and your timezone and check-in day"

/** Supabase puts these in every token, whatever the app asked for. */
export const WHO_YOU_ARE = 'It also gets the name, picture and email address of your Google account.'

export const ACCESS_OPTIONS: { value: Access; label: string; hint: string }[] = [
  { value: 'read', label: ACCESS_NAMES.read, hint: `It can see ${WHAT_AN_AI_SEES}. It can't change anything.` },
  {
    value: 'suggest',
    label: ACCESS_NAMES.suggest,
    hint: "It can also suggest purchases, new jobs, changes to jobs that are there, a promise, moving money between jobs, and which job a purchase was for. Nothing changes until you approve it here, and you can undo it afterwards, though something you have used or changed since may have to stay.",
  },
]

/** True of both. */
export const NEVER =
  "Either way, it can't change your money by itself, move real money, finish a check-in, change what it's allowed to do, or delete your account."

import { z } from 'zod'
import { readChanges, type Change } from '../../core/src/aiSuggestions.js'
import {
  loadNewest, loadSuggestions, sendSuggestion, suggestionByKey, withdrawSuggestion, type AiSuggestion, type SuggestionKind, type SuggestionState,
} from '../../data/aiSuggestions.js'
import { WriteError } from '../../data/writes.js'
import { id, readTool, suggestTool, UNTRUSTED, type Caller } from './tool.js'
import { money, moneyOrNull } from './toolResults.js'
import { digest } from './versions.js'

const MOST_LISTED = 50

const NOTES: Record<SuggestionState, string> = {
  waiting: 'This is waiting for the person to approve it in the app. It has not happened yet, so do not say that it has.',
  approved: 'The person approved this. It is done.',
  declined: 'The person turned this down. Do not send it again unless they ask you to. If they do, use a new key.',
  withdrawn: 'You withdrew this. To suggest it again, use a new key.',
  undone: 'The person approved this and later undid it. Do not send it again unless they ask you to. If they do, use a new key.',
}

/** What every suggesting tool takes beside its own fields. */
export const about = {
  reason: z.string().trim().min(1).max(200).optional().describe('One line for the person: why.'),
  group: z.string().trim().min(1).max(100).optional().describe('The same words on every call of one piece of work, shown as its heading.'),
}
type Input = { key?: string | undefined; reason?: string | undefined; group?: string | undefined }

/** Where the database keeps an AI's key. Two apps, or two tools, can pick the same one without meeting. `suggest` and `keep_key_used` go by this exact shape. */
const storedKey = ({ clientId }: Caller, tool: string, theirs: unknown): string => `ai-${digest([clientId, tool, theirs])}`

/**
 * Leaves one suggestion for the person. `changes` gets what was already sent with this key, if anything. That was right
 * when it was sent, so it isn't judged by how things are now, and the database compares the details.
 */
export async function leave(
  caller: Caller, tool: string, kind: SuggestionKind, input: Input, changes: (first: AiSuggestion | null) => Promise<object[]>,
): Promise<object> {
  // Without a key of its own, the same call is one with all the same details.
  const key = storedKey(caller, tool, input.key ?? input)
  const asked = await changes(await suggestionByKey(caller.db, key))
  const sent = await sendSuggestion(caller.db, { kind, group: input.group ?? null, reason: input.reason ?? null, changes: asked }, key)
  return { result: sent.isNew ? 'waiting_for_approval' : 'already_sent', suggestion_id: sent.id, state: sent.state, note: NOTES[sent.state] }
}

/** One change, by the names that the tools have for its fields. */
function changeView(c: Change): object {
  switch (c.type) {
    case 'add_transaction':
      return { type: c.type, account_id: c.accountId, date: c.date, amount: money(c.amount), description: c.description, job_id: c.jobId, in_starting_balance: c.inStart }
    case 'give_jobs':
      return { type: c.type, transaction_id: c.txnId, jobs: c.splits.map((s) => ({ job_id: s.jobId, amount: money(s.amount) })) }
    case 'add_job':
      return { type: c.type, name: c.name, kind: c.kind, amount: moneyOrNull(c.target), due_date: c.dueDate, repeat: c.repeat, account_id: c.accountId }
    case 'change_job': {
      const { name, target, dueDate, repeat } = c.patch
      return {
        type: c.type, job_id: c.jobId, ...(name !== undefined && { name }), ...(target !== undefined && { amount: moneyOrNull(target) }),
        ...(dueDate !== undefined && { due_date: dueDate }), ...(repeat !== undefined && { repeat }),
      }
    }
    case 'move':
      return { type: c.type, from_job_id: c.fromJobId, to_job_id: c.toJobId, amount: money(c.amount) }
    case 'promise': {
      const isDebt = c.kind === 'pay_debt'
      return { type: c.type, kind: c.kind, account_id: isDebt ? c.targetId : null, job_id: isDebt ? null : c.targetId, amount: moneyOrNull(c.amount), text: c.text }
    }
  }
}

export const listSuggestions = readTool({
  name: 'list_suggestions',
  title: 'What you suggested',
  description: `Your own suggestions, newest first, ${MOST_LISTED} at most, with what became of each: waiting, approved, declined, withdrawn or undone. Only an approved one has happened. "changes" is what it would do, and null for one that was declined or withdrawn. ${UNTRUSTED}`,
  input: z.strictObject({}),
  async run({ db }) {
    const newest = await loadNewest(db, MOST_LISTED)
    return {
      suggestions: newest.map((s) => ({
        suggestion_id: s.id, state: s.state, group: s.groupTitle, reason: s.reason, sent_at: s.createdAt, decided_at: s.decidedAt,
        changes: readChanges(s.content)?.map(changeView) ?? null,
      })),
    }
  },
})

export const withdrawSuggestionTool = suggestTool({
  name: 'withdraw_suggestion',
  title: 'Take back a suggestion',
  description: 'Takes back one of your own suggestions that is still waiting, so that the person no longer sees it. To change one, take it back and suggest it again with a new key.',
  input: z.strictObject({ suggestion_id: id }),
  async run({ db }, { suggestion_id }) {
    try {
      await withdrawSuggestion(db, suggestion_id)
    } catch (error) {
      // The answer to an earlier try may have been lost.
      const [now] = error instanceof WriteError && error.code === 'already_decided' ? await loadSuggestions(db, [suggestion_id]) : []
      if (now?.state !== 'withdrawn') throw error
    }
    return { result: 'withdrawn', suggestion_id, state: 'withdrawn', note: NOTES.withdrawn }
  },
})

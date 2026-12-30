import { z } from 'zod'
import { readChanges, type Change } from '../../core/src/aiSuggestions.js'
import {
  loadPage, loadSuggestions, sendSuggestion, suggestionByKey, withdrawSuggestion, type AiSuggestion, type SuggestionKind, type SuggestionState,
} from '../../data/aiSuggestions.js'
import { WriteError } from '../../data/writes.js'
import { id, readTool, suggestTool, ToolError, UNTRUSTED, type Caller } from './tool.js'
import { money, moneyOrNull } from './toolResults.js'
import { digest } from './versions.js'

const MOST_LISTED = 50
/** In one answer, over all of its suggestions. One can hold a hundred. */
const MOST_CHANGES = 100

const NOTES: Record<SuggestionState, string> = {
  waiting: 'This is waiting for the person to approve it in the app. It has not happened yet, so do not say that it has.',
  approved: 'The person approved this, and may have changed or left out part of it. Read the ledger for what was saved.',
  declined: 'The person turned this down. Do not send it again unless they ask you to. If they do, use a new key.',
  withdrawn: 'You withdrew this. To suggest it again, use a new key.',
  undone: 'The person approved this and later undid it. Do not send it again unless they ask you to. If they do, use a new key.',
}

const NOT_USED = 'You sent another reason or group this time, and it was not used.'
const NOT_COMPARED = "The details couldn't be compared with those sent before. If this is something else, use a new key."
const NOT_SHOWN = "The app couldn't show this to the person, so nothing was suggested. A name, description or text may have nothing in it that can be read. Change that and send it again."

/** What every suggesting tool takes beside its own fields. */
export const about = {
  reason: z.string().trim().min(1).max(200).optional().describe('One line for the person: why.'),
  group: z.string().trim().min(1).max(100).optional().describe('The same words on every call of one piece of work, shown as its heading.'),
}
interface Left {
  result: 'waiting_for_approval' | 'already_sent'
  suggestion_id: string
  state: SuggestionState
  note: string
}
type Input = { key?: string | undefined; reason?: string | undefined; group?: string | undefined }

/** Where the database keeps an AI's key. Two apps, or two tools, can pick the same one without meeting. `suggest` and `keep_key_used` go by this exact shape. */
const storedKey = ({ clientId }: Caller, tool: string, theirs: unknown): string => `ai-${digest([clientId, tool, theirs])}`

/**
 * Leaves one suggestion for the person. `changes` gets what was already sent with this key, if anything. That was right
 * when it was sent, so it isn't judged by how things are now, and the database compares the details. Null when they can't
 * be put together again: then the first is the answer.
 */
export async function leave(
  caller: Caller, tool: string, kind: SuggestionKind, input: Input, changes: (first: AiSuggestion | null) => Promise<object[] | null>,
): Promise<Left> {
  // Without a key of its own, the same call is one with all the same details.
  const key = storedKey(caller, tool, input.key ?? input)
  const first = await suggestionByKey(caller.db, key)
  const asked = await changes(first)
  if (!first && readChanges(asked) === null) throw new ToolError(NOT_SHOWN)
  const sent = asked === null
    ? { ...first!, isNew: false, hasSameWords: (input.group ?? null) === first!.groupTitle && (input.reason ?? null) === first!.reason }
    : await sendSuggestion(caller.db, { kind, group: input.group ?? null, reason: input.reason ?? null, changes: asked }, key)
  const notes = [NOTES[sent.state], ...(sent.hasSameWords ? [] : [NOT_USED]), ...(asked === null && input.key !== undefined ? [NOT_COMPARED] : [])]
  return {
    result: sent.isNew ? 'waiting_for_approval' : 'already_sent', suggestion_id: sent.id, state: sent.state,
    note: notes.join(' '),
  }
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

const countOf = (s: AiSuggestion): number | null => (Array.isArray(s.content) ? s.content.length : null)

/** The ids of those whose changes fit in one answer, the first ones first. */
function thatFit(page: AiSuggestion[]): Set<string> {
  const fit = new Set<string>()
  let left = MOST_CHANGES
  for (const s of page) {
    const count = countOf(s) ?? 0
    if (count > left) continue
    left -= count
    fit.add(s.id)
  }
  return fit
}

function suggestionView(s: AiSuggestion, fits: boolean) {
  const changes = fits ? readChanges(s.content)?.map(changeView) : undefined
  return {
    suggestion_id: s.id, state: s.state, kind: s.kind, group: s.groupTitle, reason: s.reason, sent_at: s.createdAt, decided_at: s.decidedAt,
    change_count: countOf(s), changes_are: s.content === null ? 'not_kept' : !fits ? 'left_out' : changes ? 'here' : 'unreadable', changes: changes ?? null,
  }
}

const NOT_YOURS = 'There is no suggestion of yours with that suggestion_id.'

export const listSuggestions = readTool({
  name: 'list_suggestions',
  title: 'What you suggested',
  description: `Your own suggestions with what became of each: waiting, approved, declined, withdrawn or undone. Those waiting first, then the newest, ${MOST_LISTED} at a time. "total" is how many there are, "waiting_total" how many of them wait, and "more" says whether there are others after these: for those, give the last suggestion_id here as after. Only an approved one has happened, and the person may have changed or left out part of it: read the ledger for what was saved. "kind" says what it is about: purchases, sorting (jobs for purchases), plan (jobs and moves) or promise. "changes" is what it holds and "change_count" how many that is. "changes_are" says "here", or why they are not: "left_out", because one answer has whole suggestions up to ${MOST_CHANGES} changes in all, so give that suggestion_id to read it in full; "not_kept", for one that was declined or withdrawn; or "unreadable", which the person can't approve, so withdraw it if it is waiting. ${UNTRUSTED}`,
  input: z.strictObject({
    suggestion_id: id.optional().describe('Reads only this one, in full.'),
    after: id.optional().describe('The last suggestion_id of the answer before, to go on from there.'),
  }),
  async run({ db }, { suggestion_id, after }) {
    if (suggestion_id !== undefined) {
      if (after !== undefined) throw new ToolError('Give suggestion_id or after, one or the other.')
      const [one] = await loadSuggestions(db, [suggestion_id])
      if (!one) throw new ToolError(NOT_YOURS)
      return { suggestions: [suggestionView(one, true)] }
    }
    const found = await loadPage(db, after ?? null, MOST_LISTED)
    if (!found) throw new ToolError(NOT_YOURS)
    const fit = thatFit(found.page)
    return { suggestions: found.page.map((s) => suggestionView(s, fit.has(s.id))), total: found.total, waiting_total: found.waiting, more: found.hasMore }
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

import { randomBytes } from 'node:crypto'
import { readChanges, workOut } from '../../core/src/aiSuggestions.js'
import { approveSuggestion, loadSuggestions, sendSuggestion, type SuggestionKind } from '../../data/aiSuggestions.js'
import { loadMark } from '../../data/checkins.js'
import { loadLedger } from '../../data/loadLedger.js'
import type { Caller, TestDb } from './harness.js'

// Apart from the other fixtures because the browser tests use it too, and those can't load Vitest.

/** Check-in and promise dates must be within a day of the database's clock. */
export const TODAY = new Date().toISOString().slice(0, 10)

/** A key as the server makes them for an AI. `suggest` refuses a plain UUID that happens to hold a long number. */
export const aiKey = (): string => `ai-${randomBytes(32).toString('hex')}`

const KIND_OF: Record<string, SuggestionKind> = {
  add_transaction: 'purchases', give_jobs: 'sorting', add_job: 'plan', change_job: 'plan', move: 'plan', promise: 'promise',
}
/** Has an AI suggest these changes, and the person approve them as the app does. The id it returns is also the call's in the log. */
export async function approved(db: TestDb, w: { me: Caller }, changes: object[], ai?: Caller): Promise<string> {
  const from = db.client(ai ?? (await db.connect(w.me, 'suggest')))
  const kind = KIND_OF[(changes[0] as { type: string }).type]!
  const { id } = await sendSuggestion(from, { kind, group: null, reason: null, changes }, aiKey())
  await approve(db, w.me, id)
  return id
}
/** The person approves one that is waiting. */
export async function approve(db: TestDb, person: Caller, id: string): Promise<void> {
  const me = db.client(person)
  const [s] = await loadSuggestions(me, [id])
  const mark = await loadMark(me)
  const { writes, problems } = workOut(readChanges(s!.content)!, await loadLedger(me), { today: TODAY, suggestionId: id, hasOpenPromise: false, waitingJobs: new Map() })
  if (problems.length > 0) throw new Error(`it can't be approved: ${problems.map((p) => p.text).join(' ')}`)
  await approveSuggestion(me, { id, fingerprint: s!.fingerprint!, mark, writes })
}

import { randomUUID } from 'node:crypto'
import { addDays, todayIn } from '../../core/src/dates.js'
import { jobAvailable, summary } from '../../core/src/ledger.js'
import type { AccountKind, Cents, Job, Ledger } from '../../core/src/types.js'
import { addAccount } from '../../data/accounts.js'
import { connectAgent, type Access } from '../../data/agents.js'
import { addJob, type NewJob } from '../../data/jobs.js'
import { loadLedger } from '../../data/loadLedger.js'
import { saveProfile } from '../../data/profile.js'
import { addTxns, assignMoney, finishCheckin, type FinishCheckin } from '../../data/writes.js'
import type { Caller } from '../db/harness.js'
import type { FakeBackend, FakeClient } from './fakeBackend.js'
import { CLIENT_URL, expect } from './fixtures.js'

export const today = todayIn('America/Chicago', new Date())
export const usd = (dollars: number): Cents => Math.round(dollars * 100)

type Person = Parameters<FakeBackend['db']['client']>[0]
export type Where = { backend: FakeBackend; person: Person }

/** Someone already set up, as if on another device: what they have, their jobs, and what each holds. */
export class World {
  readonly db
  readonly accounts: Record<string, string> = {}
  readonly jobs: Record<string, string> = {}
  readonly #userId: string
  /** The date everything is entered on. */
  today = today
  constructor({ backend, person }: Where) {
    this.db = backend.db.client(person)
    this.#userId = person.sub
  }
  async account(name: string, kind: AccountKind, startBalance: Cents, startCarriedDebt = 0, startDate = addDays(this.today, -60)): Promise<string> {
    const row = { name, kind, startDate, startBalance, startCarriedDebt }
    return (this.accounts[name] = (await addAccount(this.db, row, crypto.randomUUID())).id)
  }
  async job(name: string, kind: Job['kind'], over: Partial<NewJob> = {}, holding: Cents = 0): Promise<string> {
    const row = { name, kind, target: null, dueDate: null, repeat: null, accountId: null, ...over }
    const { id } = await addJob(this.db, row, crypto.randomUUID())
    this.jobs[name] = id
    if (holding > 0) await this.assign(null, name, holding)
    return id
  }
  assign(from: string | null, to: string | null, amount: Cents) {
    const id = (name: string | null) => (name === null ? null : this.jobs[name]!)
    return assignMoney(this.db, { fromJobId: id(from), toJobId: id(to), amount, date: this.today, key: crypto.randomUUID() })
  }
  spend(job: string | null, amount: Cents, account = 'Everyday') {
    const row = {
      accountId: this.accounts[account]!, date: this.today, amount: -amount, description: 'Shop', merchant: 'Shop', confirmed: true, counted: true,
      splits: [{ jobId: job === null ? null : this.jobs[job]!, amount: -amount }],
    }
    return addTxns(this.db, [row], crypto.randomUUID())
  }
  load = (): Promise<Ledger> => loadLedger(this.db)
  async holds(name: string): Promise<Cents> {
    return jobAvailable(await this.load(), this.jobs[name]!)
  }
  async free(): Promise<Cents> {
    return summary(await this.load()).noJobYet
  }
  async find(name: string): Promise<Job> {
    return (await this.load()).jobs.find((j) => j.id === this.jobs[name])!
  }
  /** Finishes setup, so that signing in opens Home, with this promise if any. */
  async ready(next: FinishCheckin['next'] = null) {
    await saveProfile(this.db, this.#userId, { timezone: 'America/Chicago', checkinDay: 0 })
    await finishCheckin(this.db, { dueDate: this.today, finishedOn: this.today, settled: null, next, key: crypto.randomUUID() })
  }
}

/** An AI this person said yes to before, here and with Supabase. */
export async function connected({ backend, person }: Where, name: string, access: Access = 'suggest'): Promise<{ who: Caller; clientId: string }> {
  const client: FakeClient = { id: randomUUID(), name, backTo: `${CLIENT_URL}/cb` }
  await connectAgent(backend.db.client(person), { clientId: client.id, name, access })
  const id = backend.askToConnect(client)
  const { access_token } = await backend.sessionFor(person)
  const request = new Request(`https://backend.test/auth/v1/oauth/authorizations/${id}/consent`, {
    method: 'POST', body: '{"action":"approve"}', headers: { authorization: `Bearer ${access_token}` },
  })
  expect((await backend.handle(request)).status).toBe(200)
  return { who: { ...person, client_id: client.id }, clientId: client.id }
}

/** The address of every screen someone who is set up can open. Two open one job, a bill and one that isn't, and one opens a purchase. */
export const screensOf = (w: Pick<World, 'jobs'>, txnId: string): string[] => [
  '/', '/give', '/jobs', `/jobs/${w.jobs.Groceries!}`, `/jobs/${w.jobs['Rent or mortgage']!}`, '/accounts',
  '/activity', `/activity/${txnId}`, '/activity/check', '/activity/import', '/activity/imports', '/activity/rules',
  '/suggestions', '/settings/ai-log', '/settings', '/settings/delete-account', '/check-in', '/privacy', '/terms',
]

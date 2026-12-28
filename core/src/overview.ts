import { neighboursOf, reviewDateOf, type Checkin, type Weekday } from './checkin.js'
import { missingMoney, overspentJobs, summary } from './ledger.js'
import { jobsInOrder } from './listOrder.js'
import { judgedPeriod, promiseProgress, type Promise_, type Settled } from './promises.js'
import { jobStanding, type Standing } from './standing.js'
import type { Cents, Job, Ledger } from './types.js'

/** How many of the bills due next are part of an overview. */
const NEXT_BILLS = 3

/** The promise not settled yet, with the day it will be looked at and the promise settled before it. */
export interface OpenPromise {
  promise: Promise_
  reviewDate: string
  before: Settled | null
}

export function openPromise(promises: Promise_[], checkinDay: Weekday, checkins: Checkin[], today: string): OpenPromise | null {
  const promise = promises.find((p) => p.result === 'open')
  if (!promise) return null
  return { promise, reviewDate: reviewDateOf(promise, checkinDay, checkins, today), before: neighboursOf(promise, promises, checkins).before }
}

export interface Overview extends ReturnType<typeof summary> {
  /** How far free money is below zero, and how much of that jobs could give back. */
  missing: ReturnType<typeof missingMoney>
  overspent: { job: Job; by: Cents }[]
  /** The bills due soonest, late ones first. */
  nextBills: { job: Job; due: string; standing: Standing }[]
  /** `period` is the days it is judged on. */
  promise: { promise: Promise_; progress: ReturnType<typeof promiseProgress>; period: { from: string; to: string } } | null
}

/** Where everything stands today. Home and a connected AI both take their figures from here, so the two can't disagree. */
export function overview(l: Ledger, open: OpenPromise | null, today: string): Overview {
  const nextBills = jobsInOrder(l.jobs.filter((j) => j.kind === 'bill' && !j.archived))
    .map((job) => ({ job, standing: jobStanding(job, l, today) }))
    .flatMap(({ job, standing }) => (standing.due === null ? [] : [{ job, standing, due: standing.due }]))
    .toSorted((a, b) => (a.due === b.due ? 0 : a.due < b.due ? -1 : 1))
    .slice(0, NEXT_BILLS)
  return {
    ...summary(l),
    missing: missingMoney(l),
    overspent: overspentJobs(l),
    nextBills,
    promise: open && {
      promise: open.promise,
      progress: promiseProgress(open.promise, l, open.reviewDate, false, open.before),
      period: judgedPeriod(open.promise, open.reviewDate),
    },
  }
}

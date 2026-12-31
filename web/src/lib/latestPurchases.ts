import { hasJobs } from '../../../core/src/activity.js'
import { inNewestOrder } from '../../../core/src/activityList.js'
import type { Ledger, Txn } from '../../../core/src/types.js'

const MOST = 5

/** The newest everyday purchases. Money in, transfers and corrections of a balance are not among them. */
export const latestPurchases = (l: Ledger): Txn[] => inNewestOrder(l.txns.filter((t) => t.amount < 0 && hasJobs(l, t))).slice(0, MOST)

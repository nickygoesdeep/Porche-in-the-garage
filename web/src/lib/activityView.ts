import { NO_FILTERS, type Filters } from '../../../core/src/activityList.js'
import type { Ledger } from '../../../core/src/types.js'

/** Something just saved. What it did elsewhere is worked out from the figures `before` it and the ones there now. */
export interface Done {
  text: string
  before: Ledger
}

/** How many rows are drawn at a time. */
export const STEP = 100

/** Where someone is in the Activity list. */
export interface ActivityView {
  filters: Filters
  shown: number
  /** The row last opened, to go back to. */
  opened: string | null
  done: Done | null
}
export const startOfActivity: ActivityView = { filters: NO_FILTERS, shown: STEP, opened: null, done: null }

export type ChangeView = (change: (view: ActivityView) => ActivityView) => void

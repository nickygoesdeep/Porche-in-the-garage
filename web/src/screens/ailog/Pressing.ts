import type { Cents } from '../../../../core/src/types.js'
import type { Choice } from '../../../../data/undo.js'
import type { Undo } from '../../lib/useUndo.js'

/** The undo buttons on the page. One undo runs at a time, and its answer shows where it was pressed. */
export interface Pressing {
  undo: Undo
  isBusy: boolean
  press: (at: string, ids: string[]) => void
  answer: (choices: Choice[], agreed?: Cents) => void
  cancel: () => void
}

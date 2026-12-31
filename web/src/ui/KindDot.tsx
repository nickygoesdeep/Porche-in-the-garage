import type { Job } from '../../../core/src/types.js'

/** A small square in the colour of a kind of job. Decoration: the words beside it say the same. */
export function KindDot({ kind }: { kind: Job['kind'] }) {
  return <i className={`dot ${kind}`} aria-hidden="true" />
}

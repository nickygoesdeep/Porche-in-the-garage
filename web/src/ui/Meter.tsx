import type { Job } from '../../../core/src/types.js'

/** How full a job is, in the colour of its kind. Decoration: the words beside it say the same. Nothing when there is no amount to measure against. */
export const Meter = ({ level, kind }: { level: number | null; kind: Job['kind'] }) =>
  level === null ? null : (
    <span className={`meter ${kind}`} aria-hidden="true">
      <i style={{ width: `${level}%` }} />
    </span>
  )

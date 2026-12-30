import type { Cents } from '../../../core/src/types.js'
import { exact } from '../lib/amounts.js'

export interface MovedFigure {
  label: string
  now: Cents
  after: Cents
}

/** Longer than "$12,345.67", an amount leaves its name too little room beside it. */
const LONG = 10

/**
 * Figures as they are now, and as a change would leave them. It has roles, because a real table folded with css stops
 * being one for a screen reader. "Now" and "After" are said beside each amount only while the headings are folded away.
 */
export function FigureTable({ title, figures }: { title: string; figures: MovedFigure[] }) {
  if (figures.length === 0) return null
  const texts = figures.map(({ label, now, after }) => ({ label, now: exact(now), after: exact(after) }))
  const isLong = texts.some((t) => t.now.length > LONG || t.after.length > LONG)
  return (
    <div className={isLong ? 'figures long' : 'figures'}>
      <div role="table" aria-label={title}>
        <div role="row" className="heads">
          <span role="columnheader">{title}</span>
          <span role="columnheader">Now</span>
          <span role="columnheader">After</span>
        </div>
        {/* Two accounts can share a name, so a line is known by its place. */}
        {texts.map(({ label, now, after }, i) => (
          <div key={i} role="row">
            <span role="rowheader">{label}</span>
            <span role="cell" className="was">
              <i>Now </i>
              <span>{now}</span>
            </span>
            <span role="cell">
              <i>After </i>
              <span>{after}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

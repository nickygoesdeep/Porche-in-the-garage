import { useCallback, useMemo, useState } from 'react'
import { formatCents } from '../../../core/src/money.js'
import type { Cents } from '../../../core/src/types.js'
import { GAP, LABEL_LINE, layoutBlocks, type BlockItem } from '../lib/blockLayout.js'
import { Icon } from './Icon.js'

interface Props {
  items: BlockItem[]
  overspent?: { job: { id: string; name: string }; by: Cents }[]
  /** Shorter, for use above a form. */
  compact?: boolean
}

/** Money as shapes: the bigger the amount, the bigger the block. Screen readers get the same as a list. */
export function MoneyMap({ items, overspent = [], compact = false }: Props) {
  const [width, setWidth] = useState(0)
  // Runs whenever the frame appears: there is none while there is no money to draw.
  const frame = useCallback((element: HTMLDivElement) => {
    const measure = () => setWidth(element.clientWidth)
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [])

  const height = compact ? Math.min(260, Math.max(200, width * 0.65)) : Math.min(420, Math.max(260, width * 0.83))
  // Half a gap hangs over each edge, so the outer blocks line up with the page.
  const { blocks, undrawn } = useMemo(
    () => (width === 0 ? { blocks: [], undrawn: [] } : layoutBlocks(items, { width: width + GAP, height: height + GAP })),
    [items, width, height],
  )

  return (
    <div className="money-map">
      {items.length > 0 && (
        <div ref={frame} className="blocks" style={{ height }} aria-hidden="true">
          {blocks.map((b) => (
            <div
              key={b.id}
              className={`block ${b.kind}${b.cut ? ' cut' : ''}`}
              style={{ left: b.x, top: b.y, width: b.width - GAP, height: b.height - GAP, padding: b.kind === 'free' ? b.padding - 3 : b.padding }}
            >
              <span style={{ fontSize: b.labelSize, lineHeight: LABEL_LINE }}>{b.label}</span>
              <strong style={{ fontSize: b.amountSize }}>{formatCents(b.amount)}</strong>
            </div>
          ))}
        </div>
      )}
      <ul className="unseen" aria-label="Where your money is">
        {items.map((i) => (
          <li key={i.id}>
            {i.label}: {formatCents(i.amount)}
          </li>
        ))}
      </ul>
      {undrawn.length > 0 && (
        <p className="hint" aria-hidden="true">
          Too small to draw: {undrawn.map((i) => `${i.label} ${formatCents(i.amount)}`).join(', ')}
        </p>
      )}
      {overspent.map(({ job, by }) => (
        <p key={job.id} className="warning">
          <Icon name="warning" />
          <span>
            {job.name} is overspent by {formatCents(by)}
          </span>
        </p>
      ))}
    </div>
  )
}

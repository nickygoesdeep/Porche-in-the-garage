import { useCallback, useMemo, useState } from 'react'
import { formatCents } from '../../../core/src/money.js'
import type { Cents } from '../../../core/src/types.js'
import { GAP, layoutBlocks, mapHeight, type BlockItem, type MapPlace } from '../lib/blockLayout.js'
import { mapKey } from '../lib/mapKey.js'
import { useIsWide } from '../lib/useIsWide.js'
import { linkTo } from '../lib/useRoute.js'
import { Icon } from './Icon.js'
import { KindDot } from './KindDot.js'

/** How many of the amounts too small to label are named under the map. */
const NAMED = 3

/** The root text size that the layout is worked out for. */
const NORMAL = 16
const rem = (size: number) => `${size / NORMAL}rem`

interface Props {
  items: BlockItem[]
  overspent?: { job: { id: string; name: string }; by: Cents }[]
  place?: MapPlace
  /** Whether there is a Jobs screen to send people to for the rest. */
  jobsLink?: boolean
}

/** Money as shapes: the bigger the amount, the bigger the block. Screen readers get the same as a list. */
export function MoneyMap({ items, overspent = [], place = 'home', jobsLink = false }: Props) {
  /** In sixteenths of a rem, which are pixels unless the browser's own text is larger. Then the words, and room for them, grow alike. */
  const [width, setWidth] = useState(0)
  // Runs whenever the frame appears: there is none while there is no money to draw.
  const frame = useCallback((element: HTMLDivElement) => {
    const measure = () => setWidth((element.clientWidth * NORMAL) / parseFloat(getComputedStyle(document.documentElement).fontSize))
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [])

  const height = mapHeight(place, width, items.length, useIsWide())
  // Elsewhere the sentence with this amount is right beside the map.
  const freeAmount = place === 'front'
  // Half a gap hangs over each edge, so the outer blocks line up with the page.
  const { blocks, unsaid } = useMemo(
    () => (width === 0 ? { blocks: [], unsaid: [] } : layoutBlocks(items, { width: width + GAP, height: height + GAP }, freeAmount)),
    [items, width, height, freeAmount],
  )

  const more = Math.max(0, unsaid.length - NAMED)

  return (
    <div className="money-map">
      {items.length > 0 && (
        <div ref={frame} className="blocks" style={{ height: rem(height) }} aria-hidden="true">
          {blocks.map(({ id, label, amount, kind, said, ...b }) => (
            <div
              key={id}
              className={`block ${kind}${said?.cut ? ' cut' : ''}`}
              style={{
                left: rem(b.x), top: rem(b.y), width: rem(b.width - GAP), height: rem(b.height - GAP), borderRadius: rem(b.radius),
                // The edge of the free money takes up the difference.
                ...(said && { padding: kind === 'free' ? `calc(${rem(said.padding)} - 1px)` : rem(said.padding) }),
              }}
            >
              {said && (
                <>
                  <span>{label}</span>
                  {(kind !== 'free' || freeAmount) && <strong>{formatCents(amount)}</strong>}
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {width > 0 && items.length > 0 && (
        // It only explains the colours.
        <ul className="key" aria-hidden="true">
          {mapKey(items, blocks).map(({ kind, name }) => (
            <li key={kind}>
              {kind === 'free' ? <i className="dot free" aria-hidden="true" /> : <KindDot kind={kind} />}
              {name}
            </li>
          ))}
        </ul>
      )}
      <ul className="unseen" aria-label="Where your money is">
        {items.map((i) => (
          <li key={i.id}>
            {i.label}: {formatCents(i.amount)}
          </li>
        ))}
      </ul>
      {unsaid.length > 0 && (
        <div className="undrawn hint">
          {/* The list above already has every one of these for screen readers. */}
          <span aria-hidden="true">
            Too small to label: {unsaid.slice(0, NAMED).map((i) => `${i.label} ${formatCents(i.amount)}`).join(', ')}
            {more > 0 && (jobsLink ? ', ' : `, and ${more} more`)}
          </span>
          {more > 0 && jobsLink && <a {...linkTo('/jobs')}>and {more} more in Jobs</a>}
        </div>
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

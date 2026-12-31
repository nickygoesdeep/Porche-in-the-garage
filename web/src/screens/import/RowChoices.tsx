import { useState, type ReactNode } from 'react'
import type { DraftTxn } from '../../../../core/src/csv.js'
import { formatDay } from '../../../../core/src/dates.js'
import { useApp } from '../../lib/app.js'
import type { ImportPlan } from '../../lib/importPlan.js'
import { nameOf } from '../../lib/txnWords.js'
import { DraftRow } from './DraftRow.js'

/** How many of a long list are drawn at a time. */
export const LIST_STEP = 20

interface Props {
  plan: ImportPlan
  extra: Set<string>
  /** Whether it is known which way the money went. */
  knowsWay: boolean
  onChange: (extra: Set<string>) => void
}

/** Rows left out because they seem to be there already. Any of them can be added all the same. */
export function RowChoices({ plan, extra, knowsWay, onChange }: Props) {
  const { today } = useApp()
  const toggle = (row: DraftTxn) => {
    const next = new Set(extra)
    if (!next.delete(row.fingerprint)) next.add(row.fingerprint)
    onChange(next)
  }
  const choice = (row: DraftTxn, note?: string) => (
    <li key={row.fingerprint}>
      <DraftRow row={row} knowsWay={knowsWay} />
      {note && <p className="hint">{note}</p>}
      <label className="choice">
        <input type="checkbox" checked={extra.has(row.fingerprint)} onChange={() => toggle(row)} />
        <span>Add it anyway: it happened twice</span>
      </label>
    </li>
  )
  if (plan.typed.length === 0 && plan.already.length === 0) return null
  return (
    <section className="card">
      <Leftovers title="Maybe the same as one you added" open items={plan.typed.map(({ row, txn }) => choice(row, `You added ${nameOf(txn)} on ${formatDay(txn.date, today)}.`))} />
      <Leftovers title="Already there" items={plan.already.map((row) => choice(row))} />
    </section>
  )
}

function Leftovers({ title, items, open: opensFirst = false }: { title: string; items: ReactNode[]; open?: boolean }) {
  const [open, setOpen] = useState(opensFirst)
  const [shown, setShown] = useState(LIST_STEP)
  if (items.length === 0) return null
  return (
    <div className="leftover">
      <div className="row">
        <h2>
          {title} ({items.length.toLocaleString('en-US')})
        </h2>
        <button type="button" className="button text" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'}: ${title}`} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open && <ul className="txns">{items.slice(0, shown)}</ul>}
      {open && items.length > shown && (
        <button type="button" className="button text" onClick={() => setShown(shown + LIST_STEP)}>
          Show more
        </button>
      )}
    </div>
  )
}

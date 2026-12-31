import { useEffect, useMemo } from 'react'
import { filterRows, inNewestOrder, type Filters } from '../../../core/src/activityList.js'
import { addDays, formatDay } from '../../../core/src/dates.js'
import type { Txn } from '../../../core/src/types.js'
import { STEP, type ActivityView, type ChangeView } from '../lib/activityView.js'
import { useApp } from '../lib/app.js'
import { count } from '../lib/signed.js'
import { useIsWide } from '../lib/useIsWide.js'
import { usePanel } from '../lib/usePanel.js'
import { linkTo } from '../lib/useRoute.js'
import { DidDo } from '../ui/EffectList.js'
import { Icon } from '../ui/Icon.js'
import { Notices } from '../ui/Notices.js'
import { Panel } from '../ui/Panel.js'
import { Title } from '../ui/Title.js'
import { ToCheckLink } from '../ui/ToCheckLink.js'
import { rowId, TxnRow } from '../ui/TxnRow.js'
import { AddTxn } from './activity/AddTxn.js'
import { CashFlow } from './activity/CashFlow.js'
import { FilterBar } from './activity/FilterBar.js'

const MORE = [
  { to: '/activity/imports', name: 'Past imports' },
  { to: '/activity/rules', name: '"Always do this" rules' },
] as const

/** Everything that came in and went out, newest first. */
export function Activity({ view, onView }: { view: ActivityView; onView: ChangeView }) {
  const { data, readOnly } = useApp()
  const { ledger } = data
  const isWide = useIsWide()
  const panel = usePanel<'add'>()
  const rows = useMemo(() => inNewestOrder(ledger.txns), [ledger.txns])
  const found = useMemo(() => filterRows(ledger, rows, view.filters), [ledger, rows, view.filters])
  const isFiltered = Object.values(view.filters).some(Boolean)

  // Coming back from a row, start from it again. After the page itself has moved to its top.
  useEffect(() => {
    if (view.opened === null) return
    const id = rowId(view.opened)
    const back = setTimeout(() => document.getElementById(id)?.focus())
    onView((v) => ({ ...v, opened: null }))
    return () => clearTimeout(back)
    // Only on arriving.
  }, [])

  const filter = (filters: Filters) => onView((v) => ({ ...v, filters, shown: STEP }))
  const { onClick, ...opener } = panel.opener('add')
  return (
    <>
      <div className="title-row">
        <Title>Activity</Title>
        <div className="actions">
          <a {...linkTo('/activity/import')} className={isWide ? 'button outline' : 'button text'}>
            {isWide ? (
              'Import a bank file'
            ) : (
              <>
                Import<span className="unseen"> a bank file</span>
              </>
            )}
          </a>
          <button
            {...opener}
            className={panel.open === 'add' ? 'button outline' : 'button'}
            disabled={readOnly}
            onClick={() => (onView((v) => ({ ...v, done: null })), onClick())}
          >
            Add
          </button>
        </div>
      </div>
      <Notices />
      <DidDo done={view.done} />
      {panel.open === 'add' && (
        <Panel title="Add something">
          <AddTxn
            {...(view.filters.account && { accountId: view.filters.account })}
            onSaved={(before) => {
              onView((v) => ({ ...v, done: { text: 'Added.', before } }))
              panel.show(null)
            }}
            onCancel={() => panel.show(null)}
          />
        </Panel>
      )}
      <div className="columns">
        {/* First, as on a phone, so that it isn't reached only after every purchase. The list keeps its place here, so that the search keeps its words and focus when the width changes. */}
        {isWide && (
          <div className="column at-right">
            <div className="card line-links">
              <ToCheckLink asRow />
              {MORE.map(({ to, name }) => (
                <a key={to} {...linkTo(to)}>
                  {name}
                  <Icon name="next" />
                </a>
              ))}
            </div>
            <CashFlow isWide />
          </div>
        )}
        <div className="column">
          {!isWide && (
            <div className="card line-links">
              <ToCheckLink asRow />
              <CashFlow isWide={false} />
            </div>
          )}
          {rows.length > 0 && <FilterBar filters={view.filters} onChange={filter} />}
          {rows.length === 0 ? (
            <section className="card">
              <h2>Nothing here yet</h2>
              <p>Add something you bought, or import a file from your bank to bring in many at once.</p>
            </section>
          ) : (
            <>
              {found.length > 0 && (
                <div className="card activity-list">
                  {/* Each row says all of it to a screen reader. */}
                  <div className="txn-head" aria-hidden="true">
                    <span>Date</span>
                    <div>
                      <span>Name</span>
                      <span>Job</span>
                      <span>Account</span>
                      <span>Amount</span>
                    </div>
                  </div>
                  <Days rows={found.slice(0, view.shown)} onOpen={(id) => onView((v) => ({ ...v, opened: id, done: null }))} />
                </div>
              )}
              <p role="status" className="hint">
                {found.length === 0 ? 'Nothing matches.'
                  : found.length > view.shown ? `Showing the newest ${view.shown} of ${count(found.length, 'transaction')}.`
                  : `${count(found.length, 'transaction')}${isFiltered ? ` of ${rows.length.toLocaleString('en-US')}` : ''}.`}
              </p>
              {found.length > view.shown && (
                <button className="button outline" onClick={() => onView((v) => ({ ...v, shown: v.shown + STEP }))}>
                  Show {Math.min(STEP, found.length - view.shown)} more
                </button>
              )}
            </>
          )}
          {!isWide && (
            <div className="actions links">
              {MORE.map(({ to, name }) => (
                <a key={to} {...linkTo(to)} className="button text">
                  {name}
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

function Days({ rows, onOpen }: { rows: Txn[]; onOpen: (id: string) => void }) {
  const { today } = useApp()
  const days = new Map<string, Txn[]>()
  for (const t of rows) days.set(t.date, days.get(t.date) ?? []).get(t.date)!.push(t)
  const nameOf = (date: string) => (date === today ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : formatDay(date, today))
  return [...days].map(([date, those]) => (
    <section key={date} className="day">
      <h2>{nameOf(date)}</h2>
      <ul className="txns">
        {those.map((t) => (
          <TxnRow key={t.id} txn={t} onOpen={() => onOpen(t.id)} />
        ))}
      </ul>
    </section>
  ))
}

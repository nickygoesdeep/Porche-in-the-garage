import { useState } from 'react'
import { needsCheck } from '../../../core/src/activity.js'
import { rowsOfImport } from '../../../core/src/changes.js'
import { formatDay, todayIn } from '../../../core/src/dates.js'
import type { Ledger } from '../../../core/src/types.js'
import type { ImportBatch } from '../../../data/imports.js'
import type { Done } from '../lib/activityView.js'
import { useApp } from '../lib/app.js'
import { count } from '../lib/signed.js'
import { usePanel } from '../lib/usePanel.js'
import { linkTo } from '../lib/useRoute.js'
import { BackLink } from '../ui/BackLink.js'
import { DidDo } from '../ui/EffectList.js'
import { Notices } from '../ui/Notices.js'
import { Panel } from '../ui/Panel.js'
import { Title } from '../ui/Title.js'
import { UndoImport } from './activity/UndoImport.js'

/** Every bank file brought in, newest first, each of which can be undone. */
export function Imports() {
  const { imports } = useApp().data
  const panel = usePanel()
  const [done, setDone] = useState<Done | null>(null)
  const inOrder = imports.toSorted((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  return (
    <div className="column narrow">
      <BackLink to="/activity">Activity</BackLink>
      <div className="title-row">
        <Title>Past imports</Title>
        <a {...linkTo('/activity/import')} className="button outline">
          Import a bank file
        </a>
      </div>
      <Notices />
      <DidDo done={done} />
      {imports.length === 0 && <p className="lead">You haven't imported a bank file yet.</p>}
      {inOrder.length > 0 && (
        <ul className="card asks">
          {inOrder.map((batch) => (
            <ImportRow
              key={batch.id}
              batch={batch}
              panel={panel}
              onUndone={(before) => {
                setDone({ text: 'The import was undone.', before })
                panel.show(null)
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function ImportRow({ batch, panel, onUndone }: { batch: ImportBatch; panel: ReturnType<typeof usePanel<string>>; onUndone: (before: Ledger) => void }) {
  const { data, today, timezone, readOnly } = useApp()
  const { ledger } = data
  const rows = rowsOfImport(ledger, batch.id)
  const toCheck = rows.filter((t) => needsCheck(ledger, t)).length
  const name = ledger.accounts.find((a) => a.id === batch.accountId)?.name ?? 'An account'
  const day = formatDay(todayIn(timezone, new Date(batch.createdAt)), today)
  return (
    <li>
      <div className="row">
        <span>
          <h2>{name}</h2>
          <span className="hint">
            Imported {day}. {count(rows.length, 'transaction')}
            {toCheck > 0 && `, ${toCheck} to check`}.
          </span>
        </span>
        <button {...panel.opener(batch.id)} className="button text" disabled={readOnly} aria-label={`Undo the ${name} import from ${day}`}>
          Undo
        </button>
      </div>
      {panel.open === batch.id && (
        <Panel inset title="Undo this import?">
          <UndoImport batch={batch} onUndone={onUndone} onCancel={() => panel.show(null)} />
        </Panel>
      )}
    </li>
  )
}

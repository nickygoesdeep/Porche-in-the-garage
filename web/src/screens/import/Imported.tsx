import { useState } from 'react'
import { needsCheck } from '../../../../core/src/activity.js'
import { rowsOfImport } from '../../../../core/src/changes.js'
import type { Account, Ledger } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import { count } from '../../lib/signed.js'
import { usePanel } from '../../lib/usePanel.js'
import { linkTo } from '../../lib/useRoute.js'
import { DidDo } from '../../ui/EffectList.js'
import { Panel } from '../../ui/Panel.js'
import { UndoImport } from '../activity/UndoImport.js'

interface Props {
  account: Account
  batchKey: string
  /** The figures from before the import. */
  before: Ledger
  /** Another form is open, with the filled button. */
  quiet: boolean
  onUndone: () => void
}

/** What an import did, and what to do next. The import is found by its key, so a lost reply makes no difference. */
export function Imported({ account, batchKey, before, quiet, onUndone }: Props) {
  const { data, stale, readOnly } = useApp()
  const { ledger, imports } = data
  const panel = usePanel<'undo'>()
  const batch = imports.find((b) => b.key === batchKey)
  // This is first shown once the save is certain and loading has been tried again. Until a load works, the import may
  // only be missing from what this device has; after one, it is gone.
  const [hasLoaded, setLoaded] = useState(stale === null)
  if (stale === null && !hasLoaded) setLoaded(true)
  if (!batch && !hasLoaded) {
    return (
      <Panel title="Your import was saved">
        <p>What it did will show here once your money can be loaded again. There's no need to import the file again.</p>
      </Panel>
    )
  }
  if (!batch) return <p className="lead">That import isn't here any more. It may have been undone on another device.</p>
  const rows = rowsOfImport(ledger, batch.id)
  const toCheck = rows.filter((t) => needsCheck(ledger, t)).length
  return (
    <Panel title={`Imported ${count(rows.length, 'transaction')}`}>
      <DidDo done={{ text: `They're in ${account.name}.`, before }} />
      {toCheck > 0 ? <p>{count(toCheck, 'needs', 'need')} a look, to give {toCheck === 1 ? 'it a job' : 'them jobs'}.</p> : <p>None of them needs a job.</p>}
      <div className="actions">
        {toCheck > 0 && (
          <a {...linkTo('/activity/check')} className={quiet || panel.open === 'undo' ? 'button outline' : 'button'}>
            Give jobs
          </a>
        )}
        <a {...linkTo('/activity')} className="button outline">
          See all activity
        </a>
        <button {...panel.opener('undo')} className="button text" disabled={readOnly}>
          Undo
        </button>
      </div>
      {panel.open === 'undo' && (
        <Panel inset title="Undo this import?">
          <UndoImport batch={batch} quiet={quiet} onUndone={onUndone} onCancel={() => panel.show(null)} />
        </Panel>
      )}
    </Panel>
  )
}

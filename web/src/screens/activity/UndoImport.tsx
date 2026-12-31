import { withoutImport, rowsOfImport } from '../../../../core/src/changes.js'
import type { Ledger } from '../../../../core/src/types.js'
import type { ImportBatch } from '../../../../data/imports.js'
import { undoImport } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { count } from '../../lib/signed.js'
import { useSave } from '../../lib/useSave.js'
import { WillDo } from '../../ui/EffectList.js'
import { Form } from '../../ui/Form.js'

/** Asks before undoing an import, and says what has been done with its rows since. */
export function UndoImport({ batch, quiet, onUndone, onCancel }: { batch: ImportBatch; quiet?: boolean; onUndone: (before: Ledger) => void; onCancel: () => void }) {
  const { db, data } = useApp()
  const { ledger } = data
  const save = useSave()
  const rows = rowsOfImport(ledger, batch.id)
  const withJobs = rows.filter((t) => t.transferId === null && t.splits.some((s) => s.jobId !== null)).length
  const transfers = rows.filter((t) => t.transferId !== null).length
  return (
    <Form
      save={save}
      submit="Undo this import"
      quiet={quiet}
      onSubmit={() => void save.run({ set: () => undoImport(db, batch.id, rows) }).then((saved) => saved && onUndone(ledger))}
      actions={
        <button type="button" className="button text" onClick={onCancel}>
          Keep it
        </button>
      }
    >
      <p>
        {rows.length === 0 ? 'Nothing from it is left, so only the record of it goes.' : `This deletes the ${count(rows.length, 'transaction')} it added. Anything you added by hand stays.`}
      </p>
      {withJobs > 0 && (
        <p>
          {count(withJobs, 'has a job', 'have jobs')}. The money goes back to {withJobs === 1 ? 'that job' : 'those jobs'}, and what you chose for {withJobs === 1 ? 'it' : 'them'} is lost.
        </p>
      )}
      {transfers > 0 && (
        <p>{count(transfers, 'is half of a transfer', 'are halves of transfers')}. The other side stays, as an ordinary transaction to check.</p>
      )}
      <WillDo after={withoutImport(ledger, batch.id)} />
    </Form>
  )
}

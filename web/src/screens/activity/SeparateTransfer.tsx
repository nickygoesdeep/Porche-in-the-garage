import type { Ledger, Txn } from '../../../../core/src/types.js'
import { removeTransfer } from '../../../../data/writes.js'
import { transferDismissal } from '../../../../core/src/review.js'
import { dismiss } from '../../../../data/suggestions.js'
import { useApp } from '../../lib/app.js'
import { useSave } from '../../lib/useSave.js'
import { Form } from '../../ui/Form.js'

/** Turns a transfer back into two rows. The pair isn't suggested again, because the person has just said no to it. */
export function SeparateTransfer({ pair, onSaved, onCancel }: { pair: [Txn, Txn]; onSaved: (before: Ledger) => void; onCancel: () => void }) {
  const { db, data } = useApp()
  const save = useSave()
  const [out, back] = pair
  const steps = [
    { set: () => dismiss(db, transferDismissal(out.id, back.id)) },
    { set: () => removeTransfer(db, out.transferId!, { keepRows: true, seen: pair }) },
  ]
  return (
    <Form
      save={save}
      submit="Separate them"
      onSubmit={() => void save.run(...steps).then((saved) => saved && onSaved(data.ledger))}
      actions={
        <button type="button" className="button text" onClick={onCancel}>
          Cancel
        </button>
      }
    >
      <p>Both stay, as two transactions of their own. The money out will need a job, and the money in will count as new money.</p>
    </Form>
  )
}

import { withoutTxns } from '../../../../core/src/changes.js'
import { formatCents } from '../../../../core/src/money.js'
import type { Ledger, Txn } from '../../../../core/src/types.js'
import { deleteTxn, removeTransfer } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { useSave } from '../../lib/useSave.js'
import { WillDo } from '../../ui/EffectList.js'
import { Form } from '../../ui/Form.js'

interface Props {
  txn: Txn
  /** Both rows, when it is a transfer: money out, then money in. */
  pair: [Txn, Txn] | null
  onDeleted: (before: Ledger) => void
  onCancel: () => void
}

/** Asks before deleting, and says what goes with it. */
export function DeleteTxn({ txn, pair, onDeleted, onCancel }: Props) {
  const { db, data } = useApp()
  const { ledger } = data
  const save = useSave()
  const rows = pair ?? [txn]
  const nameOf = (id: string) => ledger.accounts.find((a) => a.id === id)?.name ?? 'an account'
  const isImported = rows.some((t) => t.importBatchId !== null)
  const change = () => (pair ? removeTransfer(db, pair[0].transferId!, { keepRows: false, seen: pair }) : deleteTxn(db, txn))
  return (
    <Form
      save={save}
      submit={pair ? 'Delete both sides' : 'Delete it'}
      onSubmit={() => void save.run({ set: change }).then((saved) => saved && onDeleted(ledger))}
      actions={
        <button type="button" className="button text" onClick={onCancel}>
          Keep it
        </button>
      }
    >
      <p>
        {pair
          ? `Both sides go: ${formatCents(-pair[0].amount)} out of ${nameOf(pair[0].accountId)}, and the same into ${nameOf(pair[1].accountId)}.`
          : 'This takes it out of your balance and its jobs for good.'}
      </p>
      {isImported && <p className="hint">It came from a bank file. If you import a file with it again, it will come back as new.</p>}
      <WillDo after={withoutTxns(ledger, rows.map((t) => t.id))} />
    </Form>
  )
}

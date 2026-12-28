import { useState } from 'react'
import type { Ledger } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import { RadioField } from '../../ui/fields.js'
import { TransferForm } from '../../ui/TransferForm.js'
import { TxnForm } from '../../ui/TxnForm.js'

type What = 'out' | 'in' | 'move'

interface Props {
  accountId?: string
  onSaved: (before: Ledger) => void
  onCancel: () => void
}

/** Adds something by hand: a purchase, money in, or a move between the person's own accounts. */
export function AddTxn({ accountId, onSaved, onCancel }: Props) {
  const { ledger } = useApp().data
  const [what, setWhat] = useState<What>('out')
  const canMove = ledger.accounts.filter((a) => !a.archived).length > 1
  const common = { onSaved, onCancel }
  return (
    <>
      <RadioField
        legend="What happened?"
        options={[
          { value: 'out', label: 'I paid for something' },
          { value: 'in', label: 'Money came in' },
          ...(canMove ? [{ value: 'move' as const, label: 'I moved money between my accounts', hint: 'Card and loan payments too.' }] : []),
        ]}
        value={what}
        onChange={setWhat}
      />
      {what === 'move' ? (
        <TransferForm {...common} />
      ) : (
        <TxnForm key={what} direction={what} {...(accountId && { accountId })} {...common} />
      )}
    </>
  )
}

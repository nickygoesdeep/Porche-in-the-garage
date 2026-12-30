import { toConfirm } from '../../../../core/src/checkin.js'
import { daysBetween, formatDay } from '../../../../core/src/dates.js'
import { accountBalance } from '../../../../core/src/ledger.js'
import type { Account, Cents } from '../../../../core/src/types.js'
import { savedBalance } from '../../lib/accountFields.js'
import { useApp } from '../../lib/app.js'
import { usePanel } from '../../lib/usePanel.js'
import { useSaid } from '../../lib/useSaid.js'
import { linkTo } from '../../lib/useRoute.js'
import { AccountSummary } from '../../ui/AccountSummary.js'
import { BalanceForm } from '../../ui/BalanceForm.js'
import { CheckField } from '../../ui/fields.js'
import { Notices } from '../../ui/Notices.js'
import { Panel } from '../../ui/Panel.js'
import { Said } from '../../ui/Said.js'
import { Title } from '../../ui/Title.js'
import { AddTxn } from '../activity/AddTxn.js'
import { StepActions, type Nav } from './StepActions.js'

const LONG_AWAY_DAYS = 14

interface Props {
  nav: Nav
  matched: Record<string, Cents>
  onMatched: (matched: Record<string, Cents>) => void
  /** They are going elsewhere to add what's new, and will want to come back to here. */
  onLeave: () => void
}

/** Adding what's new, then comparing each everyday balance with the bank's. */
export function CatchUpStep({ nav, matched, onMatched, onLeave }: Props) {
  const { data, today, readOnly } = useApp()
  const { ledger, checkins } = data
  const panel = usePanel<string>()
  const { said, say, clear } = useSaid()
  const last = checkins.flatMap((c) => c.finishedOn ?? []).toSorted().at(-1)
  const isLongAway = last !== undefined && daysBetween(last, today) >= LONG_AWAY_DAYS
  const accounts = toConfirm(ledger)

  const opener = (name: string) => {
    const { onClick, ...props } = panel.opener(name)
    return { ...props, disabled: readOnly, onClick: () => (clear(), onClick()) }
  }
  const importLink = linkTo('/activity/import')
  const done = (words: string) => () => {
    say(words)
    panel.show(null)
  }

  return (
    <>
      <Title>Catch up with your bank</Title>
      {isLongAway && <p>Good to see you. This one check-in covers everything since {formatDay(last, today)}.</p>}
      <p className="lead">Add anything new first. Then see whether each balance matches what your bank says.</p>
      <Notices />
      <div className="even">
        <a {...importLink} onClick={(event) => (onLeave(), importLink.onClick(event))} className="button outline">
          Import a bank file
        </a>
        <button {...opener('add')} className="button outline">
          Add a transaction
        </button>
      </div>
      <Said said={said} />
      {panel.open === 'add' && (
        <Panel title="Add a transaction">
          <AddTxn onSaved={done('Added.')} onCancel={() => panel.show(null)} />
        </Panel>
      )}
      {accounts.length > 0 && (
        <ul className="card rows stacked">
          {accounts.map((account) => (
            <li key={account.id}>
              <AccountSummary account={account} />
              <Compare
                account={account}
                isMatched={matched[account.id] === accountBalance(ledger, account.id)}
                onMatched={(is) => {
                  const { [account.id]: _, ...others } = matched
                  onMatched(is ? { ...others, [account.id]: accountBalance(ledger, account.id) } : others)
                }}
                opener={opener(account.id)}
              />
              {panel.open === account.id && (
                <Panel inset title={`Correct ${account.name}`}>
                  <p className="hint">If something is missing, adding it is better than correcting the balance: then it can have a job.</p>
                  <BalanceForm
                    account={account}
                    onSaved={(balance) => {
                      onMatched({ ...matched, [account.id]: balance })
                      done(savedBalance(account, balance))()
                    }}
                    actions={
                      <button type="button" className="button text" onClick={() => panel.show(null)}>
                        Cancel
                      </button>
                    }
                  />
                </Panel>
              )}
            </li>
          ))}
        </ul>
      )}
      {accounts.length === 0 && <p>You have no everyday accounts to compare.</p>}
      <StepActions nav={nav} quiet={panel.open === 'add'} />
    </>
  )
}

interface CompareProps {
  account: Account
  isMatched: boolean
  onMatched: (is: boolean) => void
  opener: { id: string; 'aria-expanded': boolean; disabled: boolean; onClick: () => void }
}

/** Saying that a balance is right, or that it isn't. A tick is for the balance it was put beside, so a new one clears it. */
const Compare = ({ account, isMatched, onMatched, opener }: CompareProps) => (
  <div className="row">
    <CheckField label="Matches my bank" name={`${account.name} matches my bank`} checked={isMatched} onChange={onMatched} />
    <button {...opener} className="button text" aria-label={`It's different: ${account.name}`}>
      It's different
    </button>
  </div>
)

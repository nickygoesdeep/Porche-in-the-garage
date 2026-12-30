import { Fragment, useState } from 'react'
import { lineAt } from '../../../../core/src/csv.js'
import { useApp } from '../../lib/app.js'
import type { PanelState } from '../../lib/usePanel.js'
import { Icon } from '../../ui/Icon.js'
import { Panel } from '../../ui/Panel.js'
import { AddTxn } from '../activity/AddTxn.js'
import { LIST_STEP } from './RowChoices.js'

interface Props {
  errors: { line: number; reason: string }[]
  text: string
  accountId: string
  panel: PanelState<string>
  /** The lines they have added by hand since. */
  added: Set<number>
  onAdded: (line: number) => void
}

/** What the panel of a line is called. */
export const lineName = (line: number) => `line-${line}`

/** Rows that couldn't be read, each with why, and a way to add it by hand. */
export function RefusedRows({ errors, text, accountId, panel, added, onAdded }: Props) {
  const { readOnly } = useApp()
  const [shown, setShown] = useState(LIST_STEP)
  if (errors.length === 0) return null
  return (
    <section className="card" aria-labelledby="refused">
      <h2 id="refused">Couldn't be read ({errors.length.toLocaleString('en-US')})</h2>
      <p className="hint">These won't be imported. If one is a real transaction, you can add it by hand.</p>
      <ul className="txns">
        {errors.slice(0, shown).map(({ line, reason }) => {
          const name = lineName(line)
          return (
            <li key={line} className="refused">
              <p>
                <strong>Line {line}:</strong> {reason}.
              </p>
              {/* It may go on to the next line after a comma, so that no word is cut. */}
              <code>
                {lineAt(text, line)
                  .split(',')
                  .map((part, i) => (
                    <Fragment key={i}>
                      {i > 0 && (
                        <>
                          ,<wbr />
                        </>
                      )}
                      {part}
                    </Fragment>
                  ))}
              </code>
              {added.has(line) ? (
                <p className="words good">
                  <Icon name="check" />
                  <span>Added by hand.</span>
                </p>
              ) : (
                <button type="button" {...panel.opener(name)} className="button text" disabled={readOnly} aria-label={`Add it by hand: line ${line}`}>
                  Add it by hand
                </button>
              )}
              {panel.open === name && (
                <Panel inset title={`Line ${line}, by hand`}>
                  <AddTxn accountId={accountId} onSaved={() => (onAdded(line), panel.show(null))} onCancel={() => panel.show(null)} />
                </Panel>
              )}
            </li>
          )
        })}
      </ul>
      {errors.length > shown && (
        <button type="button" className="button text" onClick={() => setShown(shown + LIST_STEP)}>
          Show more
        </button>
      )}
    </section>
  )
}

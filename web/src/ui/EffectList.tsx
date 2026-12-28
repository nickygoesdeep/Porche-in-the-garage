import { effects } from '../../../core/src/changes.js'
import type { Ledger } from '../../../core/src/types.js'
import type { ReactNode } from 'react'
import type { Done } from '../lib/activityView.js'
import { useApp } from '../lib/app.js'
import { effectWords, type EffectLine } from '../lib/effectWords.js'
import { linkTo } from '../lib/useRoute.js'
import { Icon } from './Icon.js'

const Line = ({ line, children }: { line: EffectLine; children?: ReactNode }) => (
  <li className={line.tone === 'warning' ? 'warning' : 'effect'}>
    <Icon name={line.tone === 'warning' ? 'warning' : 'jobs'} />
    <span>
      {line.text} {children}
    </span>
  </li>
)

/** What a change will do to other things, before it is saved. Nothing when it does nothing else. */
export function WillDo({ after }: { after: Ledger }) {
  const { data, today } = useApp()
  const lines = effectWords(after, effects(data.ledger, after), today, 'will')
  return (
    <div aria-live="polite">
      {lines.length > 0 && (
        <ul className="effects">
          {lines.map((line) => (
            <Line key={line.text} line={line} />
          ))}
        </ul>
      )}
    </div>
  )
}

/** What was just saved, and what it did elsewhere. Always there, so that a change in it is read out. */
export function DidDo({ done }: { done: Done | null }) {
  const { data, today } = useApp()
  const lines = done ? effectWords(data.ledger, effects(done.before, data.ledger), today, 'did') : []
  return (
    <div role="status">
      {done && (
        <div className="card">
          <p className="words good">
            <Icon name="check" />
            <span>{done.text}</span>
          </p>
          {lines.length > 0 && (
            <ul className="effects">
              {lines.map((line) => (
                <Line key={line.text} line={line}>
                  {line.cover ? <a {...linkTo(`/jobs/${line.jobId}`)}>Cover it</a> : <a {...linkTo(`/jobs/${line.jobId}`)}>See it</a>}
                </Line>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

import { effects } from '../../../core/src/changes.js'
import { summary } from '../../../core/src/ledger.js'
import { missingWords } from '../../../core/src/suggest.js'
import type { Ledger } from '../../../core/src/types.js'
import type { ReactNode } from 'react'
import type { Done } from '../lib/activityView.js'
import { useApp } from '../lib/app.js'
import { effectWords, type EffectLine } from '../lib/effectWords.js'
import { linkTo } from '../lib/useRoute.js'
import { Icon } from './Icon.js'

const Line = ({ line, children }: { line: Pick<EffectLine, 'tone' | 'text'>; children?: ReactNode }) => (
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
export function DidDo({ done, isUndo = false }: { done: Done | null; isUndo?: boolean }) {
  const { data, today } = useApp()
  /** Undoing one can take money that jobs already hold. */
  const isTooMuch = isUndo && summary(data.ledger).noJobYet < 0
  const lines = done ? effectWords(data.ledger, effects(done.before, data.ledger), today, 'did') : []
  const hasMore = lines.length > 0 || isTooMuch
  return (
    <div role="status">
      {done && (
        <div className={hasMore ? 'card' : 'did'}>
          <p className="words good">
            <Icon name="check" />
            <span>{done.text}</span>
          </p>
          {hasMore && (
            <ul className="effects">
              {isTooMuch && <Line line={{ tone: 'warning', text: `${missingWords(data.ledger)}.` }} />}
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

import type { Writer } from '../lib/useWriter.js'
import { Icon } from './Icon.js'

/** Says when it isn't known whether something was saved, and passes on news of saves whose form has gone. */
export function SaveNotice({ writer: { unconfirmed, news, checkAgain, dismiss } }: { writer: Writer }) {
  return (
    <>
      {unconfirmed && (
        <div className="notice">
          <Icon name="warning" />
          <p>We couldn't confirm that was saved. You can look, but not change your money here until we know.</p>
          <button className="button outline" disabled={unconfirmed === 'checking'} onClick={checkAgain}>
            Check again
          </button>
        </div>
      )}
      {news.map(({ id, isGood, text }) => (
        <div key={id} className="notice">
          <Icon name={isGood ? 'check' : 'warning'} />
          <p>{text}</p>
          <button className="button text" onClick={() => dismiss(id)}>
            Dismiss
          </button>
        </div>
      ))}
    </>
  )
}

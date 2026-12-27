import type { Writer } from '../lib/useWriter.js'
import { Icon } from './Icon.js'

/** Says when it isn't known whether something was saved, and later what became of it. The form may be long gone. */
export function SaveNotice({ writer: { unconfirmed, settled, checkAgain } }: { writer: Writer }) {
  if (unconfirmed) {
    return (
      <div className="notice">
        <Icon name="warning" />
        <p>We couldn't confirm that was saved. You can look, but not change anything until we know.</p>
        <button className="button outline" disabled={unconfirmed === 'checking'} onClick={checkAgain}>
          Check again
        </button>
      </div>
    )
  }
  if (!settled) return null
  return (
    <div className="notice">
      <Icon name={settled === 'saved' ? 'check' : 'warning'} />
      <p>{settled === 'saved' ? 'We checked: your last change was saved.' : "We checked: your last change wasn't saved. You can make it again."}</p>
    </div>
  )
}

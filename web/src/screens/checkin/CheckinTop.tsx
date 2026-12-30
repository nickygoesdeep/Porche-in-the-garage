import { linkTo } from '../../lib/useRoute.js'
import { Icon } from '../../ui/Icon.js'
import { Progress } from '../../ui/Progress.js'

/** How far along it is, and the way out. Leaving keeps the place. */
export function CheckinTop({ step, of }: { step?: number; of?: number }) {
  return (
    <div className="setup-top">
      {step && of ? (
        <Progress step={step} of={of} />
      ) : (
        <div className="progress" />
      )}
      <a {...linkTo('/')} className="icon-link" aria-label="Close the check-in">
        <Icon name="close" />
      </a>
    </div>
  )
}

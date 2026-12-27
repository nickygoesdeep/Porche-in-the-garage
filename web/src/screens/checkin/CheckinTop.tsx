import type { ReactNode } from 'react'
import { linkTo } from '../../lib/useRoute.js'
import { Icon } from '../../ui/Icon.js'

/** How far along it is, the way out, and anything the app has to say. Leaving keeps the place. */
export function CheckinTop({ step, of, notice }: { step?: number; of?: number; notice: ReactNode }) {
  return (
    <>
      <div className="setup-top">
        {step && of ? (
          <>
            <p className="unseen">
              Step {step} of {of}
            </p>
            <div className="progress" aria-hidden="true">
              {Array.from({ length: of }, (_, i) => (
                <span key={i} className={i < step ? 'done' : undefined} />
              ))}
            </div>
          </>
        ) : (
          <div className="progress" />
        )}
        <a {...linkTo('/')} className="icon-link" aria-label="Close the check-in">
          <Icon name="close" />
        </a>
      </div>
      {notice}
    </>
  )
}

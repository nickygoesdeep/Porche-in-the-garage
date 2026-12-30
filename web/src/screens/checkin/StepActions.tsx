import { useApp } from '../../lib/app.js'
import type { Save } from '../../lib/useSave.js'
import { SaveError } from '../../ui/Form.js'

/** What every step can do besides its own work. `onNext` finishes the check-in on the last one. */
export interface Nav {
  isLast: boolean
  onNext: () => void
  /** Null on the first step. */
  onBack: (() => void) | null
  /** The save that finishes it. */
  save: Save
}

export const FINISH = 'Finish check-in'

export const BackButton = ({ nav }: { nav: Nav }) =>
  nav.onBack && (
    <button type="button" className="button text" onClick={nav.onBack}>
      Back
    </button>
  )

interface Props {
  nav: Nav
  /** What is being left for later, when something is. */
  leave?: string | undefined
  /** The step's own work has the filled button now. */
  quiet?: boolean
}

/** The way on, at the end of the page. */
export function StepActions({ nav, leave, quiet }: Props) {
  const { readOnly } = useApp()
  const { isLast, save } = nav
  return (
    <>
      {isLast && <SaveError save={save} />}
      <div className="actions end">
        <button type="button" className={(leave && !isLast) || quiet ? 'button outline' : 'button'} disabled={isLast && (readOnly || save.busy)} onClick={nav.onNext}>
          {!isLast ? (leave ?? 'Continue') : save.busy && !save.error ? 'Saving...' : FINISH}
        </button>
        <BackButton nav={nav} />
      </div>
    </>
  )
}

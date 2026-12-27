import { useState, type ReactNode } from 'react'
import { useApp } from '../lib/app.js'
import { useTitleFocus } from '../lib/useTitleFocus.js'
import { linkTo } from '../lib/useRoute.js'
import { Icon } from '../ui/Icon.js'
import { SignOutButton } from '../ui/SignOutButton.js'
import { AccountsStep } from './setup/AccountsStep.js'
import { DayStep } from './setup/DayStep.js'
import { GiveJobsStep } from './setup/GiveJobsStep.js'
import { JobsStep } from './setup/JobsStep.js'

export interface StepProps {
  onNext: () => void
  onBack: () => void
}

const STEPS = [AccountsStep, JobsStep, GiveJobsStep, DayStep]

/**
 * The first visit. Everything is saved as it is entered, and where to pick up again is worked out from
 * what is there, so leaving part way loses nothing and coming back repeats nothing.
 */
export function Setup({ notice }: { notice: ReactNode }) {
  const { db, data } = useApp()
  const { ledger } = data
  const [step, setStep] = useState(() => (ledger.jobs.length > 0 ? 2 : 0))
  useTitleFocus(step)
  const Step = STEPS[step]!
  return (
    <main className="page setup">
      <div className="setup-top">
        <p className="unseen">
          Step {step + 1} of {STEPS.length}
        </p>
        <div className="progress" aria-hidden="true">
          {STEPS.map((_, i) => (
            <span key={i} className={i <= step ? 'done' : undefined} />
          ))}
        </div>
        <a {...linkTo('/settings')} className="icon-link" aria-label="Settings">
          <Icon name="settings" />
        </a>
        <SignOutButton db={db} quiet />
      </div>
      {notice}
      <Step onNext={() => setStep(step + 1)} onBack={() => setStep(step - 1)} />
    </main>
  )
}

import { useCallback, type ReactNode } from 'react'
import { useApp } from '../lib/app.js'
import { noSetupDraft, useSetupStep, type SetupDraft, type SetupKept } from '../lib/setupPlace.js'
import { useTitleFocus } from '../lib/useTitleFocus.js'
import { linkTo } from '../lib/useRoute.js'
import { Icon } from '../ui/Icon.js'
import { Progress } from '../ui/Progress.js'
import { SignOutButton } from '../ui/SignOutButton.js'
import { AccountsStep } from './setup/AccountsStep.js'
import { DayStep } from './setup/DayStep.js'
import { GiveJobsStep } from './setup/GiveJobsStep.js'
import { JobsStep } from './setup/JobsStep.js'

type DraftChange = Partial<SetupDraft> | ((now: SetupDraft) => Partial<SetupDraft>)

export interface StepProps {
  onNext: () => void
  onBack: () => void
  draft: SetupDraft
  onDraft: (change: DraftChange) => void
}

const STEPS = [AccountsStep, JobsStep, GiveJobsStep, DayStep]

/**
 * The first visit. Accounts and jobs are saved as they are added. The step, and what is picked or typed for jobs but not
 * saved yet, are kept in this tab. Without those, such as on another device, where to pick up again is worked out from
 * what is there, so coming back repeats nothing.
 */
export function Setup({ notice, kept: [kept, keep] }: { notice: ReactNode; kept: SetupKept }) {
  const { db, data } = useApp()
  const { ledger } = data
  const first = kept ? kept.step : ledger.jobs.length > 0 ? 2 : 0
  const onDraft = useCallback(
    (change: DraftChange) =>
      keep((kept) => {
        const now = kept ?? noSetupDraft(0)
        return { ...now, ...(typeof change === 'function' ? change(now) : change) }
      }),
    [keep],
  )
  // Their only account can be removed after going back, and the browser's Forward would still pass this step.
  const last = ledger.accounts.length > 0 ? STEPS.length - 1 : 0
  const { step, next, back } = useSetupStep(first, last, useCallback((at: number) => onDraft({ step: at }), [onDraft]))
  useTitleFocus(step)
  const Step = STEPS[step]!
  return (
    <main className="page setup">
      <div className="setup-top">
        <Progress step={step + 1} of={STEPS.length} />
        <a {...linkTo('/settings')} className="icon-link" aria-label="Settings">
          <Icon name="settings" />
        </a>
        <SignOutButton db={db} quiet />
      </div>
      {notice}
      <Step onNext={next} onBack={back} draft={kept ?? noSetupDraft(step)} onDraft={onDraft} />
    </main>
  )
}

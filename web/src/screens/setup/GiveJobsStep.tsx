import { summary } from '../../../../core/src/ledger.js'
import { formatCents } from '../../../../core/src/money.js'
import { useApp } from '../../lib/app.js'
import { GiveMoney } from '../../ui/GiveMoney.js'
import { Notices } from '../../ui/Notices.js'
import { Title } from '../../ui/Title.js'
import type { StepProps } from '../Setup.js'

export function GiveJobsStep({ onNext, onBack }: StepProps) {
  const { noJobYet } = summary(useApp().data.ledger)
  return (
    <>
      <Title>Give your money jobs</Title>
      <Notices />
      <GiveMoney noJobs={<p>You don't have any jobs yet. Go back to pick one, or leave this for later.</p>} />
      <div className="actions end">
        <button className={noJobYet === 0 ? 'button' : 'button outline'} onClick={onNext}>
          {noJobYet === 0 ? 'Continue' : noJobYet > 0 ? `Leave ${formatCents(noJobYet)} for later` : 'Sort this out later'}
        </button>
        <button className="button text" onClick={onBack}>
          Back
        </button>
      </div>
    </>
  )
}

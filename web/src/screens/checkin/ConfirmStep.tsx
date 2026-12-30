import { useToCheck } from '../../lib/useToCheck.js'
import { count } from '../../lib/signed.js'
import { Notices } from '../../ui/Notices.js'
import { Title } from '../../ui/Title.js'
import { ToCheck } from '../check/ToCheck.js'
import { StepActions, type Nav } from './StepActions.js'

export function ConfirmStep({ nav }: { nav: Nav }) {
  const { total } = useToCheck()
  return (
    <>
      <Title>Things to check</Title>
      <Notices />
      <ToCheck />
      <StepActions nav={nav} leave={total > 0 ? `Leave ${count(total, 'thing')} for later` : undefined} />
    </>
  )
}

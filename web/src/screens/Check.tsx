import { BackLink } from '../ui/BackLink.js'
import { Notices } from '../ui/Notices.js'
import { Title } from '../ui/Title.js'
import { ToCheck } from './check/ToCheck.js'

export const Check = () => (
  <div className="column narrow">
    <BackLink to="/activity">Activity</BackLink>
    <Title>Things to check</Title>
    <Notices />
    <ToCheck />
  </div>
)

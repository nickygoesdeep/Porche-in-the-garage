import { APP_NAME } from '../../../core/src/config.js'
import { BackLink } from './BackLink.js'
import { Notices } from './Notices.js'
import { Problem } from './Problem.js'
import { Title } from './Title.js'

/** Shown when the code for a screen couldn't be fetched: no connection, or the app has been updated since it was opened. */
export const PartMissing = () => (
  <div className="column narrow">
    <BackLink to="/activity">Activity</BackLink>
    <Title>This screen couldn't be opened</Title>
    <Notices />
    <div className="card">
      <Problem>
        There may be no connection, or {APP_NAME} may have been updated since you opened it. Check your connection, then try again to get the latest version.
      </Problem>
      <button className="button" onClick={() => window.location.reload()}>
        Try again
      </button>
    </div>
  </div>
)

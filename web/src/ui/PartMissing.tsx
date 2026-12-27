import { BackLink } from './BackLink.js'
import { Icon } from './Icon.js'
import { Title } from './Title.js'

/** Shown when the code for a screen couldn't be fetched: no connection, or the app has been updated since it was opened. */
export const PartMissing = () => (
  <>
    <BackLink to="/activity">Activity</BackLink>
    <Title>This screen couldn't be opened</Title>
    <p role="alert" className="warning">
      <Icon name="warning" />
      <span>It needs a connection the first time. Nothing has been changed or lost.</span>
    </p>
    <button className="button" onClick={() => window.location.reload()}>
      Try again
    </button>
  </>
)

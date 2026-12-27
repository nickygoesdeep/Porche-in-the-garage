import { CheckinDay } from '../ui/CheckinDay.js'
import { CheckinReminder } from '../ui/CheckinReminder.js'
import { SignOutButton } from '../ui/SignOutButton.js'
import { Title } from '../ui/Title.js'

export const Settings = () => (
  <>
    <Title>Settings</Title>
    <section className="card" aria-labelledby="check-in-day">
      <h2 id="check-in-day">Your check-in day</h2>
      <CheckinDay />
      <CheckinReminder />
    </section>
    <section className="card">
      <p>Signing out also deletes the copy of your money kept on this device for reading offline.</p>
      <SignOutButton />
    </section>
    <p className="lead">The other settings are not built yet.</p>
  </>
)

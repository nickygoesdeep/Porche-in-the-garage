import { SignOutButton } from '../ui/SignOutButton.js'
import { Title } from '../ui/Title.js'

export const Settings = () => (
  <>
    <Title>Settings</Title>
    <section className="card">
      <p>Signing out also deletes the copy of your money kept on this device for reading offline.</p>
      <SignOutButton />
    </section>
    <p className="lead">The other settings are not built yet.</p>
  </>
)

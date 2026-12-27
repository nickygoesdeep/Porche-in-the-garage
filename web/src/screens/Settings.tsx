import { useApp } from '../lib/app.js'
import { linkTo } from '../lib/useRoute.js'
import { CheckinDay } from '../ui/CheckinDay.js'
import { CheckinReminder } from '../ui/CheckinReminder.js'
import { LegalLinks } from '../ui/LegalLinks.js'
import { SignOutButton } from '../ui/SignOutButton.js'
import { Title } from '../ui/Title.js'
import { ConnectedAis } from './settings/ConnectedAis.js'
import { ExportMoney } from './settings/ExportMoney.js'

export function Settings() {
  const { isSetUp } = useApp()
  return (
    <>
      <Title>Settings</Title>
      {isSetUp && (
        <section className="card" aria-labelledby="check-in-day">
          <h2 id="check-in-day">Your check-in day</h2>
          <CheckinDay />
          <CheckinReminder />
        </section>
      )}
      <ConnectedAis />
      <section className="card" aria-labelledby="your-data">
        <h2 id="your-data">Your data</h2>
        <ExportMoney />
      </section>
      <section className="card" aria-labelledby="account">
        <h2 id="account">Your account</h2>
        <p>Signing out also deletes the copy of your money kept on this device for reading offline.</p>
        <div className="actions">
          <SignOutButton />
          <a {...linkTo('/settings/delete-account')} className="button text">
            Delete your account
          </a>
        </div>
      </section>
      <LegalLinks />
    </>
  )
}

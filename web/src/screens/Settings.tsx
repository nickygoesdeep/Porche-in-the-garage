import { useState, type ReactNode } from 'react'
import type { AccountTools } from '../lib/accountTools.js'
import { useApp } from '../lib/app.js'
import { linkTo } from '../lib/useRoute.js'
import { CheckinDay } from '../ui/CheckinDay.js'
import { CheckinReminder } from '../ui/CheckinReminder.js'
import { LegalLinks } from '../ui/LegalLinks.js'
import { Notices } from '../ui/Notices.js'
import { SignOutButton } from '../ui/SignOutButton.js'
import { TimezoneForm } from '../ui/TimezoneForm.js'
import { Title } from '../ui/Title.js'
import { ConnectedAis } from './settings/ConnectedAis.js'
import { ExportMoney } from './settings/ExportMoney.js'

export function Settings({ tools }: { tools: AccountTools }) {
  const { data, isSetUp } = useApp()
  // Before setup is finished there is no page to look them over on.
  const ais = <ConnectedAis tools={tools} loadedAt={data.loadedAt} waiting={isSetUp ? (data.suggestions?.length ?? 0) : 0} />
  return (
    <>
      <Title>Settings</Title>
      <Notices />
      {isSetUp ? (
        <div className="columns settings">
          <div className="column">
            {ais}
            <YourData tools={tools} />
          </div>
          <div className="column">
            <section className="card" aria-labelledby="check-in-day">
              <h2 id="check-in-day">Your check-in day</h2>
              <div className="near">
                <CheckinDay />
                <CheckinReminder />
              </div>
            </section>
            <section className="card" aria-labelledby="timezone">
              <h2 id="timezone">Your timezone</h2>
              <TimezoneForm />
            </section>
            <Leaving tools={tools} />
            <LegalLinks />
          </div>
        </div>
      ) : (
        <div className="column settings">
          {ais}
          <YourData tools={tools} />
          <Leaving tools={tools} />
          <LegalLinks />
        </div>
      )}
    </>
  )
}

/** In place of Settings when the money couldn't be loaded. Nothing here shows or guesses at any of it. */
export function AccountOnly({ tools, problem }: { tools: AccountTools; problem: (quiet: boolean) => ReactNode }) {
  const [isFormOpen, setFormOpen] = useState(false)
  return (
    <>
      <Title>Your account</Title>
      <Notices />
      <div className="column settings">
        {problem(isFormOpen)}
        <ConnectedAis tools={tools} loadedAt={null} waiting={0} onForm={setFormOpen} />
        <YourData tools={tools} />
        <Leaving tools={tools} />
        <LegalLinks />
      </div>
    </>
  )
}

const YourData = ({ tools }: { tools: AccountTools }) => (
  <section className="card" aria-labelledby="your-data">
    <h2 id="your-data">Your data</h2>
    <ExportMoney tools={tools} />
  </section>
)

const Leaving = ({ tools }: { tools: AccountTools }) => (
  <section className="card" aria-labelledby="account">
    <h2 id="account">Leaving</h2>
    <p>Signing out also deletes the copy of your money kept on this device for reading offline.</p>
    <div className="actions">
      <SignOutButton db={tools.db} />
      <a {...linkTo('/settings/delete-account')} className="button text">
        Delete your account
      </a>
    </div>
  </section>
)

import type { SupabaseClient } from '@supabase/supabase-js'
import { lazy, Suspense, useMemo, useState } from 'react'
import { startOfActivity } from './lib/activityView.js'
import { AppContext, type App as AppValue } from './lib/app.js'
import { supabase } from './lib/supabase.js'
import { useLedger } from './lib/useLedger.js'
import { usePlaceKeeper } from './lib/usePlaceKeeper.js'
import { goTo, jobIdIn, txnIdIn, useRoute } from './lib/useRoute.js'
import { forgetEverything, useSession } from './lib/useSession.js'
import { FocusTitle, useTitleFocus } from './lib/useTitleFocus.js'
import { useToday } from './lib/useToday.js'
import { useWriter } from './lib/useWriter.js'
import { Accounts } from './screens/Accounts.js'
import { Activity } from './screens/Activity.js'
import { AiLog } from './screens/AiLog.js'
import { Check } from './screens/Check.js'
import { CheckIn } from './screens/CheckIn.js'
import { DeleteAccount } from './screens/DeleteAccount.js'
import { Give } from './screens/Give.js'
import { Home } from './screens/Home.js'
import { JobPage } from './screens/JobPage.js'
import { Imports } from './screens/Imports.js'
import { Jobs } from './screens/Jobs.js'
import { Landing, type Deleted } from './screens/Landing.js'
import { Rules } from './screens/Rules.js'
import { Settings } from './screens/Settings.js'
import { Setup } from './screens/Setup.js'
import { TxnPage } from './screens/TxnPage.js'
import { BackLink } from './ui/BackLink.js'
import { PartMissing } from './ui/PartMissing.js'
import { DataNotice } from './ui/DataNotice.js'
import { Icon } from './ui/Icon.js'
import { SaveNotice } from './ui/SaveNotice.js'
import { Shell } from './ui/Shell.js'

export const App = () => (supabase ? <WithDatabase db={supabase} /> : <Landing db={null} error={null} />)

/** Reading bank files needs a good deal of code that nothing else does, so it is fetched when first wanted. */
const ImportFile = lazy(() =>
  import('./screens/ImportFile.js').then(
    (screen) => ({ default: screen.ImportFile }),
    (error: unknown) => {
      console.warn('could not fetch part of the app', error instanceof Error ? error.name : 'unknown')
      return { default: PartMissing }
    },
  ),
)

const Loading = () => (
  <main className="page">
    <p role="status">Loading...</p>
  </main>
)

function WithDatabase({ db }: { db: SupabaseClient }) {
  const session = useSession(db.auth)
  const [deleted, setDeleted] = useState<Deleted | null>(null)
  if (session.kind === 'loading') return <Loading />
  if (session.kind === 'signed-out') return <Landing db={db} error={session.error} deleted={deleted} />
  // The key throws away everything held in memory when the person changes.
  const leaveDeleted = () => {
    setDeleted('clearing')
    goTo('/')
    void forgetEverything(db.auth).then((ok) => setDeleted(ok ? 'cleared' : 'not_cleared'))
  }
  return <SignedIn key={session.userId} db={db} userId={session.userId} leaveDeleted={leaveDeleted} />
}

function SignedIn({ db, userId, leaveDeleted }: { db: SupabaseClient; userId: string; leaveDeleted: () => void }) {
  const { state, refresh } = useLedger(db, userId)
  const deviceTimezone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])
  const timezone = (state.kind === 'ready' && state.data.profile?.timezone) || deviceTimezone
  const today = useToday(timezone, refresh)
  const writer = useWriter(db, userId, refresh)
  const loaded = state.kind === 'ready' ? state.data.checkins : null
  const place = usePlaceKeeper(db, loaded, state.kind === 'ready' && state.stale === null && !writer.saving, refresh, writer)
  const route = useRoute()
  useTitleFocus(route)
  const jobId = jobIdIn(route)
  const txnId = txnIdIn(route)
  // Kept here, so that coming back to the list finds it as it was left.
  const [activity, setActivity] = useState(startOfActivity)

  if (state.kind === 'loading') return <Loading />
  if (state.kind === 'failed') return <LoadFailed onRetry={() => void refresh()} />

  const { data, stale } = state
  const isSetUp = data.checkins.some((c) => c.finishedAt !== null)
  const readOnly = stale !== null || writer.saving
  const app: AppValue = { db, userId, data, timezone, today, stale, readOnly, writer, place, refresh, isSetUp, leaveDeleted }
  const notice = (
    // Always present, so that a change in it is read out.
    <div role="status" className="notices">
      <DataNotice stale={stale} loadedAt={data.loadedAt} onRetry={() => void refresh()} />
      <SaveNotice writer={writer} />
    </div>
  )
  const settings = (
    <>
      {route === '/settings' && <Settings />}
      {route === '/settings/ai-log' && <AiLog />}
      {route === '/settings/delete-account' && <DeleteAccount />}
    </>
  )
  return (
    <AppContext value={app}>
      {!isSetUp && route.startsWith('/settings') ? (
        // Someone who gives up half way must still be able to take their data, or delete it.
        <main className="page setup">
          {notice}
          {route === '/settings' && <BackLink to="/">Setup</BackLink>}
          {settings}
        </main>
      ) : !isSetUp ? (
        <Setup notice={notice} />
      ) : route === '/check-in' ? (
        <CheckIn notice={notice} />
      ) : (
        <Shell route={route} notice={notice}>
          {route === '/' && <Home />}
          {route === '/give' && <Give />}
          {route === '/jobs' && <Jobs />}
          {jobId && <JobPage jobId={jobId} />}
          {route === '/activity' && <Activity view={activity} onView={setActivity} />}
          {txnId && <TxnPage txnId={txnId} onView={setActivity} />}
          {route === '/activity/check' && <Check />}
          {route === '/activity/import' && (
            <Suspense fallback={<p role="status">Loading...</p>}>
              <ImportFile />
              <FocusTitle />
            </Suspense>
          )}
          {route === '/activity/imports' && <Imports />}
          {route === '/activity/rules' && <Rules />}
          {route === '/accounts' && <Accounts />}
          {settings}
        </Shell>
      )}
    </AppContext>
  )
}

const LoadFailed = ({ onRetry }: { onRetry: () => void }) => (
  <main className="page">
    <h1 className="title">Something went wrong</h1>
    <p role="alert" className="warning">
      <Icon name="warning" />
      <span>
        Your money couldn't be loaded{navigator.onLine ? '' : ", because you're offline"}. Nothing has been changed or lost.
      </span>
    </p>
    <button className="button" onClick={onRetry}>
      Try again
    </button>
  </main>
)

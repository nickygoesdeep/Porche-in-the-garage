import type { SupabaseClient } from '@supabase/supabase-js'
import { useMemo } from 'react'
import { AppContext, type App as AppValue } from './lib/app.js'
import { supabase } from './lib/supabase.js'
import { useLedger } from './lib/useLedger.js'
import { jobIdIn, useRoute } from './lib/useRoute.js'
import { useSession } from './lib/useSession.js'
import { useToday } from './lib/useToday.js'
import { useWriter } from './lib/useWriter.js'
import { Accounts } from './screens/Accounts.js'
import { Give } from './screens/Give.js'
import { Home } from './screens/Home.js'
import { JobPage } from './screens/JobPage.js'
import { Jobs } from './screens/Jobs.js'
import { Landing } from './screens/Landing.js'
import { NotBuilt } from './screens/NotBuilt.js'
import { Settings } from './screens/Settings.js'
import { Setup } from './screens/Setup.js'
import { DataNotice } from './ui/DataNotice.js'
import { Icon } from './ui/Icon.js'
import { SaveNotice } from './ui/SaveNotice.js'
import { Shell } from './ui/Shell.js'

export const App = () => (supabase ? <WithDatabase db={supabase} /> : <Landing db={null} error={null} />)

const Loading = () => (
  <main className="page">
    <p role="status">Loading...</p>
  </main>
)

function WithDatabase({ db }: { db: SupabaseClient }) {
  const session = useSession(db.auth)
  if (session.kind === 'loading') return <Loading />
  if (session.kind === 'signed-out') return <Landing db={db} error={session.error} />
  // The key throws away everything held in memory when the person changes.
  return <SignedIn key={session.userId} db={db} userId={session.userId} />
}

function SignedIn({ db, userId }: { db: SupabaseClient; userId: string }) {
  const { state, refresh } = useLedger(db, userId)
  const deviceTimezone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])
  const timezone = (state.kind === 'ready' && state.data.profile?.timezone) || deviceTimezone
  const today = useToday(timezone, refresh)
  const writer = useWriter(db, userId, refresh)
  const route = useRoute()
  const jobId = jobIdIn(route)

  if (state.kind === 'loading') return <Loading />
  if (state.kind === 'failed') return <LoadFailed onRetry={() => void refresh()} />

  const { data, stale } = state
  const app: AppValue = { db, userId, data, timezone, today, readOnly: stale !== null || writer.saving, writer, refresh }
  const notice = (
    // Always present, so that a change in it is read out.
    <div role="status" className="notices">
      <DataNotice stale={stale} loadedAt={data.loadedAt} onRetry={() => void refresh()} />
      <SaveNotice writer={writer} />
    </div>
  )
  const isSetUp = data.checkins.some((c) => c.finishedAt !== null)
  return (
    <AppContext value={app}>
      {isSetUp ? (
        <Shell route={route} notice={notice}>
          {route === '/' && <Home />}
          {route === '/give' && <Give />}
          {route === '/check-in' && <NotBuilt name="Check-in" />}
          {route === '/jobs' && <Jobs />}
          {jobId && <JobPage jobId={jobId} />}
          {route === '/activity' && <NotBuilt name="Activity" />}
          {route === '/accounts' && <Accounts />}
          {route === '/settings' && <Settings />}
        </Shell>
      ) : (
        <Setup notice={notice} />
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

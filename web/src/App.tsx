import type { SupabaseClient } from '@supabase/supabase-js'
import { lazy, Suspense, useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import type { AccountTools } from './lib/accountTools.js'
import { startOfActivity } from './lib/activityView.js'
import { AppContext, type App as AppValue } from './lib/app.js'
import { afterTry, type Tried } from './lib/deleteAccount.js'
import { NoticeContext } from './lib/notices.js'
import { supabase } from './lib/supabase.js'
import { useKeptTimezone } from './lib/keptTimezone.js'
import { isSameClock, useDeviceTimezone } from './lib/timezones.js'
import type { SetupDraft } from './lib/setupPlace.js'
import { useKeptHere } from './lib/useKeptHere.js'
import { useUnanswered } from './lib/useUnanswered.js'
import { useLedger } from './lib/useLedger.js'
import { usePlaceKeeper } from './lib/usePlaceKeeper.js'
import { useOnline } from './lib/useOnline.js'
import { goTo, jobIdIn, linkTo, txnIdIn, useRoute } from './lib/useRoute.js'
import { forgetEverything, useSession } from './lib/useSession.js'
import { FocusTitle, useTitleFocus } from './lib/useTitleFocus.js'
import { useToday } from './lib/useToday.js'
import { useWriter } from './lib/useWriter.js'
import { Accounts } from './screens/Accounts.js'
import { Activity } from './screens/Activity.js'
import { AiLog } from './screens/AiLog.js'
import { AiSuggestions } from './screens/AiSuggestions.js'
import { Check } from './screens/Check.js'
import { CheckIn, type Ticks } from './screens/CheckIn.js'
import { DeleteAccount } from './screens/DeleteAccount.js'
import { Give } from './screens/Give.js'
import { Home } from './screens/Home.js'
import { JobPage } from './screens/JobPage.js'
import { Imports } from './screens/Imports.js'
import { Jobs } from './screens/Jobs.js'
import { Landing, type Deleted } from './screens/Landing.js'
import { Rules } from './screens/Rules.js'
import { AccountOnly, Settings } from './screens/Settings.js'
import { Setup } from './screens/Setup.js'
import { TxnPage } from './screens/TxnPage.js'
import { BackLink } from './ui/BackLink.js'
import { PartMissing } from './ui/PartMissing.js'
import { DataNotice, staleWords } from './ui/DataNotice.js'
import { Notice } from './ui/Notice.js'
import { Notices } from './ui/Notices.js'
import { Problem } from './ui/Problem.js'
import { SaveNotice, UNKNOWN_WORDS } from './ui/SaveNotice.js'
import { Shell } from './ui/Shell.js'
import { TimezoneNotice, TimezoneWords } from './ui/TimezoneNotice.js'
import { Title } from './ui/Title.js'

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
  /** Who tried to delete their account, and how that went. */
  const [tries, setTries] = useState<(Tried & { userId: string }) | null>(null)
  if (session.kind === 'loading') return <Loading />
  if (session.kind === 'signed-out') return <Landing db={db} error={session.error} deleted={deleted} isUnsure={tries?.isUnsure} />
  // The key throws away everything held in memory when the person changes.
  const onDeleted = () => {
    setDeleted('clearing')
    goTo('/')
    void forgetEverything(db.auth).then((ok) => setDeleted(ok ? 'cleared' : 'not_cleared'))
  }
  const { userId } = session
  const mine = (all: typeof tries) => (all?.userId === userId ? all : null)
  const deletion = {
    tried: mine(tries),
    onTry: () => setTries((all) => ({ userId, isUnsure: mine(all)?.isUnsure ?? false, outcome: null })),
    onNotDeleted: (outcome: Parameters<typeof afterTry>[1]) => setTries((all) => ({ userId, ...afterTry(mine(all), outcome) })),
    onDeleted,
  }
  return <SignedIn key={userId} db={db} userId={userId} deletion={deletion} />
}

interface SignedInProps {
  db: SupabaseClient
  userId: string
  deletion: Omit<ComponentProps<typeof DeleteAccount>, 'tools'>
}

function SignedIn({ db, userId, deletion }: SignedInProps) {
  const { state, refresh } = useLedger(db, userId)
  const deviceTimezone = useDeviceTimezone()
  const timezone = (state.kind === 'ready' && state.data.profile?.timezone) || deviceTimezone
  const today = useToday(timezone, refresh)
  const writer = useWriter(db, userId, refresh)
  const loaded = state.kind === 'ready' ? state.data.checkins : null
  const place = usePlaceKeeper(db, loaded, state.kind === 'ready' && state.stale === null && !writer.saving, refresh, writer)
  const isSetUp = state.kind === 'ready' && state.data.checkins.some((c) => c.finishedAt !== null)
  const setupKept = useKeptHere<SetupDraft>(userId, 'setup')
  const ticks = useKeptHere<Ticks>(userId, 'ticks')
  const unanswered = useUnanswered(userId, 'unanswered')
  const unansweredUndos = useUnanswered(userId, 'unanswered-undos')
  const [, keepSetup] = setupKept
  // Finished here or on another device.
  useEffect(() => {
    if (isSetUp) keepSetup(() => null)
  }, [isSetUp, keepSetup])
  const route = useRoute()
  const isOnline = useOnline()
  useTitleFocus(route)
  const jobId = jobIdIn(route)
  const txnId = txnIdIn(route)
  // Kept here, so that coming back to the list finds it as it was left.
  const [activity, setActivity] = useState(startOfActivity)
  const [keptTimezone, keepTimezone] = useKeptTimezone(userId)
  const isElsewhere = useMemo(() => !isSameClock(deviceTimezone, timezone, new Date()), [deviceTimezone, timezone])

  const isDeleting = route === '/settings/delete-account'
  const isUnsure = deletion.tried?.isUnsure && !isDeleting
  /** The screen, after the one part that reads out what the notices say. It stays from screen to screen, so only what is new in it is read. */
  const withSpoken = (screen: ReactNode, more?: ReactNode) => (
    <>
      <div role="status" aria-atomic="false" className="unseen">
        {state.kind === 'ready' && state.stale && <p key={state.stale}>{staleWords(state.stale, state.data.loadedAt)}</p>}
        {writer.unconfirmed && <p>{UNKNOWN_WORDS}</p>}
        {writer.news.map(({ id, text }) => (
          <p key={id}>{text}</p>
        ))}
        {isUnsure && <p>{UNSURE_WORDS}</p>}
        {more}
      </div>
      {screen}
    </>
  )
  if (state.kind === 'loading') return withSpoken(<Loading />)

  const saveNotices = (
    <>
      <SaveNotice writer={writer} />
      {isUnsure && <DeletionUnsure />}
    </>
  )
  const tools: AccountTools = { db, today, timezone, isOffline: !isOnline, writer, refresh }
  if (state.kind === 'failed') {
    // Nothing on these depends on the money, so there is none to load again after a save.
    const alone: AccountTools = { ...tools, refresh: async () => undefined }
    return withSpoken(
      <NoticeContext value={saveNotices}>
        <main className="page narrow">
          {isDeleting ? (
            <DeleteAccount tools={alone} {...deletion} />
          ) : route.startsWith('/settings') ? (
            <AccountOnly tools={alone} problem={(quiet) => <LoadFailed isOnline={isOnline} onRetry={() => void refresh()} quiet={quiet} />} />
          ) : (
            <>
              <Title>Something went wrong</Title>
              <Notices />
              <LoadFailed isOnline={isOnline} onRetry={() => void refresh()} />
              <a {...linkTo('/settings')} className="button text start-line">
                Export, disconnect AIs or delete your account
              </a>
            </>
          )}
        </main>
      </NoticeContext>,
    )
  }

  const { data, stale } = state
  const readOnly = stale !== null || writer.saving
  const app: AppValue = { db, userId, data, timezone, keepTimezone, today, stale, readOnly, writer, place, unanswered, unansweredUndos, refresh, isSetUp }
  // Never in the middle of setting up or a check-in. Settings has the same offer in its own place.
  const canAsk = isSetUp && route !== '/check-in' && route !== '/settings'
  const isAsked = canAsk && isElsewhere && keptTimezone !== deviceTimezone
  const notices = (
    <>
      <DataNotice stale={stale} loadedAt={data.loadedAt} onRetry={() => void refresh()} />
      {saveNotices}
      {canAsk && <TimezoneNotice isAsked={isAsked} />}
    </>
  )
  const settings = (
    <>
      {route === '/settings' && <Settings tools={tools} />}
      {route === '/settings/ai-log' && <AiLog />}
      {isDeleting && <DeleteAccount tools={tools} {...deletion} />}
    </>
  )
  return withSpoken(
    <AppContext value={app}>
      <NoticeContext value={notices}>
        {!isSetUp && route.startsWith('/settings') ? (
          // Someone who gives up half way must still be able to take their data, or delete it.
          <main className="page narrow setup">
            {route === '/settings' && <BackLink to="/">Setup</BackLink>}
            {settings}
          </main>
        ) : !isSetUp ? (
          <Setup kept={setupKept} />
        ) : route === '/check-in' ? (
          <CheckIn ticks={ticks} />
        ) : (
          <Shell route={route}>
            {route === '/' && <Home />}
            {route === '/give' && <Give />}
            {route === '/suggestions' && <AiSuggestions />}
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
      </NoticeContext>
    </AppContext>,
    isAsked && (
      <AppContext value={app}>
        <TimezoneWords device={deviceTimezone} />
      </AppContext>
    ),
  )
}

const LoadFailed = ({ isOnline, onRetry, quiet }: { isOnline: boolean; onRetry: () => void; quiet?: boolean }) => (
  <section className="card" aria-label="Loading your money">
    <Problem>Your money couldn't be loaded{isOnline ? '' : ", because you're offline"}. That doesn't change or delete anything.</Problem>
    <button className={quiet ? 'button outline' : 'button'} onClick={onRetry}>
      Try again
    </button>
  </section>
)

const UNSURE_WORDS = "We couldn't confirm that your account was deleted. What you see here may be what is left of it."

/** Follows someone who leaves the page where they tried. */
const DeletionUnsure = () => (
  <Notice
    icon="warning"
    actions={
      <a {...linkTo('/settings/delete-account')} className="button text">
        Find out
      </a>
    }
  >
    <p>{UNSURE_WORDS}</p>
  </Notice>
)

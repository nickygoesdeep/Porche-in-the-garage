import type { ReactNode } from 'react'
import { formatCents } from '../../../core/src/money.js'
import { openPromise, overview, type Overview } from '../../../core/src/overview.js'
import { exact } from '../lib/amounts.js'
import { useApp } from '../lib/app.js'
import { everyDollarHasAJob, freeMoneyTitle, moneyBlocks } from '../lib/moneyBlocks.js'
import { useIsWide } from '../lib/useIsWide.js'
import { linkTo } from '../lib/useRoute.js'
import { useSaid, type SaidState } from '../lib/useSaid.js'
import { FigureWords } from '../ui/Figure.js'
import { Icon } from '../ui/Icon.js'
import { MoneyMap } from '../ui/MoneyMap.js'
import { Notices } from '../ui/Notices.js'
import { Said } from '../ui/Said.js'
import { Suggestions } from '../ui/Suggestions.js'
import { Title } from '../ui/Title.js'
import { AiSuggestionsCard } from './home/AiSuggestionsCard.js'
import { ChangedPromise } from './home/ChangedPromise.js'
import { CheckinCard } from './home/CheckinCard.js'
import { HomeJobs } from './home/HomeJobs.js'
import { LatestPurchases } from './home/LatestPurchases.js'
import { PromiseCard } from './home/PromiseCard.js'

/** Free money first, then what is waiting and what needs attention. On a desktop what is waiting stands beside the jobs. */
export function Home() {
  const { data, today } = useApp()
  const { ledger, promises, profile, checkins } = data
  const now = overview(ledger, openPromise(promises, profile?.checkinDay ?? 0, checkins, today), today)
  const { items } = moneyBlocks(ledger)
  const { said, say } = useSaid()
  const isWide = useIsWide()
  const map = items.length > 0 && <MoneyMap items={items} jobsLink />
  const waiting = (
    <div className="card waiting">
      <CheckinCard />
      <AiSuggestionsCard />
      <PromiseCard now={now.promise} />
      <ChangedPromise />
    </div>
  )
  const netWorth = (
    <p className="card row net">
      <strong>Net worth</strong> <strong className="amount">{exact(now.netWorth)}</strong>
    </p>
  )
  return (
    <>
      {!isWide && (
        <div className="title-row">
          {/* The heading is the sentence about the money, below. */}
          <p className="title">Home</p>
          <a {...linkTo('/settings')} className="icon-link" aria-label="Settings">
            <Icon name="settings" />
          </a>
        </div>
      )}
      <Notices />
      <Said said={said} />
      <div className="columns">
        <div className="column">
          <FreeMoney now={now} say={say} map={map} />
          {now.noJobYet < 0 && map && <div className="card">{map}</div>}
          {!isWide && waiting}
          <HomeJobs />
          {!isWide && netWorth}
        </div>
        {isWide && (
          <div className="column">
            {netWorth}
            {waiting}
            <LatestPurchases />
          </div>
        )}
      </div>
    </>
  )
}

/** The money without a job and the way to give it one, that there is none, or that there is less than none. Its heading stays the same one throughout, so that it keeps focus when the money changes. */
function FreeMoney({ now, say, map }: { now: Overview; say: SaidState['say']; map: ReactNode }) {
  const { ledger } = useApp().data
  const { noJobYet } = now
  const isTooMuch = noJobYet < 0
  return (
    <div className={isTooMuch ? 'card too-much' : 'card free-panel'}>
      <div className={noJobYet > 0 ? 'free-money' : isTooMuch ? 'marked bad' : 'marked'}>
        {(isTooMuch || everyDollarHasAJob(ledger)) && <Icon name={isTooMuch ? 'warning' : 'check'} />}
        <Title className={noJobYet > 0 ? 'figure' : ''}>
          {noJobYet > 0 ? <FigureWords amount={formatCents(noJobYet)}>has no job yet</FigureWords> : freeMoneyTitle(ledger)}
        </Title>
        {noJobYet > 0 && (
          <a {...linkTo('/give')} className="button">
            Give it a job
          </a>
        )}
      </div>
      {isTooMuch ? <TakeBack now={now} say={say} /> : map}
    </div>
  )
}

/** Less than no free money: why, what jobs could give back, and what they can't. */
function TakeBack({ now, say }: { now: Overview; say: SaidState['say'] }) {
  const { cash, cardNew } = now
  const { fromJobs, short } = now.missing
  const why =
    cardNew > 0 && cash >= 0
      ? `Your new card charges are ${formatCents(short)} more than your cash`
      : `${formatCents(short)} more has gone out than you had`
  return (
    <>
      <p>
        {short === 0 && `Your jobs hold ${formatCents(fromJobs)} that isn't there. Choose where to take it back from, and the rest is real again.`}
        {short > 0 && fromJobs > 0 && `Your jobs can give back ${formatCents(fromJobs)}. `}
        {short > 0 && fromJobs === 0 && 'No job holds money to take back. '}
        {short > 0 && `${why}, so you stay ${formatCents(short)} short until money comes in.`}
      </p>
      <Suggestions say={say} />
    </>
  )
}

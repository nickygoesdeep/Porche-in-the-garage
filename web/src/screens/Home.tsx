import { formatCents } from '../../../core/src/money.js'
import { openPromise, overview, type Overview } from '../../../core/src/overview.js'
import type { Cents } from '../../../core/src/types.js'
import { exact } from '../lib/amounts.js'
import { useApp } from '../lib/app.js'
import { everyDollarHasAJob, freeMoneyTitle, moneyBlocks } from '../lib/moneyBlocks.js'
import { useIsWide } from '../lib/useIsWide.js'
import { linkTo } from '../lib/useRoute.js'
import { useSaid, type SaidState } from '../lib/useSaid.js'
import { Figure } from '../ui/Figure.js'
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
          {now.noJobYet < 0 && <TooMuch now={now} say={say} />}
          {now.noJobYet < 0 && map && <div className="card">{map}</div>}
          {now.noJobYet >= 0 && (
            <div className="card free-panel">
              <FreeMoney noJobYet={now.noJobYet} />
              {map}
            </div>
          )}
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

/** The money without a job and the way to give it one, or that there is none. */
function FreeMoney({ noJobYet }: { noJobYet: Cents }) {
  const { ledger } = useApp().data
  if (noJobYet > 0) {
    return (
      <div className="free-money">
        <Figure heading amount={formatCents(noJobYet)}>
          has no job yet
        </Figure>
        <a {...linkTo('/give')} className="button">
          Give it a job
        </a>
      </div>
    )
  }
  if (!everyDollarHasAJob(ledger)) return <Title>{freeMoneyTitle(ledger)}</Title>
  return (
    <div className="marked">
      <Icon name="check" />
      <Title>{freeMoneyTitle(ledger)}</Title>
    </div>
  )
}

/** Less than no free money: why, what jobs could give back, and what they can't. */
function TooMuch({ now, say }: { now: Overview; say: SaidState['say'] }) {
  const { ledger } = useApp().data
  const { cash, cardNew } = now
  const { fromJobs, short } = now.missing
  const why =
    cardNew > 0 && cash >= 0
      ? `Your new card charges are ${formatCents(short)} more than your cash`
      : `${formatCents(short)} more has gone out than you had`
  return (
    <div className="card too-much">
      <div className="marked bad">
        <Icon name="warning" />
        <Title>{freeMoneyTitle(ledger)}</Title>
      </div>
      <p>
        {short === 0 && `Your jobs hold ${formatCents(fromJobs)} that isn't there. Choose where to take it back from, and the rest is real again.`}
        {short > 0 && fromJobs > 0 && `Your jobs can give back ${formatCents(fromJobs)}. `}
        {short > 0 && fromJobs === 0 && 'No job holds money to take back. '}
        {short > 0 && `${why}, so you stay ${formatCents(short)} short until money comes in.`}
      </p>
      <Suggestions say={say} />
    </div>
  )
}

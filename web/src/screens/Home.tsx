import { formatCents } from '../../../core/src/money.js'
import { openPromise, overview, type Overview } from '../../../core/src/overview.js'
import { useApp } from '../lib/app.js'
import { homeTiles } from '../lib/homeTiles.js'
import { freeMoneyTitle, moneyBlocks } from '../lib/moneyBlocks.js'
import { linkTo } from '../lib/useRoute.js'
import { useSaid, type SaidState } from '../lib/useSaid.js'
import { Icon } from '../ui/Icon.js'
import { JobTile } from '../ui/JobTile.js'
import { MoneyMap } from '../ui/MoneyMap.js'
import { Notices } from '../ui/Notices.js'
import { Said } from '../ui/Said.js'
import { Suggestions } from '../ui/Suggestions.js'
import { Title } from '../ui/Title.js'
import { AiSuggestionsCard } from './home/AiSuggestionsCard.js'
import { CheckinCard } from './home/CheckinCard.js'
import { ChangedPromise } from './home/ChangedPromise.js'
import { NextBills } from './home/NextBills.js'
import { PromiseCard } from './home/PromiseCard.js'

export function Home() {
  const { data, today } = useApp()
  const { ledger, promises, profile, checkins } = data
  const now = overview(ledger, openPromise(promises, profile?.checkinDay ?? 0, checkins, today), today)
  const { noJobYet, netWorth, overspent } = now
  const { items } = moneyBlocks(ledger)
  const { said, say } = useSaid()
  const tiles = homeTiles(ledger, today)
  return (
    <>
      <div className="title-row">
        <Title>{freeMoneyTitle(ledger)}</Title>
        {noJobYet > 0 && (
          <a {...linkTo('/give')} className="button wide-only">
            Give it a job
          </a>
        )}
        <a {...linkTo('/settings')} className="icon-link phone-only" aria-label="Settings">
          <Icon name="settings" />
        </a>
      </div>
      <Notices />
      <Said said={said} />
      <div className="columns">
        <div className="column home-main">
          {noJobYet < 0 && <TooMuch now={now} say={say} />}
          <MoneyMap items={items} jobsLink />
          {noJobYet > 0 && (
            <a {...linkTo('/give')} className="button outline phone-only">
              Give it a job
            </a>
          )}
          {overspent.length > 0 && (
            <ul className="cards" aria-label="Overspent jobs">
              {overspent.map(({ job, by }) => (
                <li key={job.id} className="card row wraps">
                  <span className="warning">
                    <Icon name="warning" />
                    <span>
                      {job.name} is overspent by {formatCents(by)}
                    </span>
                  </span>
                  <a {...linkTo(`/jobs/${job.id}`)} className="button text" aria-label={`Cover ${job.name}`}>
                    Cover it
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="column">
          <CheckinCard />
          <AiSuggestionsCard />
          <PromiseCard now={now.promise} />
          <ChangedPromise />
          <NextBills bills={now.nextBills} />
          <p className="card row net">
            <span>Net worth</span>
            <strong className="amount">{formatCents(netWorth)}</strong>
          </p>
        </div>
      </div>
      {tiles.length > 0 && (
        <ul className="tiles six wide-only" aria-label="Jobs to look at">
          {tiles.map((job) => (
            <li key={job.id}>
              <JobTile job={job} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** Less than no free money: why, what jobs could give back, and what they can't. */
function TooMuch({ now, say }: { now: Overview; say: SaidState['say'] }) {
  const { cash, cardNew } = now
  const { fromJobs, short } = now.missing
  const why =
    cardNew > 0 && cash >= 0
      ? `Your new card charges are ${formatCents(short)} more than your cash`
      : `${formatCents(short)} more has gone out than you had`
  return (
    <>
      <p className="lead">
        {short === 0 && `Your jobs hold ${formatCents(fromJobs)} that isn't there. Choose where to take it back from, and the rest is real again.`}
        {short > 0 && fromJobs > 0 && `Your jobs can give back ${formatCents(fromJobs)}. `}
        {short > 0 && fromJobs === 0 && 'No job holds money to take back. '}
        {short > 0 && `${why}, so you stay ${formatCents(short)} short until money comes in.`}
      </p>
      <Suggestions say={say} />
    </>
  )
}

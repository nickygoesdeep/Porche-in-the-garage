import { missingMoney, summary } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import { useApp } from '../lib/app.js'
import { homeTiles } from '../lib/homeTiles.js'
import { freeMoneyTitle, moneyBlocks } from '../lib/moneyBlocks.js'
import { linkTo } from '../lib/useRoute.js'
import { Icon } from '../ui/Icon.js'
import { JobTile } from '../ui/JobTile.js'
import { MoneyMap } from '../ui/MoneyMap.js'
import { Suggestions } from '../ui/Suggestions.js'
import { Title } from '../ui/Title.js'
import { CheckinCard } from './home/CheckinCard.js'
import { ChangedPromise } from './home/ChangedPromise.js'
import { NextBills } from './home/NextBills.js'
import { PromiseCard } from './home/PromiseCard.js'

export function Home() {
  const { data, today } = useApp()
  const { ledger } = data
  const { noJobYet, netWorth } = summary(ledger)
  const { items, overspent } = moneyBlocks(ledger)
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
      <div className="home">
        <div className="home-main">
          {noJobYet < 0 && <TooMuch />}
          <MoneyMap items={items} jobsLink />
          {noJobYet > 0 && (
            <a {...linkTo('/give')} className="button outline phone-only">
              Give it a job
            </a>
          )}
          {overspent.length > 0 && (
            <ul className="cards" aria-label="Overspent jobs">
              {overspent.map(({ job, by }) => (
                <li key={job.id} className="card row">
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
        <div className="home-side">
          <CheckinCard />
          <PromiseCard />
          <ChangedPromise />
          <NextBills />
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
function TooMuch() {
  const { ledger } = useApp().data
  const { fromJobs, short } = missingMoney(ledger)
  const { cash, cardNew } = summary(ledger)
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
      <Suggestions />
    </>
  )
}

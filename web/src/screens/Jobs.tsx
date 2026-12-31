import { jobAvailable, summary } from '../../../core/src/ledger.js'
import { JOB_GROUPS, jobsInOrder } from '../../../core/src/listOrder.js'
import { formatCents } from '../../../core/src/money.js'
import type { Cents } from '../../../core/src/types.js'
import { exact } from '../lib/amounts.js'
import { useApp } from '../lib/app.js'
import type { Words as Status } from '../lib/jobWords.js'
import { everyDollarHasAJob, freeMoneyTitle, holdsMoney } from '../lib/moneyBlocks.js'
import { useIsWide } from '../lib/useIsWide.js'
import { usePanel } from '../lib/usePanel.js'
import { useSaid } from '../lib/useSaid.js'
import { linkTo } from '../lib/useRoute.js'
import { Figure } from '../ui/Figure.js'
import { Icon } from '../ui/Icon.js'
import { JobForm } from '../ui/JobForm.js'
import { JobLine } from '../ui/JobLine.js'
import { KindDot } from '../ui/KindDot.js'
import { Notices } from '../ui/Notices.js'
import { Panel } from '../ui/Panel.js'
import { Said } from '../ui/Said.js'
import { Title } from '../ui/Title.js'
import { Words } from '../ui/Words.js'

export function Jobs() {
  const { data, readOnly } = useApp()
  const { ledger } = data
  const isWide = useIsWide()
  const panel = usePanel<'add'>()
  const { said, say, clear } = useSaid()
  const jobs = jobsInOrder(ledger.jobs.filter((j) => !j.archived))
  const archived = jobsInOrder(ledger.jobs.filter((j) => j.archived))
  const isAdding = panel.open === 'add'
  const freeMoney = <FreeMoney isQuiet={isAdding || jobs.length === 0} />
  return (
    <>
      <div className="title-row">
        <Title>Jobs</Title>
        {!isAdding && (
          <button
            {...panel.opener('add')}
            className={jobs.length === 0 ? 'button' : 'button outline'}
            disabled={readOnly}
            onClick={() => (clear(), panel.show('add'))}
          >
            Add a job
          </button>
        )}
      </div>
      <Notices />
      <Said said={said} />
      {isAdding && (
        <Panel title="New job">
          <JobForm onAdded={(name) => say(`${name} is added.`)} onClose={() => panel.show(null)} />
        </Panel>
      )}
      <div className="columns">
        <div className="column">
          {!isWide && freeMoney}
          {jobs.length === 0 && <p className="lead">A job is what a bit of your money is for, like rent or groceries. Add one to start.</p>}
          {jobs.length + archived.length > 0 && (
            <div className="card job-groups">
              {JOB_GROUPS.map(({ name, kinds }) => {
                const group = jobs.filter((j) => kinds.includes(j.kind))
                if (group.length === 0) return null
                return (
                  <section key={name}>
                    <h2>
                      <KindDot kind={kinds[0]!} />
                      {name}
                    </h2>
                    <ul className="job-lines">
                      {group.map((job) => (
                        <JobLine key={job.id} job={job} />
                      ))}
                    </ul>
                  </section>
                )
              })}
              {archived.length > 0 && (
                <section>
                  <h2>Archived</h2>
                  <ul className="archived-jobs">
                    {archived.map((job) => {
                      const left = jobAvailable(ledger, job.id)
                      return (
                        <li key={job.id}>
                          <a {...linkTo(`/jobs/${job.id}`)}>
                            <span>{job.name}</span> {left !== 0 && <Words said={leftWords(left)} />}
                          </a>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
        {isWide && <div className="column">{freeMoney}</div>}
      </div>
    </>
  )
}

/** What an archived job was left with. */
const leftWords = (left: Cents): Status =>
  left > 0 ? { text: `${exact(left)} still in it`, tone: 'plain' } : { text: `${exact(left)}, overspent`, tone: 'warning' }

/** The free money, with the way to give it a job or to take some back. A line on a phone, and a panel beside the jobs on a desktop. */
function FreeMoney({ isQuiet }: { isQuiet: boolean }) {
  const { ledger } = useApp().data
  const isWide = useIsWide()
  const { noJobYet } = summary(ledger)
  if (noJobYet === 0 && !everyDollarHasAJob(ledger)) return null
  return (
    <div className={isWide ? 'free-money card' : 'free-money'}>
      {noJobYet > 0 && isWide && <Figure amount={formatCents(noJobYet)}>has no job yet</Figure>}
      {noJobYet > 0 && !isWide && (
        <p>
          <strong className="amount">{formatCents(noJobYet)}</strong> has no job yet
        </p>
      )}
      {noJobYet <= 0 && (
        <p className={noJobYet < 0 ? 'warning' : 'words good'}>
          <Icon name={noJobYet < 0 ? 'warning' : 'check'} />
          <span>{freeMoneyTitle(ledger)}</span>
        </p>
      )}
      {(noJobYet > 0 || (noJobYet < 0 && holdsMoney(ledger))) && (
        <a {...linkTo('/give')} className={isQuiet ? 'button outline' : 'button'}>
          {noJobYet > 0 ? 'Give it a job' : 'Sort it out'}
        </a>
      )}
    </div>
  )
}

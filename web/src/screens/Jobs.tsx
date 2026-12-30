import { jobAvailable, summary } from '../../../core/src/ledger.js'
import { JOB_GROUPS, jobsInOrder } from '../../../core/src/listOrder.js'
import { formatCents } from '../../../core/src/money.js'
import { useApp } from '../lib/app.js'
import { everyDollarHasAJob, freeMoneyTitle, holdsMoney } from '../lib/moneyBlocks.js'
import { usePanel } from '../lib/usePanel.js'
import { useSaid } from '../lib/useSaid.js'
import { linkTo } from '../lib/useRoute.js'
import { Icon } from '../ui/Icon.js'
import { JobForm } from '../ui/JobForm.js'
import { JobTile } from '../ui/JobTile.js'
import { Notices } from '../ui/Notices.js'
import { Panel } from '../ui/Panel.js'
import { Said } from '../ui/Said.js'
import { Title } from '../ui/Title.js'

export function Jobs() {
  const { data, readOnly } = useApp()
  const { ledger } = data
  const panel = usePanel<'add'>()
  const { said, say, clear } = useSaid()
  const jobs = jobsInOrder(ledger.jobs.filter((j) => !j.archived))
  const archived = jobsInOrder(ledger.jobs.filter((j) => j.archived))
  const isAdding = panel.open === 'add'
  return (
    <>
      <div className="title-row">
        <Title>Jobs</Title>
        {!isAdding && (
          <button {...panel.opener('add')} className="button outline" disabled={readOnly} onClick={() => (clear(), panel.show('add'))}>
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
      <FreeMoney />
      {jobs.length === 0 && <p className="lead">A job is what a bit of your money is for, like rent or groceries. Add one to start.</p>}
      {JOB_GROUPS.map(({ name, kinds }) => {
        const group = jobs.filter((j) => kinds.includes(j.kind))
        if (group.length === 0) return null
        return (
          <section key={name}>
            <h2>{name}</h2>
            <ul className="tiles">
              {group.map((job) => (
                <li key={job.id}>
                  <JobTile job={job} />
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {archived.length > 0 && (
        <section>
          <h2>Archived</h2>
          <ul className="rows card">
            {archived.map((job) => {
              const left = jobAvailable(ledger, job.id)
              return (
                <li key={job.id}>
                  <a {...linkTo(`/jobs/${job.id}`)}>{job.name}</a>
                  {left !== 0 && <span className="amount">{left > 0 ? `${formatCents(left)} still in it` : `${formatCents(left)}, overspent`}</span>}
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </>
  )
}

/** The free money, with the way to give it a job or to take some back. */
function FreeMoney() {
  const { ledger } = useApp().data
  const { noJobYet } = summary(ledger)
  if (noJobYet === 0) {
    if (!everyDollarHasAJob(ledger)) return null
    return (
      <p className="words good">
        <Icon name="check" />
        <span>Every dollar has a job</span>
      </p>
    )
  }
  return (
    <div className={noJobYet > 0 ? 'free-money' : 'free-money card'}>
      {noJobYet > 0 ? (
        <p>
          <strong>{formatCents(noJobYet)}</strong> has no job yet
        </p>
      ) : (
        <p className="warning">
          <Icon name="warning" />
          <span>{freeMoneyTitle(ledger)}</span>
        </p>
      )}
      {(noJobYet > 0 || holdsMoney(ledger)) && (
        <a {...linkTo('/give')} className="button">
          {noJobYet > 0 ? 'Give it a job' : 'Sort it out'}
        </a>
      )}
    </div>
  )
}

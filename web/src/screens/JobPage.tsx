import { useState } from 'react'
import { formatCents } from '../../../core/src/money.js'
import { jobStanding } from '../../../core/src/standing.js'
import { needNow } from '../../../core/src/suggest.js'
import type { Job } from '../../../core/src/types.js'
import { useApp } from '../lib/app.js'
import { moneyText } from '../lib/typedMoney.js'
import { usePanel } from '../lib/usePanel.js'
import { linkTo } from '../lib/useRoute.js'
import { Icon } from '../ui/Icon.js'
import { JobTile } from '../ui/JobTile.js'
import { MoveMoney } from '../ui/MoveMoney.js'
import { Panel } from '../ui/Panel.js'
import { Title } from '../ui/Title.js'
import { ArchiveJob, BringBack } from './job/ArchiveJob.js'
import { BillDates } from './job/BillDates.js'
import { EditJob } from './job/EditJob.js'
import { JobFacts } from './job/JobFacts.js'
import { RecentMoves } from './job/RecentMoves.js'

export function JobPage({ jobId }: { jobId: string }) {
  const job = useApp().data.ledger.jobs.find((j) => j.id === jobId)
  return (
    <>
      <a {...linkTo('/jobs')} className="back">
        <Icon name="back" />
        Jobs
      </a>
      {job ? (
        <JobDetails key={job.id} job={job} />
      ) : (
        <>
          <Title>That job isn't here</Title>
          <p className="lead">It may have been removed on another device.</p>
        </>
      )}
    </>
  )
}

function JobDetails({ job }: { job: Job }) {
  const { data, today, readOnly } = useApp()
  const { ledger } = data
  const panel = usePanel<'cover' | 'in' | 'out' | 'edit' | 'archive'>()
  const [said, setSaid] = useState('')
  // Worded when it is shown, because only then is what the job holds up to date.
  const [hasCovered, setCovered] = useState(false)
  const { available, overspent, state } = jobStanding(job, ledger, today)
  const need = overspent || job.archived ? null : needNow(job, ledger, today)

  const isPart = hasCovered && overspent
  const news = !hasCovered ? said : isPart ? `Money moved. It's still overspent by ${formatCents(-available)}.` : 'Covered.'

  const close = () => panel.show(null)
  const clear = () => {
    setSaid('')
    setCovered(false)
  }
  const done = (words: string) => () => {
    setSaid(words)
    close()
  }
  const opener = (name: 'cover' | 'in' | 'out' | 'edit' | 'archive') => {
    const { onClick, ...props } = panel.opener(name)
    return { ...props, disabled: readOnly, onClick: () => (clear(), onClick()) }
  }

  return (
    <>
      <Title>{job.name}</Title>
      <div className="job">
        <div className="job-side">
          <JobTile job={job} still />
          {need && <p>{need}.</p>}
          <JobFacts job={job} />
        </div>
        <div className="job-main">
          {/* Always present, so that a change in it is read out. */}
          <p role="status" className={`words ${isPart ? 'warning' : 'good'}`}>
            {news && (
              <>
                <Icon name={isPart ? 'warning' : 'check'} />
                <span>{news}</span>
              </>
            )}
          </p>
          {job.archived ? (
            <BringBack job={job} onDone={done('Brought back.')} />
          ) : (
            <>
              {state === 'spent' && panel.open !== 'archive' && (
                <section className="card">
                  <h2>You reached this goal and used it</h2>
                  <p>Archive it to tidy it away, or keep it to save for the same thing again.</p>
                </section>
              )}
              <div className="job-actions">
                {overspent && (
                  <button {...opener('cover')} className="button">
                    Cover {formatCents(-available)}
                  </button>
                )}
                <button {...opener('in')} className="button outline">
                  Put money in
                </button>
                {available > 0 && (
                  <button {...opener('out')} className="button outline">
                    Take money out
                  </button>
                )}
                <button {...opener('edit')} className="button outline">
                  Edit
                </button>
                <button {...opener('archive')} className="button outline">
                  Archive
                </button>
              </div>
            </>
          )}
          {panel.open === 'cover' && (
            <Panel title="Cover overspending">
              <p className="hint">
                {overspent
                  ? `From "No job yet", your free money stays the same, because this has already been taken out of it. From another job, your free money goes up by ${formatCents(-available)}.`
                  : "It isn't overspent any more."}
              </p>
              <MoveMoney start={{ to: job.id, amount: moneyText(available) }} onSaved={() => (setCovered(true), close())} onCancel={close} />
            </Panel>
          )}
          {panel.open === 'in' && (
            <Panel title="Put money in">
              <MoveMoney start={{ to: job.id }} onSaved={done('Money moved.')} onCancel={close} />
            </Panel>
          )}
          {panel.open === 'out' && (
            <Panel title="Take money out">
              <MoveMoney start={{ from: job.id }} onSaved={done('Money moved.')} onCancel={close} />
            </Panel>
          )}
          {panel.open === 'edit' && (
            <Panel title="Edit this job">
              <EditJob job={job} onDone={done(job.kind === 'bill' ? 'Saved. Check the next due date below.' : 'Saved.')} onCancel={close} />
            </Panel>
          )}
          {panel.open === 'archive' && (
            <Panel title="Archive this job">
              <ArchiveJob job={job} onDone={done('Archived.')} onCancel={close} />
            </Panel>
          )}
          {job.kind === 'bill' && !job.archived && <BillDates job={job} onSaving={clear} />}
          <RecentMoves job={job} />
        </div>
      </div>
    </>
  )
}

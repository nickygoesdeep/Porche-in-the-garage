import { Fragment, useState } from 'react'
import { formatCents } from '../../../core/src/money.js'
import { jobStanding } from '../../../core/src/standing.js'
import { needNow } from '../../../core/src/suggest.js'
import type { Job } from '../../../core/src/types.js'
import { exact } from '../lib/amounts.js'
import { useApp } from '../lib/app.js'
import { jobWords } from '../lib/jobWords.js'
import { useIsWide } from '../lib/useIsWide.js'
import { usePanel } from '../lib/usePanel.js'
import { useSaid } from '../lib/useSaid.js'
import { BackLink } from '../ui/BackLink.js'
import { CoverJob } from '../ui/CoverJob.js'
import { Figure } from '../ui/Figure.js'
import { Icon } from '../ui/Icon.js'
import { Meter } from '../ui/Meter.js'
import { MoveMoney } from '../ui/MoveMoney.js'
import { Notices } from '../ui/Notices.js'
import { Panel } from '../ui/Panel.js'
import { Title } from '../ui/Title.js'
import { Words } from '../ui/Words.js'
import { ArchiveJob, BringBack } from './job/ArchiveJob.js'
import { BillDates } from './job/BillDates.js'
import { EditJob } from './job/EditJob.js'
import { JobFacts } from './job/JobFacts.js'
import { RecentMoves } from './job/RecentMoves.js'

export function JobPage({ jobId }: { jobId: string }) {
  const job = useApp().data.ledger.jobs.find((j) => j.id === jobId)
  return (
    <>
      <BackLink to="/jobs">Jobs</BackLink>
      {job ? (
        <JobDetails key={job.id} job={job} />
      ) : (
        <>
          <Title>That job isn't here</Title>
          <p className="lead">It may have been removed on another device.</p>
          <Notices />
        </>
      )}
    </>
  )
}

function JobDetails({ job }: { job: Job }) {
  const { data, today, stale, readOnly } = useApp()
  const { ledger } = data
  const panel = usePanel<'cover' | 'in' | 'out' | 'edit' | 'archive'>()
  const { said, say, clear: clearSaid } = useSaid()
  // Worded when it is shown, because only then is what the job holds up to date.
  const [hasCovered, setCovered] = useState(false)
  const isWide = useIsWide()
  const standing = jobStanding(job, ledger, today)
  const { available, overspent, state } = standing
  // A goal that was reached and used is not behind, though it is empty.
  const need = overspent || job.archived || state === 'spent' ? null : needNow(job, ledger, today)

  const isPart = hasCovered && overspent && !stale
  const news = !hasCovered ? said?.text : stale ? 'Money moved.' : isPart ? `Money moved. It's still overspent by ${formatCents(-available)}.` : 'Covered.'

  const close = () => panel.show(null)
  const clear = () => {
    clearSaid()
    setCovered(false)
  }
  const done = (words: string) => () => {
    say(words)
    close()
  }
  const opener = (name: 'cover' | 'in' | 'out' | 'edit' | 'archive') => {
    const { onClick, ...props } = panel.opener(name)
    return { ...props, disabled: readOnly, onClick: () => (clear(), onClick()) }
  }

  // One filled button at a time: a form that is open has its own.
  const main = panel.open === null ? 'button' : 'button outline'
  const about = (
    <>
      {job.kind === 'bill' && !job.archived && <BillDates job={job} onSaving={clear} />}
      <JobFacts job={job} />
    </>
  )

  return (
    <>
      <div className="title-row">
        <Title>{job.name}</Title>
        {!job.archived && (
          <div className="job-actions">
            <button {...opener('edit')} className="button outline">
              Edit
            </button>
            <button {...opener('archive')} className="button outline">
              Archive
            </button>
          </div>
        )}
      </div>
      <Notices />
      {/* Always present, so that a change in it is read out. */}
      <p role="status" className={`words ${isPart ? 'warning' : 'good'}`}>
        {news && (
          <Fragment key={said?.id}>
            <Icon name={isPart ? 'warning' : 'check'} />
            <span>{news}</span>
          </Fragment>
        )}
      </p>
      <div className="columns">
        <div className="column">
          <div className="card">
            <Figure amount={exact(available)}>in this job</Figure>
            <div className="job-status">
              <Meter level={standing.level} kind={job.kind} />
              <Words said={jobWords(job, standing, today)} />
              {/* A bill's status says it already. */}
              {need && job.kind !== 'bill' && <p>{need}.</p>}
            </div>
            {!job.archived && (
              <div className="job-actions">
                {overspent && (
                  <button {...opener('cover')} className={main}>
                    Cover {formatCents(-available)}
                  </button>
                )}
                <button {...opener('in')} className={overspent ? 'button outline' : main}>
                  Put money in
                </button>
                {available > 0 && (
                  <button {...opener('out')} className="button outline">
                    Take money out
                  </button>
                )}
              </div>
            )}
          </div>
          {job.archived && <BringBack job={job} onDone={done('Brought back.')} onFreed={done('The money in it is free now.')} />}
          {/* The form has the same place at every width, so that what was typed stays when the window changes. */}
          {panel.open === 'cover' && (
            <Panel title="Cover overspending">
              <CoverJob job={job} onSaved={() => (setCovered(true), close())} onCancel={close} />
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
              <EditJob job={job} onDone={done(job.kind === 'bill' ? 'Saved. Check the next due date.' : 'Saved.')} onCancel={close} />
            </Panel>
          )}
          {panel.open === 'archive' && (
            <Panel title="Archive this job">
              <ArchiveJob job={job} onDone={done('Archived.')} onCancel={close} />
            </Panel>
          )}
          {!job.archived && state === 'spent' && panel.open !== 'archive' && (
            <section className="card">
              <h2>You reached this goal and used it</h2>
              <p>Archive it to tidy it away, or keep it to save for the same thing again.</p>
            </section>
          )}
          {!isWide && about}
          <RecentMoves job={job} />
        </div>
        {isWide && <div className="column">{about}</div>}
      </div>
    </>
  )
}

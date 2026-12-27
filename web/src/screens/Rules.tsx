import type { Rule } from '../../../core/src/review.js'
import { removeRule } from '../../../data/rules.js'
import { useApp } from '../lib/app.js'
import { useSave } from '../lib/useSave.js'
import { BackLink } from '../ui/BackLink.js'
import { SaveError } from '../ui/Form.js'
import { Title } from '../ui/Title.js'

/** The jobs that merchants' imports start with, each made by the person, and each removable. */
export function Rules() {
  const { rules } = useApp().data
  const inOrder = rules.toSorted((a, b) => a.merchant.localeCompare(b.merchant))
  return (
    <>
      <BackLink to="/activity">Activity</BackLink>
      <Title>"Always do this" rules</Title>
      <p className="lead">
        {rules.length === 0
          ? "You have none. When you give something a job, you can choose to always do the same for that merchant."
          : 'Imports from these start with the job beside them. You still check each one.'}
      </p>
      <ul className="cards">
        {inOrder.map((rule) => (
          <RuleRow key={rule.id} rule={rule} />
        ))}
      </ul>
    </>
  )
}

function RuleRow({ rule }: { rule: Rule }) {
  const { db, data, readOnly } = useApp()
  const save = useSave()
  const job = data.ledger.jobs.find((j) => j.id === rule.jobId)
  return (
    <li className="card">
      <div className="row">
        <span>
          <h3>{rule.merchant}</h3>
          <span className="hint">
            {job?.name ?? 'A removed job'}
            {job?.archived && '. That job is archived, so this does nothing.'}
          </span>
        </span>
        <button
          className="button text"
          aria-label={`Remove the rule for ${rule.merchant}`}
          disabled={readOnly || save.busy}
          onClick={() =>
            void save.run({ set: () => removeRule(db, rule.id) }).then((saved) => saved && document.querySelector('h1')?.focus())
          }
        >
          Remove
        </button>
      </div>
      <SaveError save={save} />
    </li>
  )
}

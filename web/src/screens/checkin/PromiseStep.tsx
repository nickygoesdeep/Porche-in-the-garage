import { useState } from 'react'
import { howItWent, promiseTitle, type Promise_, type Settled, type Settlement } from '../../../../core/src/promises.js'
import { ideasFor, promiseIdeas, promiseTargets, smallerPromise } from '../../../../core/src/suggestPromise.js'
import { APP_NAME } from '../../../../core/src/config.js'
import type { FinishCheckin } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { draftFrom, ideaKey, NONE, OWN, readPromise, type PromiseDraft, type PromiseErrors } from '../../lib/promiseDraft.js'
import { endWords, payWords } from '../../lib/promiseWords.js'
import { moneyText } from '../../lib/typedMoney.js'
import { RadioField, SelectField, TextField } from '../../ui/fields.js'
import { Form } from '../../ui/Form.js'
import { Notices } from '../../ui/Notices.js'
import { Title } from '../../ui/Title.js'
import { Words } from '../../ui/Words.js'
import { BackButton, FINISH, type Nav } from './StepActions.js'

interface Props {
  nav: Nav
  /** The promise that ends with this check-in, and what will be recorded for it. */
  last: Promise_ | null
  /** The one settled before that. */
  before: Settled | null
  settled: Settlement | null
  draft: PromiseDraft
  onDraft: (draft: PromiseDraft) => void
  onFinish: (next: FinishCheckin['next']) => void
}

const KINDS: { value: Promise_['kind']; label: string }[] = [
  { value: 'limit', label: 'Spend less than an amount' },
  { value: 'save', label: 'Put money in a job' },
  { value: 'pay_debt', label: 'Pay off some debt' },
  { value: 'own_words', label: 'Something in my own words' },
]

/** One promise for the week, or none. Finishing records it together with how the last one ended. */
export function PromiseStep({ nav, last, before, settled, draft, onDraft, onFinish }: Props) {
  const { data, today } = useApp()
  const { ledger } = data
  const [errors, setErrors] = useState<PromiseErrors>({})
  const went = last && howItWent(last, ledger, today, { before })
  const smaller = last && went && settled?.result === 'missed' ? smallerPromise(last, went.actual, ledger) : null
  const ideas = [
    ...(smaller ? [smaller] : []),
    ...promiseIdeas(ledger, today).filter((i) => !smaller || ideaKey(i) !== ideaKey(smaller)),
  ]
  const kinds = KINDS.filter(({ value }) => value === 'own_words' || promiseTargets(ledger, value).length > 0)
  // An idea that no longer stands, after something changed elsewhere, stays as their own.
  const isIdea = ideas.some((i) => ideaKey(i) === draft.choice)
  const shown = draft.choice === null || draft.choice === NONE || isIdea ? draft.choice : OWN
  const change = (part: Partial<PromiseDraft>) => (setErrors({}), onDraft({ ...draft, ...part }))

  function choose(choice: string) {
    setErrors({})
    const idea = ideas.find((i) => ideaKey(i) === choice)
    if (idea) onDraft(draftFrom(idea))
    else if (choice === OWN) onDraft({ choice, kind: kinds[0]!.value, targetId: '', amount: '', text: '' })
    else onDraft({ ...draft, choice })
  }
  function pickTarget(targetId: string) {
    if (draft.kind === 'own_words') return
    const idea = ideasFor(ledger, today, draft.kind, targetId)
    change({ targetId, amount: idea ? moneyText(idea.amount) : '' })
  }

  const read = readPromise(draft, ledger)
  const next = 'next' in read ? read.next : null
  const reason = shown === OWN && draft.kind !== 'own_words' ? ideasFor(ledger, today, draft.kind, draft.targetId)?.reason : undefined
  const isMeasured = shown !== null && shown !== NONE && (isIdea || draft.kind !== 'own_words')

  function submit(): boolean {
    if ('errors' in read) {
      setErrors(read.errors)
      return false
    }
    onFinish(read.next)
    return true
  }

  const promising = next && (
    <>
      {next.kind === 'pay_debt' && (
        <p>
          {payWords(next, ledger)} You make the payment yourself, at your bank: {APP_NAME} never moves money.
        </p>
      )}
      <p>
        You're promising: <strong>{promiseTitle(next, ledger)}</strong>
      </p>
    </>
  )

  // What the chosen promise asks for, wherever it stands.
  const fields = (
    <>
      {shown === OWN && (
        <SelectField label="What kind of promise?" value={draft.kind} onChange={(kind) => change({ kind: kind as Promise_['kind'], targetId: '', amount: '' })}>
          {kinds.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      {shown === OWN && draft.kind !== 'own_words' && (
        <SelectField label={draft.kind === 'pay_debt' ? 'Which debt?' : 'Which job?'} value={draft.targetId} onChange={pickTarget} error={errors.target}>
          <option value="">Choose one</option>
          {promiseTargets(ledger, draft.kind).map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectField>
      )}
      {isMeasured ? (
        <TextField
          label={draft.kind === 'limit' ? 'Spend no more than' : draft.kind === 'pay_debt' ? 'Take off the debt' : 'Put in'}
          type="money"
          value={draft.amount}
          onChange={(amount) => change({ amount })}
          error={errors.amount}
          {...(reason && { hint: reason })}
        />
      ) : (
        <TextField label="What will you do?" value={draft.text} onChange={(text) => change({ text })} error={errors.text} hint="Such as: Call about the insurance" />
      )}
      {promising && <div className="promising">{promising}</div>}
    </>
  )

  return (
    <>
      <Title>This week's promise</Title>
      <p className="lead">One small thing to aim for until your next check-in. Change it to suit you, or skip it this week.</p>
      <Notices />
      {last && settled && (
        <div className="last-week">
          <p className="hint">Last week: {promiseTitle(last, ledger)}</p>
          <Words said={endWords(last, went, settled).line} />
        </div>
      )}
      <Form save={nav.save} submit={FINISH} end onSubmit={submit} actions={<BackButton nav={nav} />}>
        {/* The words below move with the choice, so these stay in one place to be read out. */}
        <div aria-live="polite" className="unseen">
          {promising}
        </div>
        <div className="card rows">
          <RadioField
            legend="What will you promise?"
            hideLegend
            options={[
              ...ideas.map((idea) => ({
                value: ideaKey(idea),
                label: promiseTitle({ ...idea, text: '' }, ledger),
                hint: idea.reason,
                under: shown === ideaKey(idea) ? fields : undefined,
              })),
              {
                value: OWN,
                label: ideas.length > 0 ? 'Something else' : 'Choose a promise',
                under: shown === OWN ? fields : undefined,
                // It takes the place of an idea that stops standing, so that what is typed under it, and focus, stay.
                id: shown === OWN ? (draft.choice ?? OWN) : OWN,
              },
              { value: NONE, label: 'No promise this week' },
            ]}
            value={shown}
            onChange={choose}
            error={errors.choice}
          />
        </div>
      </Form>
    </>
  )
}

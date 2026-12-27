import { useState } from 'react'
import { formatDay, todayIn } from '../../../../core/src/dates.js'
import { changeAccess, disconnectAgent, type Access, type Agent } from '../../../../data/agents.js'
import { ACCESS_NAMES, ACCESS_OPTIONS, NEVER } from '../../lib/accessWords.js'
import { useApp } from '../../lib/app.js'
import type { Words as Said } from '../../lib/jobWords.js'
import { agentName } from '../../lib/plainText.js'
import { closeSignIn } from '../../lib/useAgents.js'
import type { usePanel } from '../../lib/usePanel.js'
import { useSave } from '../../lib/useSave.js'
import { RadioField } from '../../ui/fields.js'
import { Form } from '../../ui/Form.js'
import { Panel } from '../../ui/Panel.js'

interface Props {
  agent: Agent
  panel: ReturnType<typeof usePanel<string>>
  /** It is about to be disconnected. */
  onStart: () => void
  /** Loads the list again, then says this. Null when it failed, which the form says itself. */
  onDone: (said: Said | null) => Promise<void>
}

export function AgentRow({ agent, panel, onStart, onDone }: Props) {
  const { today, timezone, readOnly } = useApp()
  const name = agentName(agent.name)
  const day = (at: string) => formatDay(todayIn(timezone, new Date(at)), today)
  const change = `change-${agent.clientId}`
  const end = `end-${agent.clientId}`
  return (
    <li>
      <h3>{name}</h3>
      <p>{ACCESS_NAMES[agent.access]}</p>
      <p className="hint">
        Connected {day(agent.connectedAt)}. {agent.lastChangeAt ? `Last changed something ${day(agent.lastChangeAt)}.` : "It hasn't changed anything."}
      </p>
      <div className="row-actions">
        <button {...panel.opener(change)} className="button text" disabled={readOnly} aria-label={`Change what ${name} may do`}>
          Change
        </button>
        <button {...panel.opener(end)} className="button text" disabled={readOnly} aria-label={`Disconnect ${name}`}>
          Disconnect
        </button>
      </div>
      {panel.open === change && (
        <Panel title={`What may ${name} do?`}>
          <ChangeAccess agent={agent} name={name} onDone={onDone} />
        </Panel>
      )}
      {panel.open === end && (
        <Panel title={`Disconnect ${name}?`}>
          <Disconnect agent={agent} name={name} onStart={onStart} onDone={onDone} onCancel={() => panel.show(null)} />
        </Panel>
      )}
    </li>
  )
}

function ChangeAccess({ agent, name, onDone }: { agent: Agent; name: string; onDone: Props['onDone'] }) {
  const { db } = useApp()
  const save = useSave()
  const [access, setAccess] = useState<Access>(agent.access)
  return (
    <Form
      save={save}
      submit="Save"
      quiet
      disabled={access === agent.access}
      onSubmit={() =>
        void save
          .run({ set: () => changeAccess(db, agent.clientId, access) })
          .then((ok) => onDone(ok ? { tone: 'good', text: access === 'read' ? `${name} can now only look.` : `${name} can now look and make changes.` } : null))
      }
    >
      <RadioField legend="What may it do?" hideLegend options={ACCESS_OPTIONS} value={access} onChange={setAccess} />
      <p>{NEVER}</p>
    </Form>
  )
}

type DisconnectProps = Pick<Props, 'agent' | 'onStart' | 'onDone'> & { name: string; onCancel: () => void }

/** Our own table first: that is what ends its access. Then its sign-in, so that it can't come back without asking. */
function Disconnect({ agent, name, onStart, onDone, onCancel }: DisconnectProps) {
  const { db } = useApp()
  const save = useSave()
  async function disconnect() {
    onStart()
    if (!(await save.run({ set: () => disconnectAgent(db, agent.clientId) }))) return onDone(null)
    const isClosed = await closeSignIn(db.auth, agent.clientId)
    await onDone(
      isClosed
        ? { tone: 'good', text: `${name} is disconnected. It can't see or change anything here.` }
        : { tone: 'warning', text: `${name} can't see or change anything here any more, but its sign-in couldn't be ended. Press "Finish disconnecting" to try that again.` },
    )
  }
  return (
    <Form
      save={save}
      submit="Disconnect"
      onSubmit={() => void disconnect()}
      actions={
        <button type="button" className="button text" onClick={onCancel}>
          Keep it
        </button>
      }
    >
      <p>It loses its access at once. What it changed stays, and so does your log of it. What it has already read stays with the company that runs it.</p>
    </Form>
  )
}

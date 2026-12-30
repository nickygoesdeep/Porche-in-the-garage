import { useState } from 'react'
import { formatDay, todayIn } from '../../../../core/src/dates.js'
import { changeAccess, disconnectAgent, type Access, type Agent } from '../../../../data/agents.js'
import { ACCESS_NAMES, ACCESS_OPTIONS, NEVER } from '../../lib/accessWords.js'
import type { AccountTools } from '../../lib/accountTools.js'
import type { Words as Said } from '../../lib/jobWords.js'
import { agentName } from '../../lib/plainText.js'
import { closeSignIn } from '../../lib/useAgents.js'
import type { usePanel } from '../../lib/usePanel.js'
import { useSaveWith } from '../../lib/useSave.js'
import { RadioField } from '../../ui/fields.js'
import { Form } from '../../ui/Form.js'
import { Panel } from '../../ui/Panel.js'

interface Props {
  tools: AccountTools
  agent: Agent
  panel: ReturnType<typeof usePanel<string>>
  /** It is about to be disconnected. */
  onStart: () => void
  /** Loads the list again, then says this. Null when it failed, which the form says itself. */
  onDone: (said: Said | null) => Promise<void>
}

export function AgentRow({ tools, agent, panel, onStart, onDone }: Props) {
  const { today, timezone } = tools
  // Taking access away touches nothing in the ledger, so it never waits for a save that is in doubt.
  const readOnly = tools.isOffline || (tools.writer.saving && !tools.writer.unconfirmed)
  const name = agentName(agent.name)
  const day = (at: string) => formatDay(todayIn(timezone, new Date(at)), today)
  const last = agent.lastChange
  const change = `change-${agent.clientId}`
  const end = `end-${agent.clientId}`
  return (
    <li>
      <h3>{name}</h3>
      <p>{ACCESS_NAMES[agent.access]}</p>
      <p className="hint">
        Connected {day(agent.connectedAt)}.{' '}
        {!last ? "You haven't approved anything from it."
          : last.isDirect ? `It last changed something itself on ${day(last.at)}.`
          : `You last approved something from it on ${day(last.at)}.`}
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
          <ChangeAccess tools={tools} readOnly={readOnly} agent={agent} name={name} onDone={onDone} />
        </Panel>
      )}
      {panel.open === end && (
        <Panel title={`Disconnect ${name}?`}>
          <Disconnect tools={tools} readOnly={readOnly} agent={agent} name={name} onStart={onStart} onDone={onDone} onCancel={() => panel.show(null)} />
        </Panel>
      )}
    </li>
  )
}

/** An AI's app often keeps the list of tools it got when a conversation began, or when it was connected. */
const HOW_TO_START = "Start a new conversation with it. If it still can't suggest, disconnect it and connect it again in the AI's app."

type ChangeProps = Pick<Props, 'tools' | 'agent' | 'onDone'> & { readOnly: boolean; name: string }

function ChangeAccess({ tools, readOnly, agent, name, onDone }: ChangeProps) {
  const { db } = tools
  const [access, setAccess] = useState<Access>(agent.access)
  const isRaising = access === 'suggest' && agent.access !== 'suggest'
  const save = useSaveWith({ ...tools, isApart: !isRaising })
  const mustWait = isRaising && tools.writer.unconfirmed !== null
  return (
    <Form
      save={save}
      submit="Save"
      readOnly={readOnly}
      quiet
      disabled={access === agent.access || mustWait}
      onSubmit={() =>
        void save
          .run({ set: () => changeAccess(db, agent.clientId, access) })
          .then((ok) => onDone(ok ? { tone: 'good', text: access === 'read' ? `${name} can now only look.` : `${name} can now look and suggest. ${HOW_TO_START}` } : null))
      }
    >
      <RadioField legend="What may it do?" hideLegend options={ACCESS_OPTIONS} value={access} onChange={setAccess} />
      <p>{NEVER}</p>
      {mustWait && <p className="hint">Letting it suggest has to wait until we know whether your last change was saved.</p>}
    </Form>
  )
}

type DisconnectProps = ChangeProps & Pick<Props, 'onStart'> & { onCancel: () => void }

/** Our own table first: that is what ends its access. Then its sign-in, so that it can't come back without asking. */
function Disconnect({ tools, readOnly, agent, name, onStart, onDone, onCancel }: DisconnectProps) {
  const { db } = tools
  const save = useSaveWith({ ...tools, isApart: true })
  async function disconnect() {
    onStart()
    if (!(await save.run({ set: () => disconnectAgent(db, agent.clientId) }))) return onDone(null)
    const isClosed = await closeSignIn(db.auth, agent.clientId)
    await onDone(
      isClosed
        ? { tone: 'good', text: `${name} is disconnected. It can't see or suggest anything here.` }
        : { tone: 'warning', text: `${name} can't see or suggest anything here any more, but its sign-in couldn't be ended. Press "Finish disconnecting" to try that again.` },
    )
  }
  return (
    <Form
      save={save}
      submit="Disconnect"
      readOnly={readOnly}
      onSubmit={() => void disconnect()}
      actions={
        <button type="button" className="button text" onClick={onCancel}>
          Keep it
        </button>
      }
    >
      <p>It loses its access to your money at once. What you approved stays, and so does your log of it. Anything it suggested stays for you to decide. What it has already read stays with the company that runs it.</p>
    </Form>
  )
}

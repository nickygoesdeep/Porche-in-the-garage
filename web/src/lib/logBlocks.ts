import type { AgentCall, CallGroup } from '../../../data/agentLog.js'

/** What stands together in the log: one call by itself, or those of one piece of work. */
export interface Block {
  /** The call's id, or the group's. */
  id: string
  /** Set when there is more than one, so that they can be undone together. */
  group: CallGroup | null
  calls: AgentCall[]
}

/** In the order of the newest in each. `held` is a group that was undone just now, which stays one whatever is left of it. */
export function toBlocks(calls: AgentCall[], held: string | null): Block[] {
  const byGroup = new Map<string, AgentCall[]>()
  for (const call of calls) {
    const id = call.group?.id ?? call.id
    const known = byGroup.get(id)
    if (known) known.push(call)
    else byGroup.set(id, [call])
  }
  return [...byGroup].map(([id, those]) => {
    const { group } = those[0]!
    const isGroup = group !== null && (those.length > 1 || group.approved.length > 1 || id === held)
    return { id: isGroup ? id : those[0]!.id, group: isGroup ? group : null, calls: those }
  })
}

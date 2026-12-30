import type { CallToolResult, Tool as ToolInfo } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { LoadError, loadAccess } from '../../data/loadLedger.js'
import { WriteError, type WriteErrorCode } from '../../data/writes.js'
import { READ_TOOLS } from './readTools.js'
import { listSuggestions, withdrawSuggestionTool } from './suggestionTools.js'
import { CHANGED_SINCE, EQUATION, LOOK_FIRST, ToolError, UNTRUSTED, type Caller, type Tool } from './tool.js'
import { WRITE_TOOLS } from './writeTools.js'

const TOOLS: Tool[] = [...READ_TOOLS, listSuggestions, ...WRITE_TOOLS, withdrawSuggestionTool]

/** For the AI, once, when it connects. */
export const INSTRUCTIONS = `This app gives every dollar the person already has a job. ${EQUATION} ${UNTRUSTED} Amounts you send are whole US cents: 1250 is $12.50. Nothing here moves real money. Nothing you send changes anything until the person approves it in the app: say that it is waiting for them, never that it is done. ${LOOK_FIRST} Don't give personalised investment advice.`

const READ_ONLY = 'This connection is read-only. You can change that in Settings.'
const DISCONNECTED = "This app isn't connected any more, so nothing can be seen or suggested. The person can connect it again. This does not mean they have no money or accounts."
const KEY_USED = 'This key was used before, with other details, for something since undone or deleted, or for something that was already saved, so nothing was suggested. Look in the ledger before you use a new key, and use one only if the person wants this suggested now.'
const BROKEN = 'Something went wrong on our side. Read how things are now before you try again.'

/** Where the app's own words, meant for a person at a screen, wouldn't help an AI. */
const WORDS: Partial<Record<WriteErrorCode, string>> = {
  key_reused: KEY_USED,
  cancelled: KEY_USED,
  figures_changed: 'The figures have changed since you last read them, so nothing was suggested. Read them again, then decide.',
  changed_since: CHANGED_SINCE,
  too_many: 'There are too many suggestions waiting, or too many were sent today. The person can decide on some first, or you can withdraw some of yours. If that does not help, go on tomorrow.',
  already_decided: 'That was already decided, so it was left as it is.',
  failed: "We couldn't confirm that your suggestion arrived, or was taken back. Send exactly the same call again: it can't be done twice.",
}

const PING: ToolInfo = {
  name: 'ping',
  title: 'Check the connection',
  description: 'Checks the connection. Returns the client id this AI signed in with.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

const infoOf = (t: Tool): ToolInfo => ({
  name: t.name,
  title: t.title,
  description: t.description,
  inputSchema: z.toJSONSchema(t.input, { io: 'input' }) as ToolInfo['inputSchema'],
  // Repeating one is safe because of its key, and none of them changes the person's money. Nothing reaches outside this app.
  annotations: { readOnlyHint: !t.writes, destructiveHint: false, idempotentHint: true, openWorldHint: false },
})
const INFO = TOOLS.map((t) => ({ writes: t.writes, info: infoOf(t) }))

/** What this AI may use. Only a courtesy: `callTool` asks again, and the database decides. */
export async function listTools({ db }: Caller): Promise<ToolInfo[]> {
  const access = await loadAccess(db)
  return [PING, ...INFO.filter((t) => !t.writes || access === 'suggest').map((t) => t.info)]
}

const refusal = (message: string, details: object = {}): CallToolResult => {
  const hasDetails = Object.keys(details).length > 0
  return {
    isError: true,
    content: [{ type: 'text', text: message }, ...(hasDetails ? [{ type: 'text' as const, text: JSON.stringify(details) }] : [])],
    structuredContent: { error: message, ...details },
  }
}

/** Why this AI may not use the tool, or null if it may. */
async function whyNot({ db }: Caller, tool: Tool): Promise<string | null> {
  const access = await loadAccess(db)
  if (access !== 'suggest' && access !== 'read') return DISCONNECTED
  return tool.writes && access !== 'suggest' ? READ_ONLY : null
}

/** What doesn't fit, by the names of our own fields. What was sent is never quoted, nor a field we don't have. */
const problemsIn = (error: z.ZodError) =>
  error.issues.slice(0, 5).map(({ code, path, message }) => ({
    field: path.map((part) => (typeof part === 'number' ? `[${part}]` : `.${String(part)}`)).join('').replace(/^\./, ''),
    problem: code === 'unrecognized_keys' ? "There is a field here that this tool doesn't have." : message,
  }))

export async function callTool(caller: Caller, name: string, args: unknown): Promise<CallToolResult> {
  if (name === PING.name) return { content: [{ type: 'text', text: caller.clientId }] }
  const tool = TOOLS.find((t) => t.name === name)
  if (!tool) return refusal('There is no tool with that name.')
  try {
    const refused = await whyNot(caller, tool)
    if (refused) return refusal(refused)
    const input = tool.input.safeParse(args ?? {})
    if (!input.success) return refusal("Some of the details don't fit this tool, so nothing was done.", { problems: problemsIn(input.error) })
    const result = { ...(await tool.run(caller, input.data as never)) }
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }
  } catch (error) {
    return refusal(...(await explain(caller, tool, error)))
  }
}

/** What to tell the AI, and what to record: the tool and a code, never a message, which could quote the person's money. */
async function explain(caller: Caller, tool: Tool, error: unknown): Promise<[message: string, details?: object]> {
  if (error instanceof ToolError) return [error.message, error.details]
  const code = error instanceof WriteError || error instanceof LoadError ? error.code : null
  if (code === 'no_access' || code === 'not_allowed' || code === 'not_found') {
    // Access that ended part way makes everything look forbidden or gone.
    const refused = await whyNot(caller, tool).catch(() => null)
    if (refused) return [refused]
  }
  if (error instanceof WriteError) {
    if (error.code === 'failed') console.error('mcp write not confirmed', tool.name, error.dbCode ?? 'no answer')
    return [WORDS[error.code] ?? error.message]
  }
  console.error('mcp tool failed', tool.name, code ?? (error instanceof Error ? error.name : 'unknown'))
  return [error instanceof LoadError ? error.message : BROKEN]
}

import { useMemo } from 'react'
import type { AiSuggestion } from '../../../../data/aiSuggestions.js'
import { useApp } from '../../lib/app.js'
import { agentName } from '../../lib/plainText.js'
import { count } from '../../lib/signed.js'
import { around, lookAtEach, toItems } from '../../lib/suggestionGroups.js'
import { headline, suggestionWords } from '../../lib/suggestionWords.js'
import { WaitingLink } from './WaitingLink.js'

/** The way to what AIs suggested, while any of it is waiting. Nothing otherwise, whichever AIs are connected. */
export function AiSuggestionsCard() {
  const { suggestions } = useApp().data
  if (suggestions?.length === 0) return null
  if (!suggestions) {
    return (
      <WaitingLink to="/suggestions" title="Suggestions from your AIs">
        <span className="hint">They can't be shown offline.</span>
      </WaitingLink>
    )
  }
  const names = new Set(suggestions.map((s) => agentName(s.agent)))
  const who = names.size === 1 ? `${[...names][0]} has` : 'Your AIs have'
  const only = suggestions.length === 1 ? suggestions[0]! : null
  return (
    <WaitingLink to="/suggestions" title={`${who} ${only ? 'a suggestion' : count(suggestions.length, 'suggestion')}`}>
      {only && <WhatItIs suggestion={only} />} <span className="hint">Nothing happens until you decide.</span>
    </WaitingLink>
  )
}

/** What the only one would do, in the words that head it on its own page. Nothing when this version of the app can't read it. */
function WhatItIs({ suggestion }: { suggestion: AiSuggestion }) {
  const { data, today } = useApp()
  const { ledger, promises } = data
  const title = useMemo(() => {
    const items = toItems([suggestion], new Map())
    const ctx = around(items, promises, today, ledger)
    const look = lookAtEach(items, ledger, ctx).get(suggestion.id)
    return look && headline(look.changes, suggestionWords(look.changes, look.worked, look.on, today, ctx.newJobs))
  }, [suggestion, promises, today, ledger])
  return title ? <span className="hint">{title}</span> : null
}

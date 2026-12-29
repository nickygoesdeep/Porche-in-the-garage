import { useApp } from '../../lib/app.js'
import { agentName } from '../../lib/plainText.js'
import { count } from '../../lib/signed.js'
import { linkTo } from '../../lib/useRoute.js'
import { Icon } from '../../ui/Icon.js'

/** The way to what AIs suggested, while any of it is waiting. Nothing otherwise, whichever AIs are connected. */
export function AiSuggestionsCard() {
  const { suggestions } = useApp().data
  if (suggestions?.length === 0) return null
  if (!suggestions) return <Card title="Suggestions from your AIs" hint="They can't be shown offline." />
  const names = new Set(suggestions.map((s) => agentName(s.agent)))
  return <Card title={`${names.size === 1 ? [...names][0] : 'Your AIs'} left ${count(suggestions.length, 'suggestion')}`} hint="Nothing happens until you decide." />
}

const Card = ({ title, hint }: { title: string; hint: string }) => (
  <a {...linkTo('/suggestions')} className="card to-check">
    <span>
      <strong>{title}</strong>
      <span className="hint">{hint}</span>
    </span>
    <Icon name="next" />
  </a>
)

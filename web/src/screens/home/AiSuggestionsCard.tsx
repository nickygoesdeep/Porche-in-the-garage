import { useApp } from '../../lib/app.js'
import { agentName } from '../../lib/plainText.js'
import { count } from '../../lib/signed.js'
import { linkTo } from '../../lib/useRoute.js'
import { Icon } from '../../ui/Icon.js'

/** The way to what AIs suggested, while any of it is waiting. Nothing otherwise, whichever AIs are connected. */
export function AiSuggestionsCard() {
  const { suggestions } = useApp().data
  if (suggestions.length === 0) return null
  const names = new Set(suggestions.map((s) => agentName(s.agent)))
  return (
    <a {...linkTo('/suggestions')} className="card to-check">
      <span>
        <strong>
          {names.size === 1 ? [...names][0] : 'Your AIs'} left {count(suggestions.length, 'suggestion')}
        </strong>
        <span className="hint">Nothing happens until you decide.</span>
      </span>
      <Icon name="next" />
    </a>
  )
}

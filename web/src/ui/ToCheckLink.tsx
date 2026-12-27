import { count } from '../lib/signed.js'
import { linkTo } from '../lib/useRoute.js'
import { useToCheck } from '../lib/useToCheck.js'
import { Icon } from './Icon.js'

/** The way to whatever is waiting to be looked at, and how much of it there is. Nothing when there is none. */
export function ToCheckLink() {
  const { rows, pairs, bills, total } = useToCheck()
  if (total === 0) return null
  const parts = [
    ...(rows > 0 ? [count(rows, 'transaction')] : []),
    ...(pairs.length > 0 ? [count(pairs.length, 'possible transfer')] : []),
    ...(bills.length > 0 ? [count(bills.length, 'possible bill')] : []),
  ]
  return (
    <a {...linkTo('/activity/check')} className="card to-check">
      <Icon name="warning" />
      <span>
        <strong>Things to check</strong>
        <span className="hint">{parts.join(', ')}</span>
      </span>
      <Icon name="next" />
    </a>
  )
}

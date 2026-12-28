import type { Words as Said } from '../lib/jobWords.js'
import { Icon } from './Icon.js'

/** A status in words, with an icon so that it never rests on colour alone. */
export const Words = ({ said: { text, tone } }: { said: Said }) => (
  <span className={`words ${tone}`}>
    {tone !== 'plain' && <Icon name={tone === 'good' ? 'check' : 'warning'} />}
    <span>{text}</span>
  </span>
)

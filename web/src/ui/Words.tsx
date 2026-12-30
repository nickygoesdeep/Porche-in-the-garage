import type { Words as Said } from '../lib/jobWords.js'
import { Icon, type IconName } from './Icon.js'

const ICONS: Record<Exclude<Said['tone'], 'plain'>, IconName> = { warning: 'warning', soon: 'clock', note: 'note', good: 'check' }

/** A status in words, with an icon so that it never rests on colour alone. */
export const Words = ({ said: { text, tone } }: { said: Said }) => (
  <span className={`words ${tone}`}>
    {tone !== 'plain' && <Icon name={ICONS[tone]} />}
    <span>{text}</span>
  </span>
)

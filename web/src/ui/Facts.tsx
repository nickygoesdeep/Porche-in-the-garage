import type { Fact } from '../lib/agentWords.js'
import { Icon } from './Icon.js'

/** What something was beside what it is, or would be. Nothing when there are none. */
export const Facts = ({ facts }: { facts: Fact[] }) =>
  facts.length === 0 ? null : (
    <dl className="facts">
      {/* Two accounts can have the same name, so a label is not a key. */}
      {facts.map(({ label, before, after }, i) => (
        <div key={i}>
          <dt>{label}</dt>
          <dd>
            {before !== null && (
              <span className="was">
                <span className="unseen">Was </span>
                {before} <Icon name="next" />
                <span className="unseen">Now </span>
              </span>
            )}
            {after}
          </dd>
        </div>
      ))}
    </dl>
  )

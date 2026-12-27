import { Fragment } from 'react'
import type { SaidWords } from '../lib/useSaid.js'
import { Icon } from './Icon.js'

/** What was just saved, in words. Always there, even with nothing to say, so that a change in it is read out. */
export const Said = ({ said }: { said: SaidWords | null }) => (
  <p role="status" className="words good">
    {said && (
      <Fragment key={said.id}>
        <Icon name="check" />
        <span>{said.text}</span>
      </Fragment>
    )}
  </p>
)

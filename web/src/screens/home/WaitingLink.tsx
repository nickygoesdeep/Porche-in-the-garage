import type { ReactNode } from 'react'
import { linkTo, type Route } from '../../lib/useRoute.js'
import { Icon } from '../../ui/Icon.js'

/** One line of what is waiting on Home, which leads to where it is dealt with. */
export const WaitingLink = ({ to, title, children }: { to: Route; title: string; children?: ReactNode }) => (
  <a {...linkTo(to)} className="waiting-link">
    <span>
      <span>{title}</span> {children}
    </span>
    <Icon name="next" />
  </a>
)

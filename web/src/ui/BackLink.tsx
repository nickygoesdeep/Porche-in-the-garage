import { linkTo, type Route } from '../lib/useRoute.js'
import { Icon } from './Icon.js'

export const BackLink = ({ to, children }: { to: Route; children: string }) => (
  <a {...linkTo(to)} className="back">
    <Icon name="back" />
    {children}
  </a>
)

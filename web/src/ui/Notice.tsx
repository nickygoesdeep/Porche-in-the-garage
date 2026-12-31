import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon.js'

interface Props {
  icon: IconName
  children: ReactNode
  /** Buttons or a link, on a line of their own under the words. */
  actions?: ReactNode
}

/** One thing the app itself has to say. `App` repeats its words for screen readers, so it is not read out from here. */
export const Notice = ({ icon, children, actions }: Props) => (
  <div className={icon === 'warning' ? 'notice warning' : 'notice'}>
    <Icon name={icon} />
    {children}
    {actions && <div className="notice-actions">{actions}</div>}
  </div>
)

import type { ReactNode } from 'react'
import { Icon } from './Icon.js'

/** Something that went wrong, read out as soon as it shows. */
export const Problem = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="warning">
    <Icon name="warning" />
    <span>{children}</span>
  </p>
)

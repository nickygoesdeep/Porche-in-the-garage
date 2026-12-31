import type { ReactNode } from 'react'
import { Icon } from './Icon.js'

interface Props {
  children: ReactNode
  /** Something to know or do, when nothing went wrong. */
  isNote?: boolean
}

/** Something that went wrong, read out as soon as it shows. */
export const Problem = ({ children, isNote = false }: Props) => (
  <p role="alert" className={isNote ? 'words note' : 'warning'}>
    <Icon name={isNote ? 'note' : 'warning'} />
    <span>{children}</span>
  </p>
)

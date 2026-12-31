import type { ReactNode } from 'react'

/** The page's one main heading. Focus moves here when the screen changes. */
export const Title = ({ children, className }: { children: ReactNode; className?: string }) => (
  <h1 className={className ? `title ${className}` : 'title'} tabIndex={-1}>
    {children}
  </h1>
)

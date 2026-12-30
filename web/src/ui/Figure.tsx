import type { ReactNode } from 'react'
import { Title } from './Title.js'

interface Props {
  amount: string
  /** Makes it the page's main heading. */
  heading?: boolean
  children: ReactNode
}

/** The one large amount of a screen, over the words that finish its sentence. */
export function Figure({ amount, heading = false, children }: Props) {
  const sentence = (
    <>
      <strong className="amount">{amount}</strong> <span>{children}</span>
    </>
  )
  return heading ? <Title className="figure">{sentence}</Title> : <p className="figure">{sentence}</p>
}

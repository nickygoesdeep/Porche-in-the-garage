import type { ReactNode } from 'react'

interface Props {
  amount: string
  children: ReactNode
}

/** An amount and the words that finish its sentence, for where the element around them is made elsewhere. */
export const FigureWords = ({ amount, children }: Props) => (
  <>
    <strong className="amount">{amount}</strong> <span>{children}</span>
  </>
)

/** The one large amount of a screen, over the words that finish its sentence. */
export const Figure = (props: Props) => (
  <p className="figure">
    <FigureWords {...props} />
  </p>
)

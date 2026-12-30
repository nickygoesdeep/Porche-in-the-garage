import { useEffect, useId, useRef, type ReactNode } from 'react'

interface Props {
  title: string
  /** Opens inside another panel, so it is a grey box there. */
  inset?: boolean | undefined
  children: ReactNode
}

/** A part of a page that opens when asked for. Focus moves to its heading. */
export function Panel({ title, inset, children }: Props) {
  const id = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <section className={inset ? 'panel inset' : 'card panel'} aria-labelledby={id}>
      <h2 id={id} ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {children}
    </section>
  )
}

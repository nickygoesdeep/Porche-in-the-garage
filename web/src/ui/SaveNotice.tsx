import { useRef } from 'react'
import { useFocusNext } from '../lib/focus.js'
import type { Writer } from '../lib/useWriter.js'
import { Icon } from './Icon.js'

/** Says when it isn't known whether something was saved, and passes on news of saves whose form has gone. */
export function SaveNotice({ writer: { unconfirmed, news, checkAgain, dismiss } }: { writer: Writer }) {
  const list = useRef<HTMLDivElement>(null)
  const focusNext = useFocusNext(false)
  const close = (id: string, at: number) => {
    dismiss(id)
    // To the one that takes its place, or the last one left, so that several can be cleared one after another.
    focusNext(() => {
      const left = list.current?.querySelectorAll<HTMLElement>('.dismiss') ?? []
      return left[Math.min(at, left.length - 1)]
    })
  }
  // Two can say the same words, and their buttons still need names of their own.
  const nameOf = (at: number) => {
    const { text } = news[at]!
    const earlier = news.slice(0, at).filter((n) => n.text === text).length
    return `Dismiss: ${text}${earlier > 0 ? ` (${earlier + 1})` : ''}`
  }
  // With nothing in it, it would still take up a gap.
  if (!unconfirmed && news.length === 0) return null
  return (
    <div ref={list} className="notices">
      {unconfirmed && (
        <div className="notice">
          <Icon name="warning" />
          <p>We couldn't confirm that was saved. Most changes have to wait until we know.</p>
          <button className="button outline" disabled={unconfirmed === 'checking'} onClick={checkAgain}>
            Check again
          </button>
        </div>
      )}
      {news.map(({ id, isGood, text }, at) => (
        <div key={id} className="notice">
          <Icon name={isGood ? 'check' : 'warning'} />
          <p>{text}</p>
          <button className="button text dismiss" aria-label={nameOf(at)} onClick={() => close(id, at)}>
            Dismiss
          </button>
        </div>
      ))}
    </div>
  )
}

import { useFocusNext } from '../lib/focus.js'
import type { Writer } from '../lib/useWriter.js'
import { Notice } from './Notice.js'

export const UNKNOWN_WORDS = "We couldn't confirm that was saved. Most changes have to wait until we know."

/** Says when it isn't known whether something was saved, and passes on news of saves whose form has gone. */
export function SaveNotice({ writer: { unconfirmed, news, checkAgain, dismiss } }: { writer: Writer }) {
  const focusNext = useFocusNext(false)
  const close = (pressed: HTMLElement, id: string, at: number) => {
    const all = pressed.closest('.notices')
    dismiss(id)
    // To the one that takes its place, or the last one left, so that several can be cleared one after another.
    focusNext(() => {
      const left = all?.querySelectorAll<HTMLElement>('.dismiss') ?? []
      return left[Math.min(at, left.length - 1)]
    })
  }
  // Two can say the same words, and their buttons still need names of their own.
  const nameOf = (at: number) => {
    const { text } = news[at]!
    const earlier = news.slice(0, at).filter((n) => n.text === text).length
    return `Dismiss: ${text}${earlier > 0 ? ` (${earlier + 1})` : ''}`
  }
  return (
    <>
      {unconfirmed && (
        <Notice
          icon="warning"
          actions={
            <button className="button text" disabled={unconfirmed === 'checking'} onClick={checkAgain}>
              Check again
            </button>
          }
        >
          <p>{UNKNOWN_WORDS}</p>
        </Notice>
      )}
      {news.map(({ id, isGood, text }, at) => (
        <Notice
          key={id}
          icon={isGood ? 'check' : 'warning'}
          actions={
            <button className="button text dismiss" aria-label={nameOf(at)} onClick={(event) => close(event.currentTarget, id, at)}>
              Dismiss
            </button>
          }
        >
          <p>{text}</p>
        </Notice>
      ))}
    </>
  )
}

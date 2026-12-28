import type { Outcome } from '../../../data/settle.js'
import { WriteError } from '../../../data/writes.js'

/** Something to say across the app about a save, because no form is there to say it. */
export interface SaveNews {
  id: string
  isGood: boolean
  text: string
}

const news = (isGood: boolean, text: string): SaveNews => ({ id: crypto.randomUUID(), isGood, text })

/** A save that went through after some doubt. */
export const savedNews = () => news(true, 'We checked: your last change was saved.')

/** A save that failed after its form had gone. A form still there shows the error's own words instead. */
export function failedNews(error: WriteError): SaveNews {
  if (error.rest !== null && error.code === 'unconfirmed') return news(false, `The first part of your last change was saved. ${error.rest}`)
  if (error.rest !== null) return news(false, `Only part of your last change was saved. ${error.rest} Check what's there now.`)
  if (error.code === 'cancelled') return news(false, "Your last change wasn't saved. You can make it again.")
  if (error.code === 'partly_saved') return news(false, "Only part of your last change was saved. Check what's there now.")
  if (error.code === 'unconfirmed') return news(false, error.message)
  return news(false, `Your last change wasn't saved. ${error.message}`)
}

/** The person's own timezone was changed from a notice, which has gone. */
export const timezoneNews = (name: string) => news(true, `Your days now follow ${name} time. Dates you've already saved stay as they are.`)

/** The place in a check-in wasn't kept. It always has the same id, so that it is said once and goes when one is kept. */
export const placeNews = (): SaveNews => ({
  id: 'place',
  isGood: false,
  text: "We couldn't keep your place in the check-in. You can carry on, but another device may start from an earlier step.",
})

/** An answer about the last promise gave way to one from another device, which is the one now shown. */
export const answerNews = (): SaveNews => ({
  id: 'answer',
  isGood: false,
  text: 'Your answer about the promise was changed on another device, so this one was not kept. What you see now is the other one.',
})

/** What became of the saves that were in progress when the app was last closed. */
export function reopenedNews(outcomes: Outcome[]): SaveNews {
  if (outcomes.length === 1) return outcomes[0] === 'saved' ? savedNews() : failedNews(new WriteError('cancelled'))
  if (outcomes.every((o) => o === 'saved')) return news(true, 'We checked: your last changes were saved.')
  const which = outcomes.includes('saved') ? 'some of your last changes' : 'your last changes'
  return news(false, `We checked: ${which} weren't saved. Look at what's there now before making them again.`)
}

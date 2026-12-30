import { useState } from 'react'
import { useApp } from './app.js'
import { useSave, type Save } from './useSave.js'

/**
 * `useSave` for a screen with several things to save, each of which says its own failure. A failure is about the
 * last try only: it goes when anything else is saved, so that it never outlasts that or stands beside the same words.
 */
export function useLatestSave(): Save {
  const save = useSave()
  const { writer } = useApp()
  const [isOld, setOld] = useState(false)
  if (save.busy && isOld) setOld(false)
  if (writer.saving && !save.busy && !isOld) setOld(true)
  return isOld ? { ...save, error: null } : save
}

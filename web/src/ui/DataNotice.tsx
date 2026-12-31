import { Notice } from './Notice.js'

const when = (time: number) =>
  new Date(time).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

interface Props {
  stale: 'offline' | 'failed' | null
  loadedAt: number
  onRetry: () => void
}

export const staleWords = (stale: 'offline' | 'failed', loadedAt: number) =>
  `${stale === 'offline' ? "You're offline." : "Your money couldn't be loaded again."} Last loaded ${when(loadedAt)}. You can look, but not change anything.`

/** Says when the figures on screen are from an earlier load. */
export function DataNotice({ stale, loadedAt, onRetry }: Props) {
  if (!stale) return null
  const again = (
    <button className="button text" onClick={onRetry}>
      Try again
    </button>
  )
  return (
    <Notice icon={stale === 'offline' ? 'offline' : 'warning'} actions={stale === 'failed' && again}>
      <p>{staleWords(stale, loadedAt)}</p>
    </Notice>
  )
}

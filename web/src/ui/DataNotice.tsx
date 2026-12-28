import { Icon } from './Icon.js'

const when = (time: number) =>
  new Date(time).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

interface Props {
  stale: 'offline' | 'failed' | null
  loadedAt: number
  onRetry: () => void
}

/** Says when the figures on screen are from an earlier load. */
export function DataNotice({ stale, loadedAt, onRetry }: Props) {
  if (!stale) return null
  return (
    <div className="notice">
      <Icon name={stale === 'offline' ? 'offline' : 'warning'} />
      <p>
        {stale === 'offline' ? "You're offline." : "Your money couldn't be loaded again."} Last loaded {when(loadedAt)}. You can look,
        but not change anything.
      </p>
      {stale === 'failed' && (
        <button className="button outline" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}

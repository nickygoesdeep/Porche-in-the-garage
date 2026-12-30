import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useState } from 'react'
import { APP_NAME } from '../../../core/src/config.js'
import type { BlockItem } from '../lib/blockLayout.js'
import { continueWithGoogle } from '../lib/signIn.js'
import { useIsWide } from '../lib/useIsWide.js'
import { routeNow } from '../lib/useRoute.js'
import { usePageReturn } from '../lib/usePageReturn.js'
import { BrandTop } from '../ui/BrandTop.js'
import { Icon } from '../ui/Icon.js'
import { LegalLinks } from '../ui/LegalLinks.js'
import { MoneyMap } from '../ui/MoneyMap.js'
import { Title } from '../ui/Title.js'

/** Invented figures. */
const EXAMPLE: BlockItem[] = [
  { id: 'fund', label: 'Emergency fund', amount: 215_000, kind: 'goal' },
  { id: 'rent', label: 'Rent', amount: 140_000, kind: 'bill' },
  { id: 'groceries', label: 'Groceries', amount: 48_000, kind: 'spending' },
  { id: 'free', label: 'No job yet', amount: 41_200, kind: 'free' },
]

/** The account was just deleted, and this is how far clearing this device has come. */
export type Deleted = 'clearing' | 'cleared' | 'not_cleared'

const THIS_DEVICE: Record<Deleted, string> = {
  clearing: '',
  cleared: ' This device has been cleared too.',
  not_cleared: " This device couldn't be cleared completely, so delete this site's data in your browser's settings.",
}

/** The public page. `db` is null on a site that has no database set up. */
export function Landing({ db, error, deleted = null, isUnsure = false }: { db: SupabaseClient | null; error: string | null; deleted?: Deleted | null; isUnsure?: boolean }) {
  const [failure, setFailure] = useState(error)
  const [leaving, setLeaving] = useState(false)
  const isWide = useIsWide()
  usePageReturn(useCallback(() => setLeaving(false), []))

  async function signIn() {
    if (!db) return
    setLeaving(true)
    setFailure(null)
    // Back to the screen they opened, such as from a reminder.
    const problem = await continueWithGoogle(db.auth, `${window.location.origin}${routeNow()}`)
    if (problem === null) return
    setFailure(problem)
    setLeaving(false)
  }

  return (
    <>
      <BrandTop />
      <main className="page landing">
        <div>
          {deleted && (
            <p role="alert" className="notice words good">
              <Icon name="check" />
              <span>
                Your account is deleted, with everything in it.
                {THIS_DEVICE[deleted]}
              </span>
            </p>
          )}
          {isUnsure && !deleted && (
            <p role="alert" className="notice words warning">
              <Icon name="warning" />
              <span>We couldn't confirm that your account was deleted. If you sign in again and your money is still here, it wasn't.</span>
            </p>
          )}
          <Title>Know what your money is for</Title>
          <p className="lead">Find what's still free, and check in once a week for about three minutes.</p>
          {db ? (
            <button className="button" disabled={leaving} onClick={() => void signIn()}>
              Continue with Google
            </button>
          ) : (
            <p role="alert" className="warning">
              <Icon name="warning" />
              <span>Sign-in is not set up on this site yet.</span>
            </p>
          )}
          {failure && (
            <p role="alert" className="warning">
              <Icon name="warning" />
              <span>{failure}</span>
            </p>
          )}
          <p className="hint">You type in your balances. {APP_NAME} never connects to your bank or moves your money.</p>
          {isWide && <LegalLinks />}
        </div>
        <figure>
          <MoneyMap items={EXAMPLE} place="front" />
          <figcaption className="hint">An example. The bigger the amount, the bigger the block.</figcaption>
        </figure>
        {!isWide && <LegalLinks />}
      </main>
    </>
  )
}

import type { SupabaseClient } from '@supabase/supabase-js'
import { useState } from 'react'
import { APP_NAME } from '../../../core/src/config.js'
import type { BlockItem } from '../lib/blockLayout.js'
import { continueWithGoogle } from '../lib/signIn.js'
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

/** The public page. `db` is null on a site that has no database set up. */
export function Landing({ db, error, isDeleted }: { db: SupabaseClient | null; error: string | null; isDeleted?: boolean }) {
  const [failure, setFailure] = useState(error)
  const [leaving, setLeaving] = useState(false)

  async function signIn() {
    if (!db) return
    setLeaving(true)
    setFailure(null)
    const problem = await continueWithGoogle(db.auth, `${window.location.origin}/`)
    if (problem === null) return
    setFailure(problem)
    setLeaving(false)
  }

  return (
    <main className="page landing">
      <div>
        <p className="brand">{APP_NAME}</p>
        {isDeleted && (
          <p role="alert" className="notice words good">
            <Icon name="check" />
            <span>Your account is deleted, with everything in it. This device has been cleared too.</span>
          </p>
        )}
        <Title>Give every dollar a job</Title>
        <p className="lead">
          See what your money is for, find what's still free, and check in once a week for about three minutes.
        </p>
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
        <LegalLinks />
      </div>
      <figure>
        <MoneyMap items={EXAMPLE} />
        <figcaption className="hint">An example. The bigger the amount, the bigger the block.</figcaption>
      </figure>
    </main>
  )
}

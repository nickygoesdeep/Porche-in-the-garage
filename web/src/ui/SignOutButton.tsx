import type { SupabaseClient } from '@supabase/supabase-js'
import { signOut } from '../lib/useSession.js'

/** Works without a connection too, so nobody is left signed in on a shared device. */
export function SignOutButton({ db, quiet = false }: { db: SupabaseClient; quiet?: boolean }) {
  return (
    <button className={quiet ? 'button text' : 'button outline'} onClick={() => void signOut(db.auth)}>
      Sign out
    </button>
  )
}

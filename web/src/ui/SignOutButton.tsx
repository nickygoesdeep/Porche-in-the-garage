import { signOut } from '../lib/useSession.js'
import { useApp } from '../lib/app.js'

/** Works without a connection too, so nobody is left signed in on a shared device. */
export function SignOutButton({ quiet = false }: { quiet?: boolean }) {
  const { db } = useApp()
  return (
    <button className={quiet ? 'button text' : 'button outline'} onClick={() => void signOut(db.auth)}>
      Sign out
    </button>
  )
}

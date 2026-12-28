/** "Change studio" on the sign-in screen, in the iPhone app only. */
import { Button } from '@ryozan/ui'
import { useAuthStore } from '../stores/auth'
import { shell } from './bridge'
import './native.css'

/** Sign out here and go back to the studio picker. */
// eslint-disable-next-line react-refresh/only-export-components
export async function leaveStudio(): Promise<void> {
  await shell.leaveStudio()
  localStorage.clear()
  window.location.assign('/')
}

export default function SwitchStudio() {
  const signedIn = useAuthStore((s) => s.isAuthenticated)
  // A brand's own app has one studio; and once signed in, the gate owns the screen.
  if (signedIn || import.meta.env.VITE_NATIVE_STUDIO_URL) return null
  return (
    <div className="native-switch-studio">
      <Button variant="outline" size="sm" onClick={() => void leaveStudio()}>Change studio</Button>
    </div>
  )
}

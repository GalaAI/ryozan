/**
 * Keeps this phone's push registration in step with who is signed in.
 *
 * Apple can change a phone's token, so it is sent again on every start. Signing
 * out stops delivery at once, so the next person holding the phone never sees
 * the last one's messages on the lock screen.
 */
import { useAuthStore } from '../stores/auth'
import { shell } from './bridge'
import { isPhonePushOn, registerPushNotifications, refreshPhonePush } from '../lib/pushNotifications'

export async function startPushSession(): Promise<void> {
  await refreshPhonePush()
  const sync = (signedIn: boolean) => {
    if (signedIn) {
      if (isPhonePushOn()) void registerPushNotifications().catch(() => undefined)
    } else {
      void shell.unregisterPush().catch(() => undefined)
    }
  }
  if (useAuthStore.getState().isAuthenticated) sync(true)
  useAuthStore.subscribe((state, before) => {
    if (state.isAuthenticated !== before.isAuthenticated) sync(state.isAuthenticated)
  })
}

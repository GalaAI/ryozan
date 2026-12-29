/** The one question before the AI helpers can read anything. Mounted by native/main.tsx. */
import { useEffect, useSyncExternalStore } from 'react'
import { Button, PageTitle } from '@ryozan/ui'
import { isAskingForAiConsent, saveAiConsent, subscribeAiConsent } from './ai-consent'

export default function AiConsentSheet() {
  const open = useSyncExternalStore(subscribeAiConsent, isAskingForAiConsent)
  // The person was typing when this came up: put the keyboard away so all of it can be read.
  useEffect(() => {
    if (open && document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }, [open])
  if (!open) return null
  return (
    <div className="native-screen native-screen--over" role="dialog" aria-modal="true" aria-label="Use the AI helpers?">
      <div className="native-stack">
        <PageTitle as="h2">Use the AI helpers?</PageTitle>
        <p className="native-copy">
          Gala and the other helpers are AI. When you use them, your message, any photo you add, your name and the
          bookings they need are sent to the AI company this studio uses, so it can write an answer.
        </p>
        <p className="native-copy">You can change this any time under App and privacy. Everything else works either way.</p>
        <Button variant="primary" size="lg" fullWidth onClick={() => saveAiConsent(true)}>Allow AI helpers</Button>
        <Button variant="outline" size="lg" fullWidth onClick={() => saveAiConsent(false)}>Not now</Button>
      </div>
    </div>
  )
}

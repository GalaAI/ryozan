/**
 * Permission before anything personal goes to an AI company.
 *
 * Apple's App Review Guideline 5.1.2(i) asks for it in plain words before the
 * first send, so in the app every request that feeds the AI helpers stops here
 * until the person has said yes. Saying no leaves the rest of the app working.
 * One answer per studio, kept on this phone, changeable on the App and privacy page.
 */
import { serverOrigin } from '../lib/app-origin.ts'

export type AiConsent = 'granted' | 'declined' | 'unasked'

const KEY = 'ryozan_ai_consent'
/** Bump when what is shared, or with whom, changes: everyone is asked again. */
const VERSION = 1
const listeners = new Set<() => void>()
let asking = false

export function readAiConsent(): AiConsent {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { version?: number; origin?: string; answer?: string } | null
    if (saved?.version !== VERSION || saved.origin !== serverOrigin()) return 'unasked'
    return saved.answer === 'granted' ? 'granted' : 'declined'
  } catch {
    return 'unasked'
  }
}

export function saveAiConsent(granted: boolean): void {
  localStorage.setItem(KEY, JSON.stringify({ version: VERSION, origin: serverOrigin(), answer: granted ? 'granted' : 'declined' }))
  asking = false
  listeners.forEach((listener) => listener())
}

export function askForAiConsent(): void {
  asking = true
  listeners.forEach((listener) => listener())
}

export function subscribeAiConsent(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const isAskingForAiConsent = () => asking

/** Requests whose body the studio's server passes to an AI model. Reads never are. */
const AI_WRITES = /^\/api\/v1\/(?:(?:gala|ai)\/|.*\/(?:gala|gala-assist|assist)\/?$|studio\/site\/ask$|scrolls\/categories\/interpret$|flash\/.*\/(?:segment|identify)$)/

export function sendsToAi(url: string, method: string): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) return false
  try {
    return AI_WRITES.test(new URL(url, 'https://studio.invalid').pathname)
  } catch {
    return false
  }
}

/** Wrap fetch so an AI request without a yes is answered here and never leaves the phone. */
export function installAiConsentGuard(): void {
  const send = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    if (sendsToAi(url, method) && readAiConsent() !== 'granted') {
      askForAiConsent()
      return Response.json(
        { detail: 'The AI helpers are off until you allow them. Allow them, then send this again.' },
        { status: 403 },
      )
    }
    return send(input, init)
  }
}

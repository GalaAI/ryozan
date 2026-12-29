/**
 * Entry point of the iPhone app (built with `npm run build:native`).
 *
 * It settles which studio this phone belongs to, sets that studio's address,
 * and only then loads the ordinary app: lib/api.ts reads the address once, at
 * import. A brand's own app (one studio, no picker) sets VITE_NATIVE_STUDIO_URL.
 */
import { createRoot } from 'react-dom/client'
import '@ryozan/ui/fonts.css'
import '@ryozan/ui/tokens.css'
import './native.css'
import AiConsentSheet from './AiConsentSheet'
import StudioPicker from './StudioPicker'
import { installAiConsentGuard } from './ai-consent'
import { OPEN_URL_EVENT, shell, type SavedStudio, type ShellState } from './bridge'
import { parseOpenedLink, parseStudioAddress, type OpenedLink } from './studio-address'

// iOS may not treat the app's own pages as a secure site, and then this one is missing.
if (typeof crypto.randomUUID !== 'function') {
  crypto.randomUUID = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }
}

const LOOKUP_TIMEOUT_MS = 12000
const lockedStudio = parseStudioAddress(import.meta.env.VITE_NATIVE_STUDIO_URL ?? '')

/** Ask an address whether it is a Ryozan studio, and what it is called. */
async function lookUpStudio(origin: string): Promise<SavedStudio> {
  let body: { studio_name?: unknown }
  try {
    const response = await fetch(`${origin}/api/v1/studio/settings`, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) })
    if (!response.ok) throw new Error(String(response.status))
    body = await response.json()
  } catch {
    throw new Error('We couldn’t find a studio there. Check the code and your connection.')
  }
  if (typeof body !== 'object' || body === null || !('studio_name' in body)) {
    throw new Error('That address isn’t a Ryozan studio.')
  }
  return { origin, name: typeof body.studio_name === 'string' && body.studio_name.trim() ? body.studio_name.trim() : 'Your studio' }
}

/** Sign-in, drafts and preferences belong to one studio and never follow to another. */
async function switchTo(studio: SavedStudio, previous: SavedStudio | null): Promise<void> {
  if (previous?.origin !== studio.origin) localStorage.clear()
  await shell.saveStudio(studio)
}

async function openApp(studio: SavedStudio, path: string | null): Promise<void> {
  window.__RYOZAN_SERVER_ORIGIN__ = studio.origin
  installAiConsentGuard()
  const signedIn = localStorage.getItem('ryozan_token')
  // A page that reloads or opens another by its address stays there; only a fresh start picks a place.
  const here = window.location.pathname === '/' || window.location.pathname === '/index.html'
    ? null
    : window.location.pathname + window.location.search + window.location.hash
  window.history.replaceState(null, '', (path && path !== '/' ? path : here) ?? (signedIn ? '/dashboard' : '/portal'))

  const overlay = document.createElement('div')
  document.body.append(overlay)
  createRoot(overlay).render(<AiConsentSheet />)
  void shell.clearBadge().catch(() => undefined)
  await import('../main')
  const { startPushSession } = await import('./push-session')
  await startPushSession()
}

function pick(state: ShellState, link: OpenedLink | null, suggested: SavedStudio | null): void {
  const container = document.getElementById('root')!
  const root = createRoot(container)
  root.render(
    <StudioPicker
      recentStudios={state.recentStudios}
      suggested={suggested}
      lookUp={lookUpStudio}
      onChoose={(studio) => {
        void switchTo(studio, state.studio).then(() => {
          root.unmount()
          return openApp(studio, link?.origin === studio.origin ? link.path : null)
        })
      }}
    />,
  )
}

async function start(): Promise<void> {
  // A link that arrives later goes through the same door: the phone holds it, the app starts again.
  window.addEventListener(OPEN_URL_EVENT, () => { window.location.assign('/') })

  // If the phone can't answer, ask for the studio again rather than show a blank screen.
  const state = await shell.state().catch((): ShellState => ({
    studio: null, recentStudios: [], lockEnabled: false, lockKind: 'none', launchUrl: null, appVersion: '',
  }))
  const link = state.launchUrl ? parseOpenedLink(state.launchUrl) : null

  if (lockedStudio) {
    const studio = { origin: lockedStudio, name: state.studio?.name ?? '' }
    await openApp(studio, link?.origin === lockedStudio ? link.path : null)
    return
  }
  if (link && link.origin !== state.studio?.origin) {
    const suggested = await lookUpStudio(link.origin).catch(() => null)
    if (suggested) { pick(state, link, suggested); return }
  }
  if (state.studio) { await openApp(state.studio, link?.origin === state.studio.origin ? link.path : null); return }
  pick(state, null, null)
}

void start()

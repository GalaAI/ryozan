/**
 * Where the studio's server is, as seen from this copy of the app.
 *
 * On the web the page and the API share an origin, so both helpers fall back to
 * it. The iPhone app ships its own pages inside the app and talks to whichever
 * studio the person chose, so src/native/main.tsx sets that studio's origin on
 * window before any of this is imported. See docs/IPHONE_APP.md.
 */
declare global {
  interface Window {
    __RYOZAN_SERVER_ORIGIN__?: string
  }
}

/** Prefix for API and server file requests: '' on the web, the studio's origin in the app. */
export function serverOrigin(): string {
  if (typeof window === 'undefined') return ''
  return window.__RYOZAN_SERVER_ORIGIN__ ?? ''
}

/** Origin for links other people open: never the app's own internal address. */
export function publicOrigin(): string {
  return serverOrigin() || window.location.origin
}

/** True only inside the iPhone app. */
export function isNativeApp(): boolean {
  return serverOrigin() !== ''
}

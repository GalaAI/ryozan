/**
 * Turning what a person types, scans or taps into a studio's web address.
 *
 * Pure, so node tests can load it alone. Only https origins come out of here:
 * the app sends a password to whatever this returns.
 */

/** Studios that live under this domain can be typed as one word. */
export const STUDIO_DOMAIN = 'ryozan.app'

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const RESERVED = new Set(['www', 'api', 'app', 'admin', 'mail'])

/** "moth" or "https://studio.example.com/anything" to "https://host", or null. */
export function parseStudioAddress(input: string): string | null {
  const text = input.trim().toLowerCase()
  if (!text) return null
  if (LABEL.test(text)) return RESERVED.has(text) ? null : `https://${text}.${STUDIO_DOMAIN}`

  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const labels = url.hostname.split('.')
  // A real public hostname: no bare names, no IP addresses.
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label)) || /^\d+$/.test(labels[labels.length - 1])) return null
  return `https://${url.hostname}`
}

export interface OpenedLink {
  origin: string
  /** Path to open inside the app, with its query and fragment. */
  path: string
}

/** A link the phone handed to the app, like an invite or a quote. */
export function parseOpenedLink(link: string): OpenedLink | null {
  const origin = parseStudioAddress(link)
  if (!origin) return null
  try {
    const url = new URL(link.trim())
    const path = `${url.pathname}${url.search}${url.hash}`
    return { origin, path: path.startsWith('//') ? '/' : path }
  } catch {
    return null
  }
}

/** The address without its scheme, for display. */
export function studioHost(origin: string): string {
  return origin.replace(/^https:\/\//, '')
}

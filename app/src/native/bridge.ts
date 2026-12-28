/**
 * The iPhone app's own features, as the web code sees them.
 *
 * The Swift side is ios/App/App/RyozanShellPlugin.swift. Capacitor injects
 * window.Capacitor before the page loads, so nothing is imported here and the
 * web build carries no native code. Every call is safe on the web: it reports
 * "not available" instead of failing.
 */
export interface SavedStudio {
  origin: string
  name: string
}

export type PushPermission = 'granted' | 'denied' | 'default'
export type LockKind = 'faceID' | 'touchID' | 'passcode' | 'none'

export interface ShellState {
  studio: SavedStudio | null
  recentStudios: SavedStudio[]
  lockEnabled: boolean
  lockKind: LockKind
  /** The link that opened the app, handed over once. */
  launchUrl: string | null
  appVersion: string
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean
  nativePromise?: (plugin: string, method: string, options?: unknown) => Promise<unknown>
}

const PLUGIN = 'RyozanShell'
/** Fired on window by the Swift side when a link opens the app while it is running. */
export const OPEN_URL_EVENT = 'ryozanOpenUrl'

function capacitor(): CapacitorGlobal | undefined {
  return (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor
}

export function hasShell(): boolean {
  const cap = capacitor()
  return Boolean(cap?.isNativePlatform?.() && cap.nativePromise)
}

async function call<T>(method: string, options: Record<string, unknown> = {}): Promise<T> {
  const cap = capacitor()
  if (!cap?.nativePromise) throw new Error('This only works in the iPhone app.')
  return await cap.nativePromise(PLUGIN, method, options) as T
}

export const shell = {
  state: () => call<ShellState>('getState'),
  saveStudio: (studio: SavedStudio) => call<void>('saveStudio', { ...studio }),
  /** Forget the current studio; it stays in the recent list. */
  leaveStudio: () => call<void>('leaveStudio'),
  /** Turning the lock on or off asks for Face ID or the passcode first. */
  setLock: (enabled: boolean) => call<{ lockEnabled: boolean }>('setLock', { enabled }),
  pushPermission: () => call<{ permission: PushPermission }>('pushPermission'),
  /** Asks once, then returns this phone's Apple push token. */
  registerPush: () => call<{ token: string }>('registerPush'),
  unregisterPush: () => call<void>('unregisterPush'),
  clearBadge: () => call<void>('clearBadge'),
}

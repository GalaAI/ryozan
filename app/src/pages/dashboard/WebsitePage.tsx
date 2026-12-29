/**
 * WebsitePage: the owner builds the studio's website at /dashboard/website.
 *
 * The screen itself is SiteBuilder in @ryozan/ui. This page loads the draft, keeps every change (visitors see
 * nothing new until Publish), stores pictures, and passes what the owner says to Gala, who answers with a changed draft. Server contract: api/app/api/v1/endpoints/studio.py.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { carryChange, SiteBuilder, siteGaps, startingSite, type SiteAgentTurn, type SiteData } from '@ryozan/ui'
import { useSiteContent } from '../../hooks/useSiteContent'
import { refreshStudioSettings, useStudioSettings } from '../../hooks/useStudioSettings'
import { studio } from '../../lib/api'
import { publicOrigin } from '../../lib/app-origin'
import { siteShop } from '../../lib/studio-website'
import { ROUTES } from '../../lib/routes'

const SAVE_AFTER_MS = 900

const reason = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback)

export default function WebsitePage() {
  const navigate = useNavigate()
  const { settings, loaded } = useStudioSettings()
  const { artists, flash } = useSiteContent()
  const [site, setSite] = useState<SiteData | null>(null)
  const [live, setLive] = useState(false)
  const [changed, setChanged] = useState(false)
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [problem, setProblem] = useState('')
  const [agentReady, setAgentReady] = useState(false)
  const [asking, setAsking] = useState(false)
  const [turns, setTurns] = useState<SiteAgentTurn[]>([])
  // The page before and after each change Gala made, for its Undo.
  const steps = useRef(new Map<string, { before: SiteData; after: SiteData }>())
  const newest = useRef<SiteData | null>(null)
  // The newest site not yet saved. Saves run one at a time, so an older one can never land last.
  const unsaved = useRef<SiteData | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const running = useRef<Promise<void> | null>(null)
  const shop = siteShop(settings)

  useEffect(() => {
    if (!loaded || site) return
    let active = true
    studio.getEditableSite().then((answer) => {
      if (!active) return
      setLive(answer.is_live)
      setChanged(answer.has_changes || !answer.is_live)
      setAgentReady(answer.agent_ready)
      const first = answer.draft ?? startingSite(siteShop(settings), {
        hero: settings.site.hero_image_url, gallery: settings.site.gallery_image_urls,
      })
      newest.current = first
      setSite(first)
    }).catch((error: unknown) => { if (active) setProblem(reason(error, 'Your website did not load. Try again.')) })
    return () => { active = false }
  }, [loaded, settings, site])

  const save = useCallback((): Promise<void> => {
    clearTimeout(timer.current)
    running.current ??= (async () => {
      setSaving(true)
      try {
        while (unsaved.current) {
          const next = unsaved.current
          unsaved.current = null
          try {
            await studio.saveSiteDraft(next)
            setProblem('')
          } catch (error: unknown) {
            unsaved.current ??= next
            setProblem(`Not saved. ${reason(error, 'Check your connection.')}`)
            return
          }
        }
      } finally {
        setSaving(false)
        running.current = null
      }
    })()
    return running.current
  }, [])

  const change = (next: SiteData) => {
    newest.current = next
    setSite(next)
    setChanged(true)
    unsaved.current = next
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(), SAVE_AFTER_MS)
  }

  const ask = async (message: string, about: { page: string; part: string | null; photos: string[] }) => {
    const sent = newest.current
    if (!sent || asking) return
    const history = turns.filter((turn, i) => !turn.failed && !turns[i + 1]?.failed).slice(-20).map((turn) => ({
      role: turn.from === 'you' ? 'user' as const : 'assistant' as const,
      text: `${turn.text.slice(0, 3900)}${turn.undone ? ' (The owner undid this change.)' : ''}`,
    }))
    const id = crypto.randomUUID()
    setTurns((all) => [...all, { id: `${id}-you`, from: 'you', text: message }])
    setAsking(true)
    try {
      const answer = await studio.askForSiteChange({ message, site: sent, history, ...about })
      if (answer.site) {
        // Typing by hand goes on while Gala works, so her change lands on the page as it is now.
        const before = newest.current ?? sent
        const after = carryChange(before, sent, answer.site)
        steps.current.set(id, { before, after })
        change(after)
      }
      setTurns((all) => [...all, { id, from: 'gala', text: answer.say, changes: answer.changes }])
    } catch (error: unknown) {
      setTurns((all) => [...all, { id, from: 'gala', failed: true, text: reason(error, 'I did not get that. Your website has not changed. Try again.') }])
    } finally {
      setAsking(false)
    }
  }

  const undo = (id: string) => {
    const step = steps.current.get(id)
    if (!step || !newest.current) return
    steps.current.delete(id)
    change(carryChange(newest.current, step.after, step.before))
    setTurns((all) => all.map((turn) => (turn.id === id ? { ...turn, undone: true } : turn)))
  }

  // Closing the tab with work still unsaved asks first; leaving inside the app saves it.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (unsaved.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      if (unsaved.current) void save()
    }
  }, [save])

  const publish = async () => {
    if (!site) return
    setPublishing(true)
    clearTimeout(timer.current)
    await running.current
    unsaved.current = null
    try {
      await studio.publishSite(site)
      setLive(true)
      setChanged(unsaved.current !== null)
      setProblem('')
      await refreshStudioSettings()
    } catch (error: unknown) {
      unsaved.current ??= site
      setProblem(`Not published. ${reason(error, 'Try again.')}`)
    } finally {
      setPublishing(false)
    }
  }

  if (!site) return problem ? <p role="alert">{problem}</p> : <p role="status">Opening your website…</p>

  const status = problem
    || (publishing ? 'Putting it live.'
      : saving ? 'Saving…'
        : !live ? 'Only you can see this until you publish.'
          : changed ? 'Saved. Visitors still see the last version you published.'
            : 'Live. Visitors see this version.')

  return (
    <div style={{ height: '100dvh', boxSizing: 'border-box', padding: 'env(safe-area-inset-top) 0 env(safe-area-inset-bottom)', background: 'var(--bg-dark)' }}>
      <SiteBuilder
        site={site}
        onChange={change}
        shop={shop}
        artists={artists}
        flash={flash}
        onUpload={studio.uploadSitePhoto}
        onPublish={() => void publish()}
        onBack={() => navigate(ROUTES.DASHBOARD)}
        status={status}
        publishing={publishing}
        canPublish={changed}
        gaps={siteGaps(site, shop)}
        liveHref={live ? `${publicOrigin()}/` : undefined}
        agent={{ ready: agentReady, working: asking, turns, onAsk: (message, about) => void ask(message, about), onUndo: undo }}
      />
    </div>
  )
}

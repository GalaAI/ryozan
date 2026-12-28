/**
 * WebsitePage: the owner builds the studio's website at /dashboard/website.
 *
 * The screen itself is SiteBuilder in @ryozan/ui. This page loads the draft, keeps every change (visitors see
 * nothing new until Publish), and stores pictures. Server contract: api/app/api/v1/endpoints/studio.py.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SiteBuilder, siteGaps, startingSite, type SiteData } from '@ryozan/ui'
import { useSiteContent } from '../../hooks/useSiteContent'
import { refreshStudioSettings, useStudioSettings } from '../../hooks/useStudioSettings'
import { studio } from '../../lib/api'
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
      setSite(answer.draft ?? startingSite(siteShop(settings), {
        hero: settings.site.hero_image_url, gallery: settings.site.gallery_image_urls,
      }))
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
    setSite(next)
    setChanged(true)
    unsaved.current = next
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(), SAVE_AFTER_MS)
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
    <div style={{ height: '100dvh' }}>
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
        liveHref={live ? '/' : undefined}
      />
    </div>
  )
}

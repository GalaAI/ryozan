/**
 * StudioHomePage: `/` and `/p/<page>` when PUBLIC_SITE_MODE=studio.
 *
 * Shows the website the owner built (WebsitePage) once one is published. Until
 * then `/` is the plain page below, made from the studio settings alone.
 *
 * Adapted from the original studio home page: hero, story teaser, the artist
 * roster, studio gallery and the booking call to action, on the same
 * v2-redesign.css classes. The original's hardcoded copy, photos, reviews,
 * FAQ and structured data are gone; every word and image here is a studio
 * setting or a row from GET /artists, and a section without data is not drawn.
 */
import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { Helmet } from 'react-helmet-async'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SitePage, type SiteData } from '@ryozan/ui'
import StudioSiteShell from '../../components/studio-site/StudioSiteShell'
import { useSiteContent } from '../../hooks/useSiteContent'
import { useStudioSettings } from '../../hooks/useStudioSettings'
import { artists as artistsApi, studio, type ArtistSummary, type StudioSettings } from '../../lib/api'
import { artistAvatar, artistSpecialties, heroImageStyle, listedArtists, studioContact, studioName } from '../../lib/studio-site'
import { siteShop } from '../../lib/studio-website'
import NotFoundPage from '../NotFoundPage'

export function StudioHomeView({ settings, artists }: { settings: StudioSettings; artists: ArtistSummary[] }) {
  const name = studioName(settings)
  const { tagline, story_paragraphs: story, hero_image_url: hero, gallery_image_urls: gallery } = settings.site
  const roster = listedArtists(artists)
  const { email } = studioContact(settings)

  return (
    <StudioSiteShell settings={settings} onHome showArtists={roster.length > 0}>
      <Helmet>
        <title>{name}</title>
        {tagline && <meta name="description" content={tagline} />}
        <meta property="og:title" content={name} />
        {tagline && <meta property="og:description" content={tagline} />}
        {hero && <meta property="og:image" content={hero} />}
      </Helmet>

      <section className="hero" style={heroImageStyle(hero) as CSSProperties | undefined}>
        <div className="container hero-content">
          <h1 className="booking-cta-heading serif">{name}</h1>
          {tagline && <p className="subheading">{tagline}</p>}
          <Link to="/book" className="btn btn-primary">Book a session</Link>
        </div>
      </section>

      {story.length > 0 && (
        <section id="about" className="calendar-purpose" aria-labelledby="studio-story-title">
          <div className="container calendar-purpose-grid">
            <div>
              <span className="calendar-purpose-eyebrow">Our story</span>
              <h2 id="studio-story-title">{name}</h2>
            </div>
            <div className="calendar-purpose-copy">
              <p>{story[0]}</p>
              <Link to="/our-story" className="calendar-purpose-link">Read our story <span aria-hidden="true">&rarr;</span></Link>
            </div>
          </div>
        </section>
      )}

      {roster.length > 0 && (
        <section id="artists" aria-labelledby="studio-artists-title">
          <div className="container">
            <div className="section-header">
              <h2 id="studio-artists-title" className="serif">The artists</h2>
            </div>
            <div className="portfolio-grid">
              {roster.map((artist) => {
                const avatar = artistAvatar(artist)
                const styles = artistSpecialties(artist)
                return (
                  <Link key={artist.id} to={`/artist/${encodeURIComponent(artist.slug)}`} aria-label={`${artist.name}, artist profile`}>
                    <div className="portfolio-box">
                      {avatar && <img src={avatar} alt={artist.name} loading="lazy" />}
                    </div>
                    <h3>{artist.name}</h3>
                    {styles && <p className="subheading">{styles}</p>}
                  </Link>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {gallery.length > 0 && (
        <section id="gallery" aria-labelledby="studio-gallery-title">
          <div className="container shop-gallery">
            <div className="section-header">
              <h2 id="studio-gallery-title" className="serif">The studio</h2>
            </div>
            <div className="shop-masonry-grid">
              {gallery.map((url, index) => (
                <div key={url} className="shop-masonry-item">
                  <img src={url} alt={`${name}, photo ${index + 1}`} loading="lazy" />
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section id="booking" aria-labelledby="studio-booking-title">
        <div className="container">
          <div className="booking-cta">
            <span className="booking-cta-eyebrow">Bookings</span>
            <h2 id="studio-booking-title" className="booking-cta-heading serif">Book a session</h2>
            <p className="booking-cta-body">Choose an artist, send your idea and manage the appointment from one account.</p>
            <Link to="/book" className="btn btn-primary booking-cta-btn">Start a booking</Link>
            <p className="booking-cta-aside">
              A question first? <Link to="/ask">Ask the shop</Link>
              {email && <> or write to <a href={`mailto:${email}`}>{email}</a></>}
            </p>
          </div>
        </div>
      </section>
    </StudioSiteShell>
  )
}

/** The website the owner built, or the plain studio page until they publish one. */
export default function StudioHomePage() {
  const { slug = '' } = useParams<{ slug?: string }>()
  const navigate = useNavigate()
  const { settings } = useStudioSettings()
  const { artists: siteArtists, flash } = useSiteContent()
  const [site, setSite] = useState<SiteData | null>()
  const [artists, setArtists] = useState<ArtistSummary[]>([])

  useEffect(() => {
    let active = true
    studio.getSite().then(
      (answer) => { if (active) setSite(answer.site) },
      () => { if (active) setSite(null) },
    )
    artistsApi.list()
      .then((list) => { if (active) setArtists(list) })
      .catch(() => { if (active) setArtists([]) })
    return () => { active = false }
  }, [])

  // Nothing is drawn until the answer is in, so the plain page never flashes before the owner's own.
  if (site === undefined) return null
  if (!site) return slug ? <NotFoundPage /> : <StudioHomeView settings={settings} artists={artists} />

  const page = site.pages.find((candidate) => candidate.slug === slug)
  if (!page) return <NotFoundPage />
  const name = studioName(settings)
  const opening = page.parts.find((part) => part.kind === 'hero')
  const about = opening?.words || settings.site.tagline

  return (
    // Above PublicLayout's page texture: a studio's site carries only its own look.
    <div style={{ position: 'relative', zIndex: 10000 }}>
      <Helmet>
        <title>{slug ? `${page.name} · ${name}` : name}</title>
        {about && <meta name="description" content={about} />}
        <meta property="og:title" content={name} />
        {about && <meta property="og:description" content={about} />}
        {opening?.photo && <meta property="og:image" content={opening.photo} />}
      </Helmet>
      <SitePage
        site={site}
        shop={siteShop(settings)}
        slug={slug}
        artists={siteArtists}
        flash={flash}
        onNavigate={(href, event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
          event.preventDefault()
          navigate(href)
          document.getElementById('root')?.scrollTo?.({ top: 0 })
        }}
      />
    </div>
  )
}

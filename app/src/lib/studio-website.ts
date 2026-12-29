/**
 * Fits what Ryozan already knows about a studio to the website parts in @ryozan/ui: the shop's own details,
 * its artists and its published flash. The builder and the live page both read it here, so they agree.
 */
import type { SiteArtist, SiteFlash, SiteShop } from '@ryozan/ui'
import type { ArtistSummary, FlashManagerDesign, StudioSettings } from './api'
import { artistAvatar, artistSpecialties, listedArtists } from './studio-site'

export function siteShop(settings: StudioSettings): SiteShop {
  return {
    name: settings.studio_name,
    tagline: settings.site.tagline,
    story: settings.site.story_paragraphs,
    address: settings.address,
    phone: settings.contact_phone,
    email: settings.contact_email,
    hours: settings.site.hours,
    links: settings.site.social_links,
  }
}

export function siteArtists(artists: ArtistSummary[]): SiteArtist[] {
  return listedArtists(artists).map((artist) => ({
    slug: artist.slug, name: artist.name, detail: artistSpecialties(artist), photo: artistAvatar(artist),
  }))
}

/** Published pieces that have a picture and are still free to claim. */
export function siteFlash(designs: FlashManagerDesign[]): SiteFlash[] {
  return designs.flatMap((design) => {
    const image = design.preview_url || design.image_url
    if (!image) return []
    const price = Number(design.price)
    return [{
      id: design.id,
      title: design.name || design.ai_suggested_name || 'Flash',
      image,
      price: price > 0 ? `$${price.toLocaleString('en-US')}` : undefined,
    }]
  })
}

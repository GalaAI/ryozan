import { useEffect, useState } from 'react'
import type { SiteArtist, SiteFlash } from '@ryozan/ui'
import { artists as artistsApi, browsePublicFlashStore } from '../lib/api'
import { siteArtists, siteFlash } from '../lib/studio-website'

const FLASH_SHOWN = 6

/** The artists and flash a studio's website lists. One that can't be read leaves its part off the page. */
export function useSiteContent(): { artists: SiteArtist[]; flash: SiteFlash[] } {
  const [artists, setArtists] = useState<SiteArtist[]>([])
  const [flash, setFlash] = useState<SiteFlash[]>([])

  useEffect(() => {
    let active = true
    artistsApi.list().then((list) => { if (active) setArtists(siteArtists(list)) }, () => undefined)
    browsePublicFlashStore({ limit: FLASH_SHOWN }).then((result) => { if (active) setFlash(siteFlash(result.designs)) }, () => undefined)
    return () => { active = false }
  }, [])

  return { artists, flash }
}

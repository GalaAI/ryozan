// The studio website (PUBLIC_SITE_MODE=studio), rendered to HTML in node.
//
// esbuild (Vite's own bundler) bundles the page views and the settings helpers;
// React and the router load from node_modules. CSS imports are dropped and
// nothing contacts a server: the views take settings and artists as props.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = fileURLToPath(new URL('.', import.meta.url))
const entry = `
  import { createElement as h } from 'react'
  import { renderToStaticMarkup } from 'react-dom/server'
  import { MemoryRouter } from 'react-router-dom'
  import { HelmetProvider } from 'react-helmet-async'
  import { StudioHomeView } from './StudioHomePage'
  import { StudioStoryView } from './StudioStoryPage'
  import { StudioArtistView } from './StudioArtistPage'
  import { SitePage, carryChange, siteEdits, siteGaps, startingSite } from '@ryozan/ui'
  import { siteFlash, siteShop } from '../../lib/studio-website'
  import { normalizeStudioSettings, resolvePublicSiteMode } from '../../lib/studio-settings'
  const page = (element, path = '/') => renderToStaticMarkup(
    h(HelmetProvider, { context: {} }, h(MemoryRouter, { initialEntries: [path] }, element)))
  export const settingsFrom = normalizeStudioSettings
  export { resolvePublicSiteMode }
  export const home = (settings, artists = []) => page(h(StudioHomeView, { settings, artists }))
  export { carryChange, siteEdits, siteFlash, siteGaps, siteShop, startingSite }
  export const built = (props) => renderToStaticMarkup(h(SitePage, { artists: [], flash: [], ...props }))
  export const story = (settings) => page(h(StudioStoryView, { settings }), '/our-story')
  export const artist = (settings, load) => page(h(StudioArtistView, { settings, load }), '/artist/x')
`
// @ryozan/ui ships TypeScript source, so it is bundled; every other package stays external.
const bundleRyozanUi = {
  name: 'bundle-ryozan-ui',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^[^./]/ }, (args) => (args.path.startsWith('@ryozan/ui') ? undefined : { path: args.path, external: true }))
  },
}
const bundled = await build({
  stdin: { contents: entry, resolveDir: here, loader: 'jsx' },
  bundle: true,
  write: false,
  plugins: [bundleRyozanUi],
  format: 'esm',
  platform: 'node',
  jsx: 'automatic',
  loader: { '.css': 'empty' },
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
  logLevel: 'silent',
})
// Written under node_modules so the bundle's bare imports resolve from app/.
const outDir = new URL('../../../node_modules/.cache/studio-site-test/', import.meta.url)
mkdirSync(outDir, { recursive: true })
const outFile = new URL('bundle.mjs', outDir)
writeFileSync(outFile, bundled.outputFiles[0].text)
const site = await import(outFile.href)

// Names, places and domains of the studio this code was forked from. None may
// reach a page that renders from settings.
const LEGACY = /BTTCO|Blind Tiger|\bJustin\b|\bKathryn\b|Greenville|ryozan-studio\.co/i

const empty = site.settingsFrom({ studio_name: '', site: { mode: 'studio' } })
const configured = site.settingsFrom({
  studio_name: 'Lantern Tattoo',
  contact_email: 'hello@lantern.example.test',
  contact_phone: '+1 555 0100',
  address: '1 Example Way',
  site: {
    mode: 'studio',
    tagline: 'Fine line and color by appointment.',
    story_paragraphs: ['We opened in a small room.', 'Now there are three chairs.'],
    hours: ['Tue-Sat 11am-7pm'],
    hero_image_url: 'https://cdn.example.test/front.jpg',
    gallery_image_urls: ['https://cdn.example.test/a.jpg', '/media/b.jpg'],
    social_links: [{ label: 'Instagram', url: 'https://instagram.example.test/lantern' }],
  },
})
const roster = [
  { id: '1', slug: 'ana', name: 'Ana Example', specialty: ['fine line', 'color'], avatar_url: 'https://cdn.example.test/ana.jpg', availability_source: 'none', booking_mode: null },
  { id: '2', slug: '', name: 'No Slug', specialty: null, avatar_url: null, availability_source: 'none', booking_mode: null },
]
const text = html => html.replace(/<[^>]+>/g, ' ')

test('the mode switch picks the studio home only when the studio site is on', () => {
  assert.equal(site.resolvePublicSiteMode(site.settingsFrom({}), 'ryozan.app'), 'product')
  assert.equal(site.resolvePublicSiteMode(empty, 'ryozan.app'), 'studio')
  const hosts = site.settingsFrom({ site: { studio_hosts: ['lantern.example.test'] } })
  assert.equal(site.resolvePublicSiteMode(hosts, 'lantern.example.test'), 'studio')
  assert.equal(site.resolvePublicSiteMode(hosts, 'ryozan.app'), 'product')

  // App.tsx routes `/` through that switch, product landing first.
  const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
  assert.match(app, /<Route index element=\{<Suspended><PublicHome \/><\/Suspended>\} \/>/)
  assert.match(app, /<PublicSiteSwitch product=\{<AppLandingPage \/>\} studio=\{<StudioHomePage \/>\} \/>/)
  assert.match(app, /<PublicSiteSwitch product=\{<NotFoundPage \/>\} studio=\{children\} \/>/)
  assert.match(app, /path="our-story" element=\{<Suspended><StudioOnly><StudioStoryPage \/><\/StudioOnly><\/Suspended>\}/)
  assert.match(app, /path="artist\/:slug" element=\{<Suspended><StudioOnly><StudioArtistPage \/><\/StudioOnly><\/Suspended>\}/)
})

test('empty settings: neutral copy, no empty sections, no original-studio content', () => {
  const pages = [
    site.home(empty),
    site.story(empty),
    site.artist(empty, { status: 'missing' }),
    site.artist(empty, { status: 'loading' }),
  ]
  for (const html of pages) {
    assert.doesNotMatch(html, LEGACY)
    assert.doesNotMatch(html, /<img/, 'no image without an image setting')
    assert.doesNotMatch(html, /mailto:|tel:/)
    assert.match(html, /Tattoo studio/)
  }
  const home = pages[0]
  assert.match(home, /href="\/book"/)
  assert.match(home, /href="\/ask"/)
  for (const id of ['about', 'artists', 'gallery']) assert.doesNotMatch(home, new RegExp(`id="${id}"`), id)
  assert.doesNotMatch(home, /--studio-hero-image/)
  assert.doesNotMatch(home, />Our story</, 'no story link without a story')
  assert.match(pages[1], /has not published its story yet/)
  assert.match(pages[2], /Artist not found/)
})

test('configured settings and artists render as given', () => {
  const home = site.home(configured, roster)
  assert.doesNotMatch(home, LEGACY)
  assert.match(home, /<h1[^>]*>Lantern Tattoo<\/h1>/)
  assert.match(home, /Fine line and color by appointment\./)
  assert.match(home, /--studio-hero-image:url\(&quot;https:\/\/cdn\.example\.test\/front\.jpg&quot;\)/)
  assert.match(home, /We opened in a small room\./)
  assert.doesNotMatch(home, /Now there are three chairs/, 'the home page teases the first paragraph only')
  assert.match(home, /href="\/artist\/ana"/)
  assert.match(home, /src="https:\/\/cdn\.example\.test\/ana\.jpg"/)
  assert.match(home, /fine line · color/)
  assert.doesNotMatch(home, /No Slug/, 'an artist without a slug has no page to link')
  assert.match(home, /src="\/media\/b\.jpg"/)
  assert.match(home, /href="mailto:hello@lantern\.example\.test"/)
  assert.match(home, /href="tel:\+15550100"/)
  assert.match(text(home), /1 Example Way/)
  assert.match(text(home), /Tue-Sat 11am-7pm/)
  assert.match(home, /href="https:\/\/instagram\.example\.test\/lantern"/)

  const story = site.story(configured)
  assert.match(story, /We opened in a small room\./)
  assert.match(story, /Now there are three chairs\./)

  const artist = site.artist(configured, {
    status: 'ready',
    artist: {
      ...roster[0],
      title: 'Resident artist',
      bio: 'Ten years of fine line.\n\nBooks open monthly.',
      instagram_url: 'https://instagram.example.test/ana',
      website_url: 'javascript:alert(1)',
      portfolio_images: ['https://cdn.example.test/p1.jpg', 'https://cdn.example.test/p2.jpg'],
      portfolio_thumbs: { 'https://cdn.example.test/p1.jpg': 'https://cdn.example.test/p1-640.webp' },
    },
  })
  assert.doesNotMatch(artist, LEGACY)
  assert.match(artist, /<h1[^>]*>Ana Example<\/h1>/)
  assert.match(artist, /Resident artist/)
  assert.match(artist, /<p>Ten years of fine line\.<\/p><p>Books open monthly\.<\/p>/)
  assert.match(artist, /src="https:\/\/cdn\.example\.test\/p1-640\.webp"/)
  assert.match(artist, /src="https:\/\/cdn\.example\.test\/p2\.jpg"/)
  assert.match(artist, /href="https:\/\/instagram\.example\.test\/ana"/)
  assert.doesNotMatch(artist, /javascript:/)
})

// ── The website the owner builds ──
const shop = site.siteShop(configured)
const start = site.startingSite(shop, { hero: 'https://cdn.example.test/front.jpg' })
const visitors = { site: start, shop, artists: [{ slug: 'ana', name: 'Ana Example' }] }

test('the first draft is the shop\'s own words, and nothing invented', () => {
  const html = site.built(visitors)
  assert.match(text(html), /Lantern Tattoo/)
  assert.match(text(html), /Fine line and color by appointment\./)
  assert.match(text(html), /We opened in a small room\./)
  assert.match(text(html), /1 Example Way/)
  assert.match(html, /href="\/artist\/ana"/)
  assert.match(html, /href="\/book"/)
  assert.match(html, /href="\/privacy"/)
  assert.equal(html.match(/<h1/g).length, 1)
  assert.doesNotMatch(html, LEGACY)
  assert.doesNotMatch(html, /class="rz-(pick|empty)"/)
})

test('an empty part is left out for visitors and explained to the owner', () => {
  const { site: withFaq } = site.siteEdits.addPart(start, 0, 'faq')
  assert.doesNotMatch(text(site.built({ ...visitors, site: withFaq })), /Before you come in|Add a question/)
  assert.match(text(site.built({ ...visitors, site: withFaq, editing: { picked: null, onPick() {} } })), /Add a question and your answer/)
})

test('parts and pages move, rename and leave without touching the rest', () => {
  const ids = (doc, page = 0) => doc.pages[page].parts.map((part) => part.id)
  const moved = site.siteEdits.movePart(start, 0, 'booking-1', -1)
  assert.deepEqual(ids(moved), ['hero-1', 'story-1', 'booking-1', 'artists-1', 'visit-1'])
  assert.deepEqual(ids(site.siteEdits.movePart(start, 0, 'hero-1', -1)), ids(start))
  const two = site.siteEdits.addPage(site.siteEdits.addPage(start, 'After care'), 'After care!')
  assert.deepEqual(two.pages.map((page) => page.slug), ['', 'after-care', 'after-care-2'])
  assert.equal(site.siteEdits.renamePage(two, 1, 'Healing').pages[1].slug, 'after-care')
  assert.equal(site.siteEdits.removePage(two, 0), two)
  assert.match(site.built({ ...visitors, site: two, slug: 'after-care' }), /aria-current="page" href="\/p\/after-care"/)
  assert.deepEqual(site.siteGaps(two, shop), ['After care has nothing on it yet.', 'After care! has nothing on it yet.'])
})

test('what the owner types is shown as text, never run', () => {
  const doc = site.siteEdits.part(start, 'hero-1', { title: '<img src=x onerror=alert(1)>' })
  assert.match(site.built({ ...visitors, site: doc }), /&lt;img src=x onerror=alert\(1\)&gt;/)
})

test('flash without a picture is not listed', () => {
  assert.deepEqual(site.siteFlash([
    { id: '1', name: 'Moth', image_url: 'https://cdn.example.test/m.jpg', preview_url: null, price: 180 },
    { id: '2', name: 'Lost', image_url: null, preview_url: null, price: null },
  ]), [{ id: '1', title: 'Moth', image: 'https://cdn.example.test/m.jpg', price: '$180' }])
})

test('a change by the agent applies and undoes cleanly over random edits, keeping what was typed later', () => {
  const { carryChange, siteEdits, startingSite } = site
  // Seeded, so a failure repeats.
  let seed = 7
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n }
  const kinds = ['words', 'faq', 'gallery', 'photo']
  let n = 0
  const edit = (draft) => {
    const at = rnd(draft.pages.length)
    const parts = draft.pages[at].parts
    const part = parts.length ? parts[rnd(parts.length)] : null
    switch (rnd(8)) {
      case 0: return siteEdits.look(draft, { theme: ['ink', 'sage', 'plaster'][rnd(3)] })
      case 1: return part ? siteEdits.part(draft, part.id, { title: `t${n++}` }) : draft
      case 2: return part ? siteEdits.part(draft, part.id, { words: `w${n++}` }) : draft
      case 3: return siteEdits.addPart(draft, at, kinds[rnd(4)]).site
      case 4: return part ? siteEdits.removePart(draft, part.id) : draft
      case 5: return part ? siteEdits.movePart(draft, at, part.id, rnd(2) ? 1 : -1) : draft
      case 6: return draft.pages.length < 6 ? siteEdits.addPage(draft, `P${n++}`) : draft
      default: return rnd(3) ? siteEdits.renamePage(draft, at, `N${n++}`) : siteEdits.removePage(draft, at)
    }
  }
  const several = (draft, count) => { for (let i = 0; i < count; i++) draft = edit(draft); return draft }
  const base = startingSite({ name: 'A', tagline: 't', story: ['s'], address: '', phone: '', email: '', hours: [], links: [] })
  for (let round = 0; round < 3000; round++) {
    const from = several(base, rnd(5))
    const to = several(from, 1 + rnd(5))
    assert.deepEqual(carryChange(from, from, to), to)
    assert.deepEqual(carryChange(to, to, from), from)
    const part = to.pages[0].parts[0]
    if (!part || !from.pages[0].parts.some((other) => other.id === part.id)) continue
    const later = siteEdits.part(to, part.id, { button: 'later' })
    const undone = carryChange(later, to, from).pages.flatMap((page) => page.parts).find((other) => other.id === part.id)
    assert.equal(undone?.button, 'later')
  }
})

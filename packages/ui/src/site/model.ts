/**
 * The studio website as data: pages, their parts, and the look. The owner edits this, the API checks it
 * (api/app/services/studio_site.py keeps the same lists and limits), and SitePage draws it. No React here,
 * so the rules can be tested alone.
 */
export type SitePartKind =
  | 'hero' | 'story' | 'words' | 'artists' | 'gallery' | 'photo' | 'flash' | 'booking' | 'reviews' | 'faq' | 'visit';

export interface SiteItem { title: string; words: string }

export interface SitePart {
  id: string;
  kind: SitePartKind;
  title: string;
  words: string;
  button: string;
  photo: string;
  photos: string[];
  items: SiteItem[];
}

export interface SitePageData { slug: string; name: string; parts: SitePart[] }

export type SiteTheme = 'ink' | 'sage' | 'plaster';
export type SiteAccent = 'vermilion' | 'gold' | 'reed' | 'sky' | 'oxblood';
export type SiteLetters = 'grotesk' | 'tallboy' | 'oswald' | 'poppins';
export type SiteCorners = 'square' | 'soft' | 'round';
export interface SiteLook { theme: SiteTheme; accent: SiteAccent; letters: SiteLetters; corners: SiteCorners }

export interface SiteData { version: 1; look: SiteLook; pages: SitePageData[] }

/** What the shop already told Ryozan. The website reads it, so an address is only ever typed once. */
export interface SiteShop {
  name: string;
  tagline: string;
  story: string[];
  address: string;
  phone: string;
  email: string;
  hours: string[];
  links: Array<{ label: string; url: string }>;
}

export interface SiteArtist { slug: string; name: string; detail?: string; photo?: string }
export interface SiteFlash { id: string; title: string; image: string; price?: string }

export const SITE_LIMITS = { pages: 8, parts: 20, photos: 24, items: 12 } as const;

type TextField = 'title' | 'words' | 'button';
interface PartRule {
  name: string;
  /** What it does, for the list of parts to add. */
  about: string;
  fields: TextField[];
  start: Partial<SitePart>;
  photo?: boolean;
  photos?: boolean;
  /** What one line of its list is called. */
  item?: { name: string; title: string; words: string };
  /** Where the rest of its content comes from. */
  note?: string;
}

export const SITE_PARTS: Record<SitePartKind, PartRule> = {
  hero: {
    name: 'Opening', about: 'Your name, one line and a booking button over a photo.', fields: ['title', 'words', 'button'], photo: true,
    start: { button: 'Book a session' }, note: 'Leave the headline empty to show your shop name.',
  },
  story: { name: 'Our story', about: 'Who you are, with a photo beside it.', fields: ['title', 'words'], photo: true, start: { title: 'Our story' } },
  words: { name: 'Words', about: 'A headline and some text about anything.', fields: ['title', 'words'], start: { title: 'Good to know' } },
  artists: {
    name: 'Artists', about: 'Everyone who tattoos at your shop.', fields: ['title'], start: { title: 'The artists' },
    note: 'Names and photos come from each artist\u2019s profile.',
  },
  gallery: { name: 'Gallery', about: 'A wall of photos.', fields: ['title'], photos: true, start: { title: 'Recent work' } },
  photo: { name: 'Big photo', about: 'One photo, full width.', fields: ['words'], photo: true, start: {} },
  flash: {
    name: 'Flash', about: 'Your newest published flash.', fields: ['title', 'words'], start: { title: 'Flash you can claim' },
    note: 'Shows the newest flash your artists have published.',
  },
  booking: {
    name: 'Booking', about: 'Asks people to book.', fields: ['title', 'words', 'button'],
    start: { title: 'Book a session', words: 'Choose an artist, send your idea and pick a time.', button: 'Start a booking' },
  },
  reviews: {
    name: 'Reviews', about: 'What clients said, in their words.', fields: ['title'], start: { title: 'What clients say' },
    item: { name: 'review', title: 'Who said it', words: 'What they said' }, note: 'Copy real reviews only, word for word.',
  },
  faq: {
    name: 'Questions', about: 'Questions people ask, with your answers.', fields: ['title'], start: { title: 'Before you come in' },
    item: { name: 'question', title: 'Question', words: 'Answer' },
  },
  visit: {
    name: 'Hours and address', about: 'Where you are and when you\u2019re open.', fields: ['title', 'words'], start: { title: 'Visit' },
    note: 'Your address, phone and hours come from Studio settings.',
  },
};

export const SITE_PART_KINDS = Object.keys(SITE_PARTS) as SitePartKind[];

export const SITE_THEMES: Record<SiteTheme, { name: string }> = {
  ink: { name: 'Ink, dark' }, sage: { name: 'Sage and paper' }, plaster: { name: 'Plaster, warm and light' },
};
export const SITE_ACCENTS: Record<SiteAccent, { name: string }> = {
  vermilion: { name: 'Vermilion' }, gold: { name: 'Gold' }, reed: { name: 'Reed green' }, sky: { name: 'Sky' }, oxblood: { name: 'Oxblood' },
};
export const SITE_LETTERS: Record<SiteLetters, { name: string }> = {
  grotesk: { name: 'Clean' }, tallboy: { name: 'Tall poster' }, oswald: { name: 'Narrow' }, poppins: { name: 'Bold and round' },
};
export const SITE_CORNERS: Record<SiteCorners, { name: string }> = { square: { name: 'Square' }, soft: { name: 'Soft' }, round: { name: 'Round' } };

/** A part's id, unused by any other part of the site. */
export function newPartId(site: SiteData, kind: SitePartKind): string {
  const used = new Set(site.pages.flatMap((page) => page.parts.map((part) => part.id)));
  let n = 1;
  while (used.has(`${kind}-${n}`)) n += 1;
  return `${kind}-${n}`;
}

function makePart(id: string, kind: SitePartKind, own: Partial<SitePart> = {}): SitePart {
  return { title: '', words: '', button: '', photo: '', photos: [], items: [], ...SITE_PARTS[kind].start, ...own, id, kind };
}

/** The first draft, built from what the shop already filled in. Nothing in it is made up. */
export function startingSite(shop: SiteShop, photos: { hero?: string; gallery?: string[] } = {}): SiteData {
  const parts = [
    makePart('hero-1', 'hero', { words: shop.tagline, photo: photos.hero ?? '' }),
    ...(shop.story.length ? [makePart('story-1', 'story', { words: shop.story.join('\n\n') })] : []),
    makePart('artists-1', 'artists'),
    ...(photos.gallery?.length ? [makePart('gallery-1', 'gallery', { photos: photos.gallery.slice(0, SITE_LIMITS.photos) })] : []),
    makePart('booking-1', 'booking'),
    makePart('visit-1', 'visit'),
  ];
  return {
    version: 1,
    look: { theme: 'ink', accent: 'vermilion', letters: 'grotesk', corners: 'soft' },
    pages: [{ slug: '', name: 'Home', parts }],
  };
}

/** "After care" becomes "after-care", with a number when another page has it. */
export function pageSlug(name: string, taken: string[]): string {
  const base = name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34).replace(/-+$/, '') || 'page';
  let slug = base;
  for (let n = 2; taken.includes(slug); n += 1) slug = `${base}-${n}`;
  return slug;
}

const swap = <T,>(list: T[], from: number, to: number): T[] => {
  if (from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
};

const onPage = (site: SiteData, index: number, change: (page: SitePageData) => SitePageData): SiteData => ({
  ...site, pages: site.pages.map((page, i) => (i === index ? change(page) : page)),
});

export const siteEdits = {
  look: (site: SiteData, look: Partial<SiteLook>): SiteData => ({ ...site, look: { ...site.look, ...look } }),
  part: (site: SiteData, id: string, change: Partial<SitePart>): SiteData => ({
    ...site, pages: site.pages.map((page) => ({ ...page, parts: page.parts.map((part) => (part.id === id ? { ...part, ...change } : part)) })),
  }),
  addPart: (site: SiteData, page: number, kind: SitePartKind): { site: SiteData; id: string } => {
    const id = newPartId(site, kind);
    return { id, site: onPage(site, page, (p) => ({ ...p, parts: [...p.parts, makePart(id, kind)] })) };
  },
  removePart: (site: SiteData, id: string): SiteData => ({
    ...site, pages: site.pages.map((page) => ({ ...page, parts: page.parts.filter((part) => part.id !== id) })),
  }),
  movePart: (site: SiteData, page: number, id: string, by: number): SiteData => onPage(site, page, (p) => {
    const from = p.parts.findIndex((part) => part.id === id);
    return { ...p, parts: swap(p.parts, from, from + by) };
  }),
  addPage: (site: SiteData, name: string): SiteData => ({
    ...site, pages: [...site.pages, { name: name.trim(), slug: pageSlug(name, site.pages.map((p) => p.slug)), parts: [] }],
  }),
  /** Renaming keeps the address, so a link someone already has still works. */
  renamePage: (site: SiteData, page: number, name: string): SiteData => onPage(site, page, (p) => ({ ...p, name })),
  removePage: (site: SiteData, page: number): SiteData => (page === 0 ? site : { ...site, pages: site.pages.filter((_, i) => i !== page) }),
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** `list` put in the order `like` has, leaving anything `like` does not know where it stands. */
function inOrder<T>(list: T[], key: (item: T) => string, like: string[]): T[] {
  const known = list.filter((item) => like.includes(key(item))).sort((a, b) => like.indexOf(key(a)) - like.indexOf(key(b)));
  return list.map((item) => (like.includes(key(item)) ? known.shift()! : item));
}

/**
 * Make on `site` the change that turned `from` into `to`, and leave everything else on it alone. The agent answers
 * after the owner may have typed more, and an undo comes after later changes, so neither can put a whole copy back.
 * Undo is the same thing backwards: carryChange(site, after, before).
 */
export function carryChange(site: SiteData, from: SiteData, to: SiteData): SiteData {
  const find = (doc: SiteData, id: string) => {
    for (const page of doc.pages) {
      const at = page.parts.findIndex((part) => part.id === id);
      if (at >= 0) return { page, at, part: page.parts[at] };
    }
    return null;
  };
  const look = { ...site.look };
  for (const key of Object.keys(to.look) as Array<keyof SiteLook>) {
    if (from.look[key] !== to.look[key]) Object.assign(look, { [key]: to.look[key] });
  }

  let pages = site.pages
    .filter((page) => to.pages.some((p) => p.slug === page.slug) || !from.pages.some((p) => p.slug === page.slug))
    .map((page) => {
      const was = from.pages.find((p) => p.slug === page.slug);
      const now = to.pages.find((p) => p.slug === page.slug);
      return { ...page, name: was && now && was.name !== now.name ? now.name : page.name, parts: [...page.parts] };
    });
  to.pages.forEach((page, at) => {
    if (!from.pages.some((p) => p.slug === page.slug) && !pages.some((p) => p.slug === page.slug)) {
      pages.splice(Math.max(1, Math.min(at, pages.length)), 0, { ...page, parts: [] });
    }
  });
  if (!same(from.pages.map((p) => p.slug), to.pages.map((p) => p.slug))) pages = inOrder(pages, (p) => p.slug, to.pages.map((p) => p.slug));

  const ids = new Set([...from.pages, ...to.pages].flatMap((page) => page.parts.map((part) => part.id)));
  for (const id of ids) {
    const was = find(from, id);
    const now = find(to, id);
    const here = find({ ...site, pages }, id);
    if (was && !now) {
      if (here) here.page.parts.splice(here.at, 1);
      continue;
    }
    if (!now) continue;
    const home = pages.find((page) => page.slug === now.page.slug);
    if (!was && here && !same(here.part, now.part)) {
      // The owner added a part of their own under the same id meanwhile. Both stay.
      home?.parts.splice(Math.min(now.at, home.parts.length), 0, { ...now.part, id: newPartId({ ...site, pages }, now.part.kind) });
      continue;
    }
    if (!was || was.page.slug !== now.page.slug) {
      // New here, or moved to another page.
      if (here) here.page.parts.splice(here.at, 1);
      home?.parts.splice(Math.min(now.at, home.parts.length), 0, was && here ? here.part : now.part);
    }
    if (was && here && !same(was.part, now.part)) {
      const target = find({ ...site, pages }, id);
      const changed: Partial<SitePart> = {};
      for (const key of Object.keys(now.part) as Array<keyof SitePart>) {
        if (!same(was.part[key], now.part[key])) Object.assign(changed, { [key]: now.part[key] });
      }
      if (target) target.page.parts[target.at] = { ...target.part, ...changed };
    }
  }
  for (const page of pages) {
    const was = from.pages.find((p) => p.slug === page.slug)?.parts.map((part) => part.id);
    const now = to.pages.find((p) => p.slug === page.slug)?.parts.map((part) => part.id);
    if (was && now && !same(was, now)) page.parts = inOrder(page.parts, (part) => part.id, now);
  }
  return { ...site, look, pages };
}

export const pagePath = (slug: string): string => (slug ? `/p/${slug}` : '/');

/** What a visitor would find missing. Said before publishing; never blocks it. */
export function siteGaps(site: SiteData, shop: SiteShop): string[] {
  const parts = site.pages.flatMap((page) => page.parts);
  const gaps: string[] = [];
  if (!parts.some((part) => part.kind === 'booking' || part.kind === 'hero')) gaps.push('Nothing on the page asks people to book.');
  if (!shop.address && parts.some((part) => part.kind === 'visit')) gaps.push('Your address is empty. Add it in Studio settings.');
  for (const page of site.pages) if (!page.parts.length) gaps.push(`${page.name} has nothing on it yet.`);
  return gaps;
}

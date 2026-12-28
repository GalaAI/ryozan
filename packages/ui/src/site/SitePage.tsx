import * as React from 'react';
import {
  pagePath, SITE_PARTS,
  type SiteArtist, type SiteData, type SiteFlash, type SiteLook, type SitePart, type SiteShop,
} from './model';

export interface SitePageProps {
  site: SiteData;
  shop: SiteShop;
  /** Which page to draw. An unknown slug draws the home page. */
  slug?: string;
  artists: SiteArtist[];
  flash: SiteFlash[];
  /** Owner's preview: links stay put, empty parts explain themselves, and pressing a part picks it. */
  editing?: { picked: string | null; onPick: (partId: string) => void };
  /** Let the app route its own links. Return nothing to follow the link as usual. */
  onNavigate?: (href: string, event: React.MouseEvent<HTMLAnchorElement>) => void;
}

/**
 * New component justification: the studio's public website is the one surface whose look belongs to the shop
 * and not to Ryozan, so it cannot be built from the portal's parts. This draws every part from the same data in
 * the owner's preview and on the live page, so what they see is what visitors get. It sizes itself to its box,
 * not the window, which is what lets a phone preview sit beside the controls.
 *
 * Grounds, papers and accents are Ryozan's own: the dark look, the sage and paper shop look and the plaster wall.
 */
const themes: Record<SiteLook['theme'], [ground: string, surface: string, line: string, ink: string, dim: string]> = {
  ink: ['#0a0c12', '#12151d', '#303849', '#ebe5d6', '#b4b8c4'],
  sage: ['#c6d6ba', '#f7f2e7', '#8b9b80', '#1a1916', '#3b382f'],
  plaster: ['#ede6d8', '#f7f2e7', '#c0b59d', '#1a1916', '#57523f'],
};
const accents: Record<SiteLook['accent'], [fill: string, on: string]> = {
  vermilion: ['#d9573c', '#0a0c12'], gold: ['#c9a24b', '#0a0c12'], reed: ['#93cf8a', '#0a0c12'], sky: ['#63badf', '#0a0c12'], oxblood: ['#5e2222', '#f7f2e7'],
};
const letters: Record<SiteLook['letters'], [family: string, weight: number, scale: number, leading: number]> = {
  grotesk: ['"Space Grotesk", sans-serif', 700, 1, 1.05],
  tallboy: ['"KC Tallboy", "Bebas Neue", sans-serif', 400, 1.3, 0.98],
  oswald: ['Oswald, sans-serif', 600, 1.05, 1.08],
  poppins: ['Poppins, sans-serif', 800, 0.9, 1.08],
};
const corners: Record<SiteLook['corners'], string> = { square: '0px', soft: '10px', round: '22px' };

export const siteAccentFill = (accent: SiteLook['accent']): string => accents[accent][0];

const css = `
.rz-site{container-type:inline-size;background:var(--g);color:var(--i);font:400 16px/1.55 "Space Grotesk",system-ui,sans-serif;min-height:100%;-webkit-text-size-adjust:100%}
.rz-site *{box-sizing:border-box;min-width:0}
.rz-site h1,.rz-site h2,.rz-site h3,.rz-site p,.rz-site ul,.rz-site figure{margin:0;padding:0}
.rz-site h1,.rz-site h2,.rz-site .rz-brand{font-family:var(--f);font-weight:var(--w);line-height:var(--lh);color:var(--i);letter-spacing:0;text-transform:none;overflow-wrap:break-word;text-wrap:balance}
.rz-site h1{font-size:calc(40px*var(--s))}
.rz-site h2{font-size:calc(27px*var(--s))}
.rz-site h3{font:600 17px/1.35 "Space Grotesk",sans-serif;color:var(--i);letter-spacing:0;text-transform:none}
.rz-site p{color:var(--d);white-space:pre-line;overflow-wrap:break-word;max-width:62ch}
.rz-site a{color:inherit}
.rz-site img{display:block;width:100%;height:100%;object-fit:cover}
.rz-site a:focus-visible,.rz-site summary:focus-visible,.rz-site button:focus-visible{outline:3px solid var(--i);outline-offset:3px}
.rz-site .rz-wrap{width:100%;max-width:1160px;margin:0 auto;padding:0 20px}
.rz-site header{position:relative;z-index:1;border-bottom:1px solid var(--l)}
.rz-site .rz-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 20px;padding-block:12px}
.rz-site .rz-brand{font-size:calc(20px*var(--s));text-decoration:none;padding-block:8px}
.rz-site nav{display:flex;flex-wrap:wrap;align-items:center;gap:0 18px}
.rz-site nav a{display:inline-flex;align-items:center;min-height:44px;font-size:15px;text-decoration:none}
.rz-site nav a:hover,.rz-site nav a[aria-current]{box-shadow:inset 0 -3px var(--a)}
.rz-site .rz-cta{display:inline-flex;align-items:center;justify-content:center;width:fit-content;min-height:48px;padding:10px 22px;border-radius:var(--r);background:var(--a);color:var(--ai);font:700 16px/1.2 "Space Grotesk",sans-serif;text-decoration:none}
.rz-site .rz-cta:hover{filter:brightness(1.08)}
.rz-site .rz-part{position:relative;padding-block:36px}
.rz-site .rz-part>.rz-wrap{display:grid;gap:18px}
.rz-site .rz-hero{padding:0;display:grid;min-height:min(560px,120cqi);align-items:end;overflow:hidden}
.rz-site .rz-hero>.rz-back{position:absolute;inset:0}
.rz-site .rz-hero>.rz-back::after{content:"";position:absolute;inset:0;background:linear-gradient(transparent 20%,color-mix(in srgb,var(--g) 86%,transparent) 68%,var(--g))}
.rz-site .rz-hero>.rz-wrap{position:relative;padding-block:120px 36px}
.rz-site .rz-hero.rz-bare{min-height:0}.rz-site .rz-hero.rz-bare>.rz-wrap{padding-block:64px 40px}
.rz-site .rz-hero p{font-size:18px;color:var(--i)}
.rz-site .rz-pair{display:grid;gap:20px;align-items:center}
.rz-site .rz-frame{border-radius:var(--r);overflow:hidden;background:var(--sf);aspect-ratio:4/5}
.rz-site .rz-frame.rz-wide{aspect-ratio:3/2}
.rz-site .rz-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;list-style:none}
.rz-site .rz-grid>li>a{display:grid;gap:10px;text-decoration:none}
.rz-site .rz-grid small{display:block;font-size:14px;line-height:1.4;color:var(--d)}
.rz-site .rz-initial{display:grid;place-items:center;height:100%;font-family:var(--f);font-weight:var(--w);font-size:calc(56px*var(--s));color:var(--d)}
.rz-site .rz-card{display:grid;gap:12px;padding:22px;border:1px solid var(--l);border-radius:var(--r);background:var(--sf)}
.rz-site .rz-list{display:grid;gap:12px}
.rz-site .rz-list summary{display:flex;align-items:center;min-height:44px;cursor:pointer;font-weight:600}
.rz-site details.rz-card{gap:0;padding:8px 20px}.rz-site details[open] p{padding-bottom:12px}
.rz-site .rz-facts{display:grid;gap:18px}
.rz-site .rz-facts p+p{margin-top:2px}.rz-site .rz-facts a{display:inline-flex;align-items:center;min-height:44px}
.rz-site footer{border-top:1px solid var(--l);font-size:15px}
.rz-site .rz-empty{padding:18px;border:1px dashed var(--l);border-radius:var(--r);color:var(--d)}
.rz-site .rz-pick{position:absolute;inset:0;z-index:2;width:100%;border:0;background:none;cursor:pointer;outline:2px solid transparent;outline-offset:-3px}
.rz-site .rz-pick:hover{outline-color:var(--d)}.rz-site .rz-pick[aria-pressed=true]{outline:3px solid var(--a)}
.rz-site .rz-pick:focus-visible{outline:3px solid var(--i);outline-offset:-3px}
@container (min-width:680px){
.rz-site .rz-wrap{padding-inline:32px}
.rz-site h1{font-size:calc(68px*var(--s))}.rz-site h2{font-size:calc(38px*var(--s))}
.rz-site .rz-part{padding-block:60px}
.rz-site .rz-hero{padding:0;min-height:620px}.rz-site .rz-hero>.rz-wrap{padding-block:200px 64px}
.rz-site .rz-hero.rz-bare>.rz-wrap{padding-block:110px 64px}
.rz-site .rz-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}
.rz-site .rz-pair{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:44px}
.rz-site .rz-quotes{grid-template-columns:repeat(2,minmax(0,1fr))}
.rz-site .rz-facts{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (prefers-reduced-motion:no-preference){.rz-site .rz-cta{transition:filter .16s ease}}
`;

/** A picture that fails to load is dropped, never shown broken. */
function Picture({ src, alt, eager, fallback = null }: { src: string; alt: string; eager?: boolean; fallback?: React.ReactNode }) {
  const [broken, setBroken] = React.useState('');
  if (!src || broken === src) return <>{fallback}</>;
  return <img src={src} alt={alt} loading={eager ? undefined : 'lazy'} onError={() => setBroken(src)} />;
}

const telHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, '')}`;

export function SitePage({ site, shop, slug = '', artists, flash, editing, onNavigate }: SitePageProps) {
  const page = site.pages.find((candidate) => candidate.slug === slug) ?? site.pages[0];
  const [ground, surface, line, ink, dim] = themes[site.look.theme];
  const [fill, on] = accents[site.look.accent];
  const [family, weight, scale, leading] = letters[site.look.letters];
  const name = shop.name || 'Tattoo studio';

  const link = (href: string, extra?: { external?: boolean }) => ({
    href,
    ...(extra?.external ? { target: '_blank', rel: 'noopener noreferrer' } : null),
    ...(editing ? { tabIndex: -1 } : null),
    onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
      if (editing) event.preventDefault();
      else if (href.startsWith('/')) onNavigate?.(href, event);
    },
  });
  const hint = (text: string) => (editing ? <p className="rz-empty">{text}</p> : null);
  // The first headline on a page is its main one, whichever part it sits in.
  const heading = (part: SitePart) => (part.title ? part === page.parts[0] ? <h1>{part.title}</h1> : <h2>{part.title}</h2> : null);
  const cta = (part: SitePart) => (part.button ? <a className="rz-cta" {...link('/book')}>{part.button}</a> : null);

  /** Null when a visitor would see an empty part: it is left out of the live page. */
  const draw = (part: SitePart, first: boolean): React.ReactNode => {
    switch (part.kind) {
      case 'hero':
        return (
          <>
            {part.photo ? <div className="rz-back"><Picture src={part.photo} alt="" eager={first} /></div> : null}
            <div className="rz-wrap">
              {first ? <h1>{part.title || name}</h1> : <h2>{part.title || name}</h2>}
              {part.words ? <p>{part.words}</p> : null}
              {cta(part)}
            </div>
          </>
        );
      case 'story':
        if (!part.words && !part.photo) return hint('Write a few lines about your shop.');
        return (
          <div className={part.photo ? 'rz-wrap rz-pair' : 'rz-wrap'}>
            <div className="rz-list">{heading(part)}{part.words ? <p>{part.words}</p> : null}</div>
            {part.photo ? <div className="rz-frame rz-wide"><Picture src={part.photo} alt={part.title || name} /></div> : null}
          </div>
        );
      case 'words':
        if (!part.words) return hint('Write something here.');
        return <div className="rz-wrap">{heading(part)}<p>{part.words}</p></div>;
      case 'artists':
        if (!artists.length) return hint('Your artists show here once they join and have a profile.');
        return (
          <div className="rz-wrap">
            {heading(part)}
            <ul className="rz-grid">
              {artists.map((artist) => (
                <li key={artist.slug}>
                  <a {...link(`/artist/${encodeURIComponent(artist.slug)}`)}>
                    <span className="rz-frame">
                      <Picture src={artist.photo ?? ''} alt="" fallback={<span className="rz-initial" aria-hidden="true">{artist.name.charAt(0)}</span>} />
                    </span>
                    <span><h3>{artist.name}</h3>{artist.detail ? <small>{artist.detail}</small> : null}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        );
      case 'gallery':
        if (!part.photos.length) return hint('Add photos and they line up here.');
        return (
          <div className="rz-wrap">
            {heading(part)}
            <ul className="rz-grid">
              {part.photos.map((src, i) => <li key={src} className="rz-frame"><Picture src={src} alt={`${part.title || name}, photo ${i + 1}`} /></li>)}
            </ul>
          </div>
        );
      case 'photo':
        if (!part.photo) return hint('Add a photo to fill this space.');
        return (
          <figure className="rz-wrap">
            <div className="rz-frame rz-wide"><Picture src={part.photo} alt={part.words || name} /></div>
            {part.words ? <figcaption><p>{part.words}</p></figcaption> : null}
          </figure>
        );
      case 'flash':
        if (!flash.length) return hint('Published flash shows here. There is none yet.');
        return (
          <div className="rz-wrap">
            {heading(part)}
            {part.words ? <p>{part.words}</p> : null}
            <ul className="rz-grid">
              {flash.map((piece) => (
                <li key={piece.id}>
                  <a {...link('/book')}>
                    <span className="rz-frame"><Picture src={piece.image} alt={piece.title} /></span>
                    <span><h3>{piece.title}</h3>{piece.price ? <small>{piece.price}</small> : null}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        );
      case 'booking':
        if (!part.title && !part.words && !part.button) return hint('Add a headline and a button.');
        return <div className="rz-wrap"><div className="rz-card">{heading(part)}{part.words ? <p>{part.words}</p> : null}{cta(part)}</div></div>;
      case 'reviews': {
        const said = part.items.filter((item) => item.words);
        if (!said.length) return hint('Add a review a real client left you.');
        return (
          <div className="rz-wrap">
            {heading(part)}
            <div className="rz-list rz-quotes">
              {said.map((item, i) => <figure key={i} className="rz-card"><blockquote style={{ margin: 0 }}><p>{item.words}</p></blockquote>{item.title ? <figcaption><h3>{item.title}</h3></figcaption> : null}</figure>)}
            </div>
          </div>
        );
      }
      case 'faq': {
        const asked = part.items.filter((item) => item.title && item.words);
        if (!asked.length) return hint('Add a question and your answer.');
        return (
          <div className="rz-wrap">
            {heading(part)}
            <div className="rz-list">
              {asked.map((item, i) => <details key={i} className="rz-card"><summary>{item.title}</summary><p>{item.words}</p></details>)}
            </div>
          </div>
        );
      }
      case 'visit': {
        const reachable = shop.phone || shop.email || shop.links.length;
        if (!shop.address && !shop.hours.length && !reachable && !part.words) return hint('Add your address and hours in Studio settings.');
        return (
          <div className="rz-wrap">
            {heading(part)}
            {part.words ? <p>{part.words}</p> : null}
            <div className="rz-facts">
              {shop.address || shop.hours.length ? (
                <div>
                  {shop.address ? <p>{shop.address}</p> : null}
                  {shop.hours.map((row) => <p key={row}>{row}</p>)}
                </div>
              ) : null}
              {reachable ? (
                <div className="rz-list" style={{ gap: 0 }}>
                  {shop.phone ? <span><a {...link(telHref(shop.phone))}>{shop.phone}</a></span> : null}
                  {shop.email ? <span><a {...link(`mailto:${shop.email}`)}>{shop.email}</a></span> : null}
                  {shop.links.map((row) => <span key={row.url}><a {...link(row.url, { external: true })}>{row.label}</a></span>)}
                </div>
              ) : null}
            </div>
          </div>
        );
      }
    }
  };

  const vars = {
    '--g': ground, '--sf': surface, '--l': line, '--i': ink, '--d': dim, '--a': fill, '--ai': on,
    '--f': family, '--w': weight, '--s': scale, '--lh': leading, '--r': corners[site.look.corners],
  } as React.CSSProperties;

  return (
    <div className="rz-site" style={vars}>
      <style>{css}</style>
      <header>
        <div className="rz-wrap rz-bar">
          <a className="rz-brand" {...link('/')}>{name}</a>
          <nav aria-label={`${name} pages`}>
            {site.pages.length > 1 ? site.pages.map((item) => (
              <a key={item.slug} aria-current={item === page ? 'page' : undefined} {...link(pagePath(item.slug))}>{item.name}</a>
            )) : null}
            <a {...link('/book')}>Book</a>
            <a {...link('/portal')}>Sign in</a>
          </nav>
        </div>
      </header>
      <main>
        {page.parts.map((part, index) => {
          const body = draw(part, index === 0);
          if (!body) return null;
          const plain = part.kind === 'hero' && !part.photo;
          return (
            <section key={part.id} data-part={part.id} className={`rz-part${part.kind === 'hero' ? ' rz-hero' : ''}${plain ? ' rz-bare' : ''}`}>
              {body}
              {editing ? (
                <button type="button" className="rz-pick" aria-pressed={editing.picked === part.id} aria-label={`Change ${SITE_PARTS[part.kind].name}`} onClick={() => editing.onPick(part.id)} />
              ) : null}
            </section>
          );
        })}
        {editing && !page.parts.length ? <div className="rz-wrap rz-part"><p className="rz-empty">Add a part to start this page.</p></div> : null}
      </main>
      <footer>
        <div className="rz-wrap rz-bar">
          <p>{name}</p>
          <nav aria-label="Policies"><a {...link('/privacy')}>Privacy</a><a {...link('/terms')}>Terms</a></nav>
        </div>
      </footer>
    </div>
  );
}

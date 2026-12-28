import * as React from 'react';
import { color, font, radius, layout } from '../tokens';
import { Button } from '../components/Button';
import { IconButton } from '../components/IconButton';
import { SectionLabel } from '../components/SectionLabel';
import { TextArea } from '../components/TextArea';
import { TextField } from '../components/TextField';
import {
  pagePath, siteEdits, SITE_ACCENTS, SITE_CORNERS, SITE_LETTERS, SITE_LIMITS, SITE_PART_KINDS, SITE_PARTS, SITE_THEMES,
  type SiteAccent, type SiteArtist, type SiteData, type SiteFlash, type SitePart, type SitePartKind, type SiteShop,
} from './model';
import { SitePage, siteAccentFill } from './SitePage';

export interface SiteBuilderProps {
  site: SiteData;
  onChange: (site: SiteData) => void;
  shop: SiteShop;
  artists: SiteArtist[];
  flash: SiteFlash[];
  /** Store a picture and answer with its address. Reject with a message the owner can act on. */
  onUpload: (file: File) => Promise<string>;
  onPublish: () => void;
  onBack: () => void;
  /** One plain line: saved, live, or what went wrong. */
  status: React.ReactNode;
  publishing?: boolean;
  /** Off while the live website already matches this one. */
  canPublish: boolean;
  /** What a visitor would miss, shown by the Publish button. */
  gaps?: string[];
  /** The live website, once there is one. */
  liveHref?: string;
}

type Fold = 'pages' | 'parts' | 'words' | 'look';

/**
 * New component justification: the owner builds a website in one place, with what visitors see beside it.
 * Four folds and only one open at a time keep every choice on a single surface. On a phone the page and the
 * controls take turns, and pressing a part of the page opens its words.
 */
const css = `
.rz-build{container-type:inline-size;display:flex;flex-direction:column;height:100%;min-height:0;background:var(--bg-dark);color:var(--text)}
.rz-build *{box-sizing:border-box;min-width:0}
.rz-build-bar{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-2) var(--space-3);padding:var(--space-3) var(--space-4);border-bottom:1px solid var(--border-subtle)}
.rz-build-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr)}
.rz-build-side,.rz-build-view{min-height:0;overflow:auto}
.rz-build-side{padding:var(--space-4)}
.rz-build-main[data-show=edit] .rz-build-view,.rz-build-main[data-show=view] .rz-build-side{display:none}
.rz-build-view{padding:var(--space-3);background:var(--panel)}
.rz-build-sheet{margin:0 auto;overflow:hidden;border:1px solid var(--border-subtle);border-radius:14px;min-height:60%}
.rz-build-size{display:none}
.rz-build button:focus-visible,.rz-build select:focus-visible,.rz-build summary:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
@container (min-width:900px){
.rz-build-main{grid-template-columns:minmax(320px,400px) minmax(0,1fr)}
.rz-build-main[data-show] .rz-build-side,.rz-build-main[data-show] .rz-build-view{display:block}
.rz-build-side{border-right:1px solid var(--border-subtle)}
.rz-build-view{padding:var(--space-4)}
.rz-build-turn{display:none!important}
.rz-build-size{display:flex}
.rz-build-sheet[data-size=phone]{max-width:390px}
}
`;

const stack: React.CSSProperties = { display: 'grid', gap: 'var(--space-4)' };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 'var(--space-2)' };
const quiet: React.CSSProperties = { margin: 0, color: color.textMuted, fontFamily: font.body, fontSize: 'var(--text-sm)', lineHeight: 1.5 };
const listButton: React.CSSProperties = {
  flex: 1, minHeight: layout.touchMin, padding: '0 var(--space-3)', border: `1px solid ${color.fieldBorder}`, borderRadius: radius.md,
  background: color.bgDark, color: color.text, font: `600 var(--text-sm)/1.3 ${font.body}`, textAlign: 'left', cursor: 'pointer',
};

function Pick<T extends string>({ label, value, options, onPick, placeholder }: {
  label: string; value: T | ''; options: Array<[T, string]>; onPick: (value: T) => void; placeholder?: string;
}) {
  return (
    <label style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <SectionLabel>{label}</SectionLabel>
      <select
        value={value}
        onChange={(event) => { if (event.target.value) onPick(event.target.value as T); }}
        style={{ ...listButton, width: '100%', fontWeight: 500, fontSize: '16px' }}
      >
        {placeholder ? <option value="">{placeholder}</option> : null}
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}

function FileButton({ label, multiple, disabled, onFiles }: { label: string; multiple?: boolean; disabled?: boolean; onFiles: (files: File[]) => void }) {
  const input = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant="outline" disabled={disabled} onClick={() => input.current?.click()}>{label}</Button>
      <input
        ref={input} type="file" hidden multiple={multiple} accept="image/jpeg,image/png,image/webp" aria-label={label}
        onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; if (files.length) onFiles(files); }}
      />
    </>
  );
}

const thumb: React.CSSProperties = { display: 'block', width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: radius.md, background: color.panel };

function PartEditor({ part, onPart, onUpload }: { part: SitePart; onPart: (change: Partial<SitePart>) => void; onUpload: SiteBuilderProps['onUpload'] }) {
  const rule = SITE_PARTS[part.kind];
  const [busy, setBusy] = React.useState(0);
  const [problem, setProblem] = React.useState('');

  // Uploads finish after the owner has typed more, so each result is added to the part as it is then.
  const latest = React.useRef(part);
  latest.current = part;
  const send = async (files: File[], use: (urls: string[]) => void) => {
    setProblem('');
    setBusy(files.length);
    const saved: string[] = [];
    for (const file of files) {
      try { saved.push(await onUpload(file)); } catch (error) { setProblem(`${file.name}: ${error instanceof Error ? error.message : 'that did not save. Try again.'}`); }
      setBusy((left) => left - 1);
    }
    if (saved.length) use(saved);
  };
  const item = (index: number, change: Partial<SitePart['items'][number]>) => onPart({ items: part.items.map((it, i) => (i === index ? { ...it, ...change } : it)) });

  return (
    <div style={stack}>
      {rule.fields.includes('title') ? <TextField label="Headline" value={part.title} maxLength={160} onChange={(e) => onPart({ title: e.target.value })} /> : null}
      {rule.fields.includes('words') ? (
        <TextArea label={part.kind === 'photo' ? 'Words under it' : 'Words'} rows={part.kind === 'story' || part.kind === 'words' ? 8 : 3} value={part.words} maxLength={4000} onChange={(e) => onPart({ words: e.target.value })} />
      ) : null}
      {rule.fields.includes('button') ? <TextField label="Button" hint="It opens your booking page. Empty hides it." value={part.button} maxLength={40} onChange={(e) => onPart({ button: e.target.value })} /> : null}

      {rule.photo ? (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <SectionLabel>Photo</SectionLabel>
          {part.photo ? <img src={part.photo} alt="" style={thumb} /> : null}
          <div style={{ ...row, flexWrap: 'wrap' }}>
            <FileButton label={busy ? 'Saving\u2026' : part.photo ? 'Change photo' : 'Add a photo'} disabled={busy > 0} onFiles={(files) => void send(files.slice(0, 1), ([url]) => onPart({ photo: url }))} />
            {part.photo ? <Button variant="ghost" onClick={() => onPart({ photo: '' })}>Take it off</Button> : null}
          </div>
        </div>
      ) : null}

      {rule.photos ? (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <SectionLabel>{part.photos.length ? `${part.photos.length} photos` : 'Photos'}</SectionLabel>
          {part.photos.length ? (
            <ul style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 'var(--space-2)', listStyle: 'none', margin: 0, padding: 0 }}>
              {part.photos.map((url, i) => (
                <li key={url} style={{ position: 'relative' }}>
                  <img src={url} alt={`Photo ${i + 1}`} style={{ ...thumb, aspectRatio: '1' }} />
                  <span style={{ position: 'absolute', top: 4, right: 4 }}>
                    <IconButton label={`Take photo ${i + 1} off`} onClick={() => onPart({ photos: part.photos.filter((other) => other !== url) })}>×</IconButton>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {part.photos.length < SITE_LIMITS.photos ? (
            <div><FileButton multiple label={busy ? `Saving ${busy}\u2026` : 'Add photos'} disabled={busy > 0} onFiles={(files) => void send(files.slice(0, SITE_LIMITS.photos - part.photos.length), (urls) => onPart({ photos: [...latest.current.photos, ...urls] }))} /></div>
          ) : <p style={quiet}>That is as many as one gallery holds. Add another gallery for more.</p>}
        </div>
      ) : null}

      {rule.item ? (
        <div style={stack}>
          {part.items.map((it, i) => (
            <div key={i} style={{ display: 'grid', gap: 'var(--space-3)', padding: 'var(--space-3)', border: `1px solid ${color.borderSubtle}`, borderRadius: radius.md }}>
              <TextField label={rule.item!.title} value={it.title} maxLength={160} onChange={(e) => item(i, { title: e.target.value })} />
              <TextArea label={rule.item!.words} rows={3} value={it.words} maxLength={1200} onChange={(e) => item(i, { words: e.target.value })} />
              <div><Button variant="ghost" size="sm" style={{ minHeight: layout.touchMin }} onClick={() => onPart({ items: part.items.filter((_, other) => other !== i) })}>Take it off</Button></div>
            </div>
          ))}
          {part.items.length < SITE_LIMITS.items ? <div><Button variant="outline" onClick={() => onPart({ items: [...part.items, { title: '', words: '' }] })}>Add a {rule.item.name}</Button></div> : null}
        </div>
      ) : null}

      {problem ? <p role="alert" style={{ ...quiet, color: color.danger }}>{problem}</p> : null}
      {rule.note ? <p style={quiet}>{rule.note}</p> : null}
    </div>
  );
}

export function SiteBuilder({
  site, onChange, shop, artists, flash, onUpload, onPublish, onBack, status, publishing = false, canPublish, gaps = [], liveHref,
}: SiteBuilderProps) {
  const [open, setOpen] = React.useState<Fold | ''>('parts');
  const [pageIndex, setPageIndex] = React.useState(0);
  const [picked, setPicked] = React.useState<string | null>(null);
  const [show, setShow] = React.useState<'edit' | 'view'>('edit');
  const [size, setSize] = React.useState<'phone' | 'computer'>('phone');
  const [newPage, setNewPage] = React.useState('');
  const sideRef = React.useRef<HTMLDivElement>(null);

  // An upload or a slow save must never put back what was typed since.
  const latest = React.useRef(site);
  latest.current = site;

  const index = Math.min(pageIndex, site.pages.length - 1);
  const page = site.pages[index];
  const part = page.parts.find((candidate) => candidate.id === picked) ?? null;

  const pick = (id: string) => { setPicked(id); setOpen('words'); setShow('edit'); sideRef.current?.scrollTo?.({ top: 0 }); };
  const goTo = (next: number) => { setPageIndex(next); setPicked(null); };
  const add = (kind: SitePartKind) => { const made = siteEdits.addPart(site, index, kind); onChange(made.site); pick(made.id); };

  const folds: Array<{ id: Fold; name: string; now: string; body: () => React.ReactNode }> = [
    {
      id: 'pages', name: 'Pages', now: page.name,
      body: () => (
        <>
          <ul style={{ display: 'grid', gap: 'var(--space-2)', listStyle: 'none', margin: 0, padding: 0 }}>
            {site.pages.map((item, i) => (
              <li key={item.slug} style={row}>
                <button type="button" aria-current={i === index ? 'page' : undefined} onClick={() => goTo(i)} style={{ ...listButton, borderColor: i === index ? color.gold : color.fieldBorder }}>
                  {item.name} <span style={{ color: color.textMuted, fontWeight: 400 }}>{pagePath(item.slug)}</span>
                </button>
                {i > 0 ? <IconButton label={`Remove the ${item.name} page`} onClick={() => { if (item.parts.length && !window.confirm(`Remove ${item.name} and everything on it?`)) return; onChange(siteEdits.removePage(site, i)); goTo(0); }}>×</IconButton> : null}
              </li>
            ))}
          </ul>
          <TextField label="Name of this page" value={page.name} maxLength={40} onChange={(e) => onChange(siteEdits.renamePage(site, index, e.target.value))} />
          {site.pages.length < SITE_LIMITS.pages ? (
            <form style={{ ...row, alignItems: 'end' }} onSubmit={(event) => { event.preventDefault(); if (!newPage.trim()) return; onChange(siteEdits.addPage(site, newPage)); goTo(site.pages.length); setNewPage(''); setOpen('parts'); }}>
              <div style={{ flex: 1 }}><TextField label="Add a page" placeholder="Aftercare" value={newPage} maxLength={40} onChange={(e) => setNewPage(e.target.value)} /></div>
              <Button type="submit" variant="outline" disabled={!newPage.trim()}>Add</Button>
            </form>
          ) : <p style={quiet}>That is as many pages as one website holds.</p>}
        </>
      ),
    },
    {
      id: 'parts', name: 'Parts', now: page.parts.length === 1 ? '1 on this page' : `${page.parts.length} on this page`,
      body: () => (
        <>
          <ol style={{ display: 'grid', gap: 'var(--space-2)', listStyle: 'none', margin: 0, padding: 0 }}>
            {page.parts.map((item, i) => {
              const label = item.title && item.title !== SITE_PARTS[item.kind].name ? `${SITE_PARTS[item.kind].name}: ${item.title}` : SITE_PARTS[item.kind].name;
              return (
                <li key={item.id} style={row}>
                  <button type="button" onClick={() => pick(item.id)} style={{ ...listButton, borderColor: item.id === picked ? color.gold : color.fieldBorder }}>{label}</button>
                  <IconButton label={`Move ${label} up`} disabled={i === 0} style={{ opacity: i === 0 ? 0.35 : 1 }} onClick={() => onChange(siteEdits.movePart(site, index, item.id, -1))}>↑</IconButton>
                  <IconButton label={`Move ${label} down`} disabled={i === page.parts.length - 1} style={{ opacity: i === page.parts.length - 1 ? 0.35 : 1 }} onClick={() => onChange(siteEdits.movePart(site, index, item.id, 1))}>↓</IconButton>
                </li>
              );
            })}
          </ol>
          {page.parts.length < SITE_LIMITS.parts ? (
            <Pick label="Add a part" value="" placeholder="Pick one" options={SITE_PART_KINDS.map((kind) => [kind, `${SITE_PARTS[kind].name}: ${SITE_PARTS[kind].about}`])} onPick={add} />
          ) : <p style={quiet}>That is as many parts as one page holds.</p>}
        </>
      ),
    },
    {
      id: 'words', name: 'Words and photos', now: part ? SITE_PARTS[part.kind].name : 'Press a part of the page',
      body: () => (part ? (
        <>
          <PartEditor key={part.id} part={part} onUpload={onUpload} onPart={(change) => onChange(siteEdits.part(latest.current, part.id, change))} />
          <div><Button variant="danger" onClick={() => { onChange(siteEdits.removePart(site, part.id)); setPicked(null); setOpen('parts'); }}>Take this part off the page</Button></div>
        </>
      ) : <p style={quiet}>Press a part of the page, or pick one under Parts.</p>),
    },
    {
      id: 'look', name: 'Look', now: `${SITE_THEMES[site.look.theme].name.split(',')[0]}, ${SITE_ACCENTS[site.look.accent].name.toLowerCase()}`,
      body: () => (
        <>
          <Pick label="Colors" value={site.look.theme} options={(Object.keys(SITE_THEMES) as Array<keyof typeof SITE_THEMES>).map((id) => [id, SITE_THEMES[id].name])} onPick={(theme) => onChange(siteEdits.look(site, { theme }))} />
          <div role="group" aria-label="Accent color" style={{ display: 'grid', gap: 'var(--space-2)' }}>
            <SectionLabel>Accent</SectionLabel>
            <div style={{ ...row, flexWrap: 'wrap' }}>
              {(Object.keys(SITE_ACCENTS) as SiteAccent[]).map((id) => (
                <button
                  key={id} type="button" aria-label={SITE_ACCENTS[id].name} aria-pressed={site.look.accent === id} title={SITE_ACCENTS[id].name}
                  onClick={() => onChange(siteEdits.look(site, { accent: id }))}
                  style={{ width: layout.touchMin, height: layout.touchMin, borderRadius: radius.pill, border: `3px solid ${site.look.accent === id ? color.text : 'transparent'}`, boxShadow: `inset 0 0 0 3px ${color.bgDark}`, background: siteAccentFill(id), cursor: 'pointer' }}
                />
              ))}
            </div>
          </div>
          <Pick label="Headline letters" value={site.look.letters} options={(Object.keys(SITE_LETTERS) as Array<keyof typeof SITE_LETTERS>).map((id) => [id, SITE_LETTERS[id].name])} onPick={(value) => onChange(siteEdits.look(site, { letters: value }))} />
          <Pick label="Corners" value={site.look.corners} options={(Object.keys(SITE_CORNERS) as Array<keyof typeof SITE_CORNERS>).map((id) => [id, SITE_CORNERS[id].name])} onPick={(value) => onChange(siteEdits.look(site, { corners: value }))} />
        </>
      ),
    },
  ];

  return (
    <div className="rz-build">
      <style>{css}</style>
      <div className="rz-build-bar">
        <Button variant="ghost" onClick={onBack}>Back</Button>
        <div style={{ flex: '1 1 10rem' }}>
          <h1 style={{ margin: 0, font: `700 var(--text-base)/1.3 ${font.body}`, color: color.text }}>Your website</h1>
          <p role="status" style={quiet}>{status}{liveHref ? <> <a href={liveHref} target="_blank" rel="noopener noreferrer" style={{ color: color.goldText }}>See it live</a></> : null}</p>
        </div>
        <span className="rz-build-turn"><Button variant="outline" onClick={() => setShow(show === 'edit' ? 'view' : 'edit')}>{show === 'edit' ? 'See the page' : 'Edit'}</Button></span>
        <span className="rz-build-size" role="group" aria-label="Preview size" style={{ gap: 'var(--space-2)' }}>
          {(['phone', 'computer'] as const).map((id) => <Button key={id} variant={size === id ? 'outline' : 'ghost'} aria-pressed={size === id} onClick={() => setSize(id)}>{id}</Button>)}
        </span>
        <Button disabled={!canPublish || publishing} style={{ opacity: canPublish && !publishing ? 1 : 0.5 }} onClick={onPublish}>{publishing ? 'Publishing\u2026' : 'Publish'}</Button>
      </div>
      <div className="rz-build-main" data-show={show}>
        <div className="rz-build-side" ref={sideRef}>
          {folds.map((fold) => {
            const shown = open === fold.id;
            return (
              <section key={fold.id} style={{ borderBottom: `1px solid ${color.borderSubtle}` }}>
                <h2 style={{ margin: 0 }}>
                  <button
                    type="button" aria-expanded={shown} onClick={() => setOpen(shown ? '' : fold.id)}
                    style={{ ...row, justifyContent: 'space-between', width: '100%', minHeight: 56, padding: 0, border: 0, background: 'none', color: color.text, font: `600 var(--text-base)/1.3 ${font.body}`, textAlign: 'left', cursor: 'pointer' }}
                  >
                    <span>{fold.name}</span>
                    <span style={{ ...row, flex: '0 1 auto', color: color.textMuted, fontWeight: 400, fontSize: 'var(--text-sm)', textAlign: 'right' }}>{fold.now}<span aria-hidden="true">{shown ? '−' : '+'}</span></span>
                  </button>
                </h2>
                {shown ? <div style={{ ...stack, paddingBottom: 'var(--space-5)' }}>{fold.body()}</div> : null}
              </section>
            );
          })}
          {gaps.length ? (
            <div style={{ paddingTop: 'var(--space-4)' }}>
              <SectionLabel>Before you publish</SectionLabel>
              <ul style={{ ...quiet, paddingLeft: 'var(--space-4)' }}>{gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul>
            </div>
          ) : null}
        </div>
        <div className="rz-build-view" aria-label="What visitors see" role="region">
          <div className="rz-build-sheet" data-size={size}>
            <SitePage site={site} shop={shop} slug={page.slug} artists={artists} flash={flash} editing={{ picked, onPick: pick }} />
          </div>
        </div>
      </div>
    </div>
  );
}

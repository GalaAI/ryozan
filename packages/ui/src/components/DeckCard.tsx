import * as React from 'react';
import { color, font } from '../tokens';
import { Button } from './Button';
import { MetaList } from './MetaRow';

/**
 * Which part of the shop a card belongs to. The look follows the work, not the
 * agent and not the tab: a booking is always Huddl paper, a message is always
 * a Courier manifest, papers are always a Codex docket.
 */
export type DeckCardLook = 'huddl' | 'courier' | 'hustl' | 'codex' | 'club' | 'house';

export interface DeckCardProps {
  look: DeckCardLook;
  /** What kind of work this is, in plain words ("Booking request"). */
  eyebrow: React.ReactNode;
  /** Right side of the header: a count or an age ("1 of 3", "2 days"). */
  meta?: React.ReactNode;
  title: React.ReactNode;
  detail?: React.ReactNode;
  /** Ledger rows. Three at most, so every card in a deck is the same size. */
  rows?: Array<{ label: React.ReactNode; value: React.ReactNode; valueColor?: string }>;
  /** Someone else's words, shown as they wrote them. */
  quote?: React.ReactNode;
  /** Short lines, one per item ("Dana Reed"). */
  lines?: React.ReactNode[];
  /** Up to three pictures. A picture that fails to load is dropped. */
  images?: string[];
  ctaLabel: React.ReactNode;
  onCta: (trigger: HTMLButtonElement) => void;
  secondaryLabel?: React.ReactNode;
  onSecondary?: () => void;
  style?: React.CSSProperties;
}

const names: Record<DeckCardLook, string> = {
  huddl: 'Huddl', courier: 'Courier', hustl: 'Hustl', codex: 'Codex', club: 'Club', house: 'House',
};

/**
 * Each look re-points the kit's own tokens inside the card, so the parts used
 * in it (Button, MetaList) follow without knowing about looks. Values are the
 * ones the app already ships: Huddl paper from the booking card, the rest from
 * the ActionCard shells.
 */
const paper = '#1a1b1a';
/** The kit's muted grey is too faint to read as body text on a card. */
const readable = { '--text-muted': '#b3aa9b', '--text-dim': '#b3aa9b' };
const looks: Record<DeckCardLook, { tag: string; on: string; line: string; vars?: Record<string, string>; frame: React.CSSProperties }> = {
  huddl: {
    tag: '#8f2f27', on: '#f3ecd9', line: 'rgba(var(--brick-red-rgb),.42)',
    vars: {
      '--text': '#181411', '--text-secondary': '#3d322b', '--text-muted': '#5c4d44', '--text-dim': '#5c4d44',
      '--border-subtle': 'rgba(24,20,17,.16)', '--panel': 'rgba(24,20,17,.06)',
      '--sig-ok': '#245f30', '--sig-warn': '#8a3a12', '--deck-accent': 'var(--brick-red)',
    },
    frame: { colorScheme: 'light', background: 'var(--cream)', borderRadius: 22, paddingLeft: 23, boxShadow: 'inset 5px 0 0 var(--brick-red), 0 14px 20px -10px rgba(0,0,0,.6)' },
  },
  courier: { tag: '#b795e8', on: '#1c1228', line: 'rgba(183,149,232,.34)', frame: { background: paper, borderRadius: 12, paddingTop: 0, overflow: 'hidden' } },
  hustl: { tag: color.sky, on: '#071a22', line: 'rgba(99,186,223,.4)', frame: { background: paper, borderRadius: 2 } },
  codex: { tag: '#7fc3b1', on: '#08201a', line: 'rgba(127,195,177,.36)', frame: { background: paper, borderRadius: '4px 12px 12px 4px', paddingLeft: 26 } },
  club: { tag: '#8fb89a', on: '#0c1c11', line: 'rgba(143,184,154,.42)', frame: { background: 'linear-gradient(180deg,rgb(24,27,25),rgb(8,10,9))', borderRadius: 16 } },
  house: { tag: color.tan, on: '#22190a', line: 'rgba(217,191,149,.42)', frame: { background: `linear-gradient(160deg,rgba(217,191,149,.17),transparent 58%),${paper}`, borderRadius: 12 } },
};

function DeckImages({ images }: { images: string[] }) {
  const [broken, setBroken] = React.useState<string[]>([]);
  const shown = images.filter((src) => !broken.includes(src)).slice(0, 3);
  if (!shown.length) return null;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${shown.length},minmax(0,1fr))`, gap: 'var(--space-2)' }}>
      {shown.map((src) => (
        <img
          key={src}
          src={src}
          alt="Reference from the client"
          loading="lazy"
          onError={() => setBroken((current) => [...current, src])}
          style={{ display: 'block', width: '100%', height: 92, objectFit: 'cover', borderRadius: 10, background: color.panel }}
        />
      ))}
    </div>
  );
}

/**
 * New component justification: ActionCard renders the open, working card in a
 * thread and hard-codes its own header copy. This is the closed front of a
 * card: the same parts in the same order on every deck, so people learn one
 * card and only the look changes with the work. Approved look, 2026-12-28.
 */
export function DeckCard({
  look, eyebrow, meta, title, detail, rows, quote, lines, images,
  ctaLabel, onCta, secondaryLabel, onSecondary, style,
}: DeckCardProps) {
  const skin = looks[look];
  const clamp = (count: number): React.CSSProperties => ({
    display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: count, overflow: 'hidden', overflowWrap: 'anywhere',
  });
  return (
    <article
      data-deck-card={look}
      style={{
        '--deck-accent': skin.tag,
        ...readable,
        ...skin.vars,
        position: 'relative',
        boxSizing: 'border-box',
        width: '100%',
        minHeight: 352,
        display: 'flex',
        flexDirection: 'column',
        gap: 9,
        padding: '16px 18px 14px',
        border: `1px solid ${skin.line}`,
        boxShadow: '0 14px 20px -10px rgba(0,0,0,.6)',
        color: color.text,
        ...skin.frame,
        ...style,
      } as React.CSSProperties}
    >
      {look === 'codex' ? (
        <span aria-hidden="true" style={{ position: 'absolute', left: 0, insetBlock: 0, width: 10, background: 'radial-gradient(circle at 0 50%,#121312 3.4px,transparent 3.8px) 0 0/10px 14px' }} />
      ) : null}
      <header
        style={{
          display: 'flex',
          alignItems: look === 'courier' ? 'flex-start' : 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-2)',
          fontFamily: font.body,
          fontSize: 14,
          color: color.textMuted,
          ...(look === 'courier' ? { height: 62, margin: '0 -18px', padding: '13px 18px 0', boxSizing: 'border-box', background: 'rgba(183,149,232,.13)', clipPath: 'polygon(0 0,100% 0,100% 68%,50% 100%,0 68%)' } : null),
          ...(look === 'codex' ? { paddingBottom: 9, borderBottom: `1px dashed ${skin.line}` } : null),
        }}
      >
        <span style={{ minWidth: 0 }}>
          <strong style={{ color: skin.tag }}>{names[look]}</strong>{' '}{eyebrow}
        </span>
        {meta ? <span style={{ flexShrink: 0 }}>{meta}</span> : null}
      </header>
      <h2 style={{ margin: 0, fontFamily: font.display, fontWeight: 800, fontSize: 22, lineHeight: 1.08, textTransform: 'uppercase', color: color.text, ...clamp(2) }}>
        {title}
      </h2>
      {detail ? <p style={{ margin: 0, fontFamily: font.body, fontSize: 15, lineHeight: 1.4, color: color.textMuted, ...clamp(2) }}>{detail}</p> : null}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', paddingTop: 4 }}>
        {images?.length ? <DeckImages images={images} /> : null}
        {quote ? (
          <blockquote style={{ margin: 0, padding: '10px 14px', borderRadius: '4px 16px 16px 16px', background: color.panel, border: `1px solid ${color.borderSubtle}` }}>
            <span style={{ fontFamily: font.body, fontSize: 16, lineHeight: 1.45, color: color.text, ...clamp(4) }}>{quote}</span>
          </blockquote>
        ) : null}
        {rows?.length ? <MetaList rows={rows.slice(0, 3)} /> : null}
        {lines?.length ? (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {lines.slice(0, 3).map((line, index) => (
              <li key={index} style={{ padding: '8px 0', borderTop: index ? `1px solid ${color.borderSubtle}` : 0, fontFamily: font.body, fontSize: 15, color: color.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {line}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <Button
        fullWidth
        onClick={(event) => onCta(event.currentTarget)}
        style={{ flexShrink: 0, background: 'var(--deck-accent)', color: skin.on, boxShadow: 'none' }}
      >
        {ctaLabel}
      </Button>
      {secondaryLabel ? (
        <button
          type="button"
          onClick={onSecondary}
          style={{ flexShrink: 0, minHeight: 'var(--touch-min)', margin: '-6px 0 -8px', padding: 0, border: 0, background: 'transparent', fontFamily: font.body, fontSize: 15, color: color.text, textDecoration: 'underline', textUnderlineOffset: 4, cursor: 'pointer' }}
        >
          {secondaryLabel}
        </button>
      ) : null}
    </article>
  );
}

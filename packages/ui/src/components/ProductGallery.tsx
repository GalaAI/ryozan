import * as React from 'react';
import { color, font, size } from '../tokens';

export interface ProductGalleryPhoto {
  url: string;
  alt: string;
}

export interface ProductGalleryProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  /** Item name, used in the gallery label. */
  title: string;
  /** Display order, cover first. Up to eight are shown. */
  photos: ProductGalleryPhoto[];
  /** CSS aspect-ratio of the stage. Default 4 / 5. */
  aspect?: string;
  initialIndex?: number;
}

const MAX_PHOTOS = 8;
const pad = (value: number) => String(value).padStart(2, '0');

function Chevron({ back = false }: { back?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={back ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} />
    </svg>
  );
}

const roundButton: React.CSSProperties = {
  width: 'var(--touch-min)',
  height: 'var(--touch-min)',
  borderRadius: 'var(--r-pill)',
  background: color.bgElevated,
  border: `var(--hair) solid ${color.panelBorder}`,
  color: color.text,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
};

/**
 * Item page photo viewer (design system card: ProductGallery). Contained
 * stage, counter, wrap-around arrows, thumb strip, arrow/Home/End keys.
 */
export function ProductGallery({ title, photos, aspect = '4 / 5', initialIndex = 0, style, ...rest }: ProductGalleryProps) {
  const shown = photos.slice(0, MAX_PHOTOS);
  const count = shown.length;
  const [index, setIndex] = React.useState(() => Math.min(Math.max(initialIndex, 0), Math.max(count - 1, 0)));
  const current = shown[Math.min(index, count - 1)];

  const go = React.useCallback((next: number) => {
    if (count === 0) return;
    setIndex(((next % count) + count) % count);
  }, [count]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (count < 2) return;
    const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: count - 1 };
    if (event.key in moves) {
      event.preventDefault();
      go(moves[event.key]);
    }
  };

  if (!current) return null;
  const many = count > 1;

  return (
    <div
      role="group"
      aria-roledescription="gallery"
      aria-label={`${title} photos`}
      tabIndex={many ? 0 : undefined}
      onKeyDown={onKeyDown}
      style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', ...style }}
      {...rest}
    >
      <div style={{ position: 'relative', aspectRatio: aspect, background: color.bg, border: `var(--hair) solid ${color.panelBorder}`, borderRadius: 'var(--r-card)', overflow: 'hidden' }}>
        <img
          key={current.url}
          src={current.url}
          alt={current.alt}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', padding: 'var(--space-4)', boxSizing: 'border-box' }}
        />
        {many && (
          <>
            <span aria-hidden="true" style={{ position: 'absolute', top: 'var(--space-3)', right: 'var(--space-3)', padding: 'var(--space-1) var(--space-3)', borderRadius: 'var(--r-pill)', background: color.bgElevated, fontFamily: font.mono, fontSize: size.xs, letterSpacing: 'var(--ls-meta)', color: 'var(--muted)' }}>
              {pad(index + 1)} / {pad(count)}
            </span>
            <span style={{ position: 'absolute', right: 'var(--space-3)', bottom: 'var(--space-3)', display: 'flex', gap: 'var(--space-2)' }}>
              <button type="button" aria-label="Previous photo" style={roundButton} onClick={() => go(index - 1)}><Chevron back /></button>
              <button type="button" aria-label="Next photo" style={roundButton} onClick={() => go(index + 1)}><Chevron /></button>
            </span>
          </>
        )}
      </div>
      {many && (
        <div style={{ display: 'flex', gap: 'var(--space-2)', overflowX: 'auto', scrollSnapType: 'x mandatory', paddingBottom: 'var(--space-1)' }}>
          {shown.map((photo, position) => {
            const selected = position === index;
            return (
              <button
                key={`${photo.url}-${position}`}
                type="button"
                aria-label={`Photo ${position + 1} of ${count}`}
                aria-current={selected ? 'true' : undefined}
                onClick={() => go(position)}
                style={{
                  flex: '0 0 var(--space-16)',
                  height: 'var(--space-16)',
                  position: 'relative',
                  padding: 0,
                  borderRadius: 'var(--r-input)',
                  border: `2px solid ${selected ? color.gold : 'transparent'}`,
                  background: color.bg,
                  opacity: selected ? 1 : 0.55,
                  cursor: 'pointer',
                  scrollSnapAlign: 'start',
                  transition: 'opacity var(--t-fast), border-color var(--t-fast)',
                }}
              >
                <img src={photo.url} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                <span aria-hidden="true" style={{ position: 'absolute', left: 'var(--space-1)', bottom: 'var(--space-1)', fontFamily: font.mono, fontSize: size.xs, fontWeight: 700, color: color.text }}>
                  {pad(position + 1)}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <span aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
        {many ? `Photo ${index + 1} of ${count}` : ''}
      </span>
    </div>
  );
}

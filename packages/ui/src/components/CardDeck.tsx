import * as React from 'react';
import { color, font } from '../tokens';

export interface CardDeckProps {
  /** Read out by screen readers ("Waiting on you"). */
  label: string;
  /** Each child is one card. Falsy children are skipped. */
  children?: React.ReactNode;
}

/**
 * New component justification: nothing in the kit moves sideways through
 * cards. Swipe, arrow keys or the two buttons all do the same thing, the next
 * card always shows at the edge, and the count says how many are left.
 */
export function CardDeck({ label, children }: CardDeckProps) {
  const cards = React.Children.toArray(children);
  const trackRef = React.useRef<HTMLDivElement>(null);
  const [current, setCurrent] = React.useState(0);
  const last = cards.length - 1;
  const at = Math.min(current, Math.max(0, last));

  const offsets = () => {
    const slides = Array.from(trackRef.current?.children ?? []) as HTMLElement[];
    return slides.map((slide) => slide.offsetLeft - slides[0].offsetLeft);
  };

  const readPosition = () => {
    const track = trackRef.current;
    if (!track) return;
    const lefts = offsets();
    if (track.scrollLeft + track.clientWidth > track.scrollWidth - 4) { setCurrent(lefts.length - 1); return; }
    let nearest = 0;
    lefts.forEach((left, index) => {
      if (Math.abs(left - track.scrollLeft) < Math.abs(lefts[nearest] - track.scrollLeft)) nearest = index;
    });
    setCurrent(nearest);
  };

  const move = (step: number) => {
    const next = Math.max(0, Math.min(last, at + step));
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    trackRef.current?.scrollTo({ left: offsets()[next], behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  if (!cards.length) return null;
  const arrow: React.CSSProperties = {
    width: 'var(--touch-min)', height: 'var(--touch-min)', padding: 0, border: 0, background: 'transparent', color: color.text, fontSize: 24, lineHeight: 1,
  };

  return (
    <section aria-label={label} data-card-deck style={{ minWidth: 0 }}>
      <div
        ref={trackRef}
        role="group"
        aria-label={`${label}, ${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`}
        tabIndex={cards.length > 1 ? 0 : undefined}
        onScroll={readPosition}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
          event.preventDefault();
          move(event.key === 'ArrowRight' ? 1 : -1);
        }}
        style={{
          position: 'relative',
          display: 'flex',
          gap: 'var(--space-3)',
          margin: '0 -18px',
          padding: '8px 18px 18px',
          overflowX: 'auto',
          overflowY: 'hidden',
          scrollSnapType: 'x mandatory',
          scrollPaddingInline: 18,
          scrollbarWidth: 'none',
          overscrollBehaviorX: 'contain',
        }}
      >
        {cards.map((card, index) => (
          <div
            key={React.isValidElement(card) && card.key != null ? card.key : index}
            style={{ display: 'flex', flex: cards.length > 1 ? '0 0 min(318px, 88%)' : '1 0 100%', minWidth: 0, scrollSnapAlign: 'start' }}
          >
            {card}
          </div>
        ))}
      </div>
      {cards.length > 1 ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-3)', marginTop: -10, fontFamily: font.body, fontSize: 14, color: color.textMuted }}>
          <button type="button" aria-label="Card before" disabled={at === 0} onClick={() => move(-1)} style={{ ...arrow, opacity: at === 0 ? .25 : 1, cursor: at === 0 ? 'default' : 'pointer' }}>‹</button>
          <span role="status" style={{ minWidth: 52, textAlign: 'center' }}>{at + 1} of {cards.length}</span>
          <button type="button" aria-label="Next card" disabled={at === last} onClick={() => move(1)} style={{ ...arrow, opacity: at === last ? .25 : 1, cursor: at === last ? 'default' : 'pointer' }}>›</button>
        </div>
      ) : null}
    </section>
  );
}

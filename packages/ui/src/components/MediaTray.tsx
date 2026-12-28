import * as React from 'react';
import { MediaIcon } from './MediaTile';
import type { MediaTileKind } from './MediaTile';

export interface MediaTrayItem {
  id: number;
  kind: MediaTileKind;
  /** A small picture, null when one can't be made, undefined while it is being made. */
  thumb?: string | null;
  /** 0 to 1. */
  progress: number;
  failed?: boolean;
}

export interface MediaTrayProps {
  items: MediaTrayItem[];
  sending: boolean;
  /** False once the message itself is on its way, when taking a file out would no longer stop it. */
  removable?: boolean;
  onRemove: (id: number) => void;
}

const REMOVE_MARK = 'radial-gradient(circle at 1.625rem 1.125rem, rgba(9, 10, 9, 0.92) 0.6875rem, transparent 0.75rem)';

/** Photos and videos picked and not sent yet, with a way to take each one out. */
export function MediaTray({ items, sending, removable = true, onRemove }: MediaTrayProps) {
  if (!items.length) return null;
  return (
    <ul
      aria-label="Ready to send"
      style={{
        display: 'flex',
        gap: 'var(--space-2)',
        margin: 0,
        padding: 'var(--space-2) var(--space-2) var(--space-1) 0',
        overflowX: 'auto',
        overscrollBehaviorX: 'contain',
        listStyle: 'none',
        scrollbarWidth: 'none',
      }}
    >
      {items.map((item, index) => {
        const label = `${item.kind === 'video' ? 'Video' : 'Photo'} ${index + 1}`;
        const percent = Math.round(item.progress * 100);
        const face: React.CSSProperties = {
          display: 'grid',
          placeItems: 'center',
          boxSizing: 'border-box',
          width: '100%',
          height: '100%',
          border: `var(--hair) solid ${item.failed ? 'var(--sig-err)' : 'var(--line-2)'}`,
          borderRadius: 'var(--r-card)',
          background: 'var(--ground)',
          color: 'var(--ink-mute)',
          objectFit: 'cover',
        };
        const note = item.failed ? 'Not sent' : sending ? `${percent}%` : item.kind === 'video' ? 'Video' : null;
        return (
          <li key={item.id} data-failed={item.failed || undefined} style={{ position: 'relative', flex: '0 0 auto', width: '5.25rem', height: '5.25rem' }}>
            {item.thumb
              ? <img src={item.thumb} alt={label} style={face} />
              : <div role="img" aria-label={label} aria-busy={item.thumb === undefined} style={face}><MediaIcon name={item.kind} /></div>}
            {note ? (
              <span
                {...(sending && !item.failed ? { role: 'progressbar', 'aria-label': `${label} upload`, 'aria-valuenow': percent } : {})}
                style={{
                  position: 'absolute',
                  inset: 'auto var(--hair) var(--hair)',
                  padding: '0.1875rem 0',
                  borderRadius: '0 0 var(--r-card) var(--r-card)',
                  background: 'rgba(9, 10, 9, 0.78)',
                  color: item.failed ? 'var(--sig-err)' : 'var(--ink)',
                  fontFamily: 'var(--font-body)',
                  fontSize: '0.6875rem',
                  textAlign: 'center',
                  pointerEvents: 'none',
                }}
              >
                {note}
              </span>
            ) : null}
            {/* A full size tap area around a smaller mark. */}
            {removable ? <button
              type="button"
              aria-label={sending ? `Stop and remove ${label}` : `Remove ${label}`}
              onClick={() => onRemove(item.id)}
              style={{
                position: 'absolute',
                top: 'calc(var(--space-2) * -1)',
                right: 'calc(var(--space-2) * -1)',
                width: 'var(--touch-min)',
                height: 'var(--touch-min)',
                padding: 0,
                border: 0,
                background: REMOVE_MARK,
                color: 'var(--ink)',
                fontFamily: 'var(--font-body)',
                fontSize: '1.125rem',
                lineHeight: '2.25rem',
                textIndent: '0.5rem',
                cursor: 'pointer',
              }}
            >
              &times;
            </button> : null}
          </li>
        );
      })}
    </ul>
  );
}

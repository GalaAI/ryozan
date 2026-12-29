import * as React from 'react';

export type MediaTileKind = 'photo' | 'video';

/** Line icons for photos and videos: the picker button, and a file that can't be drawn. */
export function MediaIcon({ name, size = 28 }: { name: MediaTileKind | 'camera'; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === 'camera' ? (
        <>
          <path d="M4 8h3l1.6-2.5h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
          <circle cx="12" cy="13" r="3.4" />
        </>
      ) : (
        <>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          {name === 'video' ? <path d="m10 9 5 3-5 3Z" /> : <><circle cx="8.5" cy="10" r="1.5" /><path d="m4 17 5-4 3 2 4-4 5 5" /></>}
        </>
      )}
    </svg>
  );
}

const cover: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };

export interface MediaTileProps {
  kind: MediaTileKind;
  src: string;
  label: string;
  onOpen: () => void;
}

/** One photo or video in a message. If it can't be drawn it stays a tidy tile that still opens. */
export function MediaTile({ kind, src, label, onOpen }: MediaTileProps) {
  // Links can be renewed, so a failure only counts for the link that failed.
  const [failedSrc, setFailedSrc] = React.useState('');
  const fail = () => setFailedSrc(src);
  const shown = failedSrc !== src;
  return (
    <button
      type="button"
      aria-label={`Open ${label}`}
      onClick={onOpen}
      style={{
        position: 'relative',
        display: 'grid',
        placeItems: 'center',
        width: '100%',
        // A set shape, so a photo that is still loading can't push the newest
        // message out of view.
        aspectRatio: '1',
        maxHeight: '46vh',
        padding: 0,
        overflow: 'hidden',
        border: 0,
        borderRadius: 'var(--r-card)',
        background: 'var(--ground)',
        color: 'var(--ink-mute)',
        cursor: 'pointer',
      }}
    >
      <MediaIcon name={kind} />
      {shown && kind === 'photo' ? <img src={src} alt={label} loading="lazy" decoding="async" onError={fail} style={cover} /> : null}
      {shown && kind === 'video' ? (
        <>
          <video src={`${src}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" onError={fail} style={{ ...cover, pointerEvents: 'none' }} />
          <span style={{ position: 'relative', display: 'grid', padding: 'var(--space-2)', borderRadius: '50%', background: 'rgba(9, 10, 9, 0.7)', color: 'rgb(227, 219, 203)' }}><MediaIcon name="video" /></span>
        </>
      ) : null}
    </button>
  );
}

export interface MediaGridProps extends React.HTMLAttributes<HTMLDivElement> {
  /** How many tiles it holds. One fills the row, more sit two across. */
  count: number;
}

/** Holds the tiles of one message. */
export function MediaGrid({ count, style, children, ...rest }: MediaGridProps) {
  return (
    <div
      data-message-media
      style={{
        display: 'grid',
        gridTemplateColumns: count > 1 ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
        gap: 'var(--space-1)',
        minWidth: 'min(62vw, 15rem)',
        marginTop: 'var(--space-1)',
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
}

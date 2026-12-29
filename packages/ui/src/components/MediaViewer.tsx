import * as React from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';
import { IconButton } from './IconButton';
import type { MediaTileKind } from './MediaTile';

export interface MediaViewerProps {
  kind: MediaTileKind;
  src: string;
  /** Says what the picture is and who sent it. */
  label: string;
  index: number;
  count: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  saveLabel: string;
  saving?: boolean;
  onSave: () => void;
  /** Where to open the file by itself, shown after a save that failed. */
  failedHref?: string;
}

const media: React.CSSProperties = { maxWidth: '100%', maxHeight: '100%' };

/** Photos and videos full size, one at a time, with a save button. The host fetches and saves. */
export function MediaViewer({ kind, src, label, index, count, onIndex, onClose, saveLabel, saving, onSave, failedHref }: MediaViewerProps) {
  const [broken, setBroken] = React.useState(-1);
  const dialogRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const opener = document.activeElement;
    dialogRef.current?.focus();
    return () => { if (opener instanceof HTMLElement) opener.focus(); };
  }, []);

  const step = (by: number) => onIndex((index + by + count) % count);
  const many = count > 1;

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') onClose();
        if (many && event.key === 'ArrowRight') step(1);
        if (many && event.key === 'ArrowLeft') step(-1);
        if (event.key === 'Tab') {
          const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('button, a, video')];
          const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
          if (document.activeElement === edge || document.activeElement === event.currentTarget) {
            event.preventDefault();
            stops[event.shiftKey ? stops.length - 1 : 0]?.focus();
          }
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'grid',
        gridTemplateRows: 'auto minmax(0, 1fr) auto',
        gap: 'var(--space-3)',
        padding: 'max(var(--space-3), env(safe-area-inset-top)) var(--space-3) max(var(--space-4), env(safe-area-inset-bottom))',
        outline: 0,
        background: 'rgba(3, 4, 3, 0.96)',
        // Always light on dark, in either theme.
        color: 'rgb(227, 219, 203)',
        fontFamily: 'var(--font-body)',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span aria-live="polite" style={{ fontSize: 'var(--text-sm)' }}>{many ? `${index + 1} of ${count}` : ''}</span>
        <IconButton label="Close" shape="pill" onClick={onClose}><span aria-hidden="true">&times;</span></IconButton>
      </header>

      <div style={{ display: 'grid', placeItems: 'center', minHeight: 0 }}>
        {broken === index ? (
          <p style={{ margin: 0, textAlign: 'center' }}>This {kind} won&rsquo;t show here. Save it to open it on your device.</p>
        ) : kind === 'video' ? (
          <video key={index} src={src} controls playsInline preload="metadata" aria-label={label} onError={() => setBroken(index)} style={media} />
        ) : (
          // Pressing and holding a photo also offers "Save to Photos" on an iPhone.
          <img key={index} src={src} alt={label} onError={() => setBroken(index)} style={{ ...media, objectFit: 'contain', WebkitTouchCallout: 'default' }} />
        )}
      </div>

      <footer style={{ display: 'grid', gap: 'var(--space-2)', justifyItems: 'center' }}>
        {failedHref ? (
          <p role="alert" style={{ margin: 0, fontSize: 'var(--text-sm)', textAlign: 'center' }}>
            That didn&rsquo;t save. Try again, or <a href={failedHref} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>open it by itself</a>.
          </p>
        ) : null}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-3)' }}>
          {many ? <IconButton label="Previous" shape="pill" onClick={() => step(-1)}><span aria-hidden="true">&#8249;</span></IconButton> : null}
          <Button size="lg" disabled={saving} aria-live="polite" onClick={onSave} style={{ background: 'rgb(183, 149, 232)', color: 'rgb(18, 16, 12)' }}>{saveLabel}</Button>
          {many ? <IconButton label="Next" shape="pill" onClick={() => step(1)}><span aria-hidden="true">&#8250;</span></IconButton> : null}
        </div>
      </footer>
    </div>,
    document.body,
  );
}

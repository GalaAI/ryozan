import * as React from 'react';
import { color, font, radius, motion } from '../tokens';
import { Badge, type BadgeTone } from './Badge';

/**
 * Booking request card: the staff view of one collector's booking inquiry.
 *
 * Registered from the Ryozan app's Courier thread card (CourierBookingInquiryCard),
 * so Courier, the phone portal and AInbox show the same card. Sizes are the
 * app card's own values; colours are tokens. Purely presentational: the host
 * formats dates, resolves image URLs and passes staff actions as children
 * (for example BookingApprovalCard).
 */

export type BookingRequestVariant = 'thread' | 'booky';

export interface BookingRequestReference {
  /** Small image shown in the card. */
  thumbUrl: string;
  /** Full-resolution image handed to onOpenImage. */
  fullUrl: string;
  /** Shown in the frame in place of the picture, e.g. while it loads. */
  note?: string;
}

export interface BookingRequestCardProps {
  clientName: React.ReactNode;
  /** Booking status, e.g. pending, quoted, confirmed. Drives the state LED edge and badge. */
  status: string;
  statusLabel?: React.ReactNode;
  participantCount?: number;
  consultationMethod?: string | null;
  isConsultation?: boolean;
  artistName?: React.ReactNode;
  style?: React.ReactNode;
  placement?: React.ReactNode;
  /** Already formatted, e.g. "Sat, Dec 5, 2026 at 1:00 PM". */
  requestedSlots?: readonly string[];
  /** Already formatted booked time, shown as "Booked …". */
  bookedLabel?: React.ReactNode;
  loading?: boolean;
  writtenRequest?: React.ReactNode;
  email?: string | null;
  phone?: string | null;
  referenceCode?: string | null;
  sizeEstimate?: React.ReactNode;
  budget?: React.ReactNode;
  timeline?: React.ReactNode;
  references?: readonly BookingRequestReference[];
  collectorNotes?: React.ReactNode;
  staffNotes?: React.ReactNode;
  onOpenImage?: (url: string, index: number) => void;
  /** Drawn right under the reference pictures, such as the enlarged one. */
  referenceView?: React.ReactNode;
  /** `thread` is Courier and AInbox; `booky` is the phone portal's Courier thread card. */
  variant?: BookingRequestVariant;
  /** Staff actions for this request, such as the approval card. */
  children?: React.ReactNode;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  pending: 'pending',
  quoted: 'info',
  confirmed: 'ok',
  completed: 'gold',
  cancelled: 'danger',
};

const STATUS_EDGE: Record<string, string> = {
  pending: color.pending,
  confirmed: color.ok,
  completed: 'var(--sig-live)',
  cancelled: color.danger,
  imported: color.textMuted,
};

/** State LED width and how far its beam reaches into the card. */
const LED_W = 4;
const LED_BEAM = 44;
/** Beam strength at the edge, as a percent of the state color. */
const LED_BEAM_MIX = 8;

const svg = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': true } as const;

export const BookingRequestIcons = {
  user: <svg {...svg}><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>,
  palette: (
    <svg {...svg}>
      <circle cx="12" cy="12" r="10" /><circle cx="12" cy="8" r="1.5" fill="currentColor" />
      <circle cx="8" cy="12" r="1.5" fill="currentColor" /><circle cx="16" cy="12" r="1.5" fill="currentColor" />
      <circle cx="12" cy="16" r="1.5" fill="currentColor" />
    </svg>
  ),
  pin: <svg {...svg}><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0z" /><circle cx="12" cy="10" r="3" /></svg>,
  calendar: <svg {...svg}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>,
  mail: <svg {...svg}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>,
  phone: (
    <svg {...svg}>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.91.32 1.8.57 2.65a2 2 0 0 1-.45 2.11L8 9.72a16 16 0 0 0 6.28 6.28l1.24-1.23a2 2 0 0 1 2.11-.45c.85.25 1.74.45 2.65.57A2 2 0 0 1 22 16.92z" />
    </svg>
  ),
  hash: <svg {...svg}><path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" /></svg>,
  ruler: <svg {...svg}><path d="M4 17 17 4l3 3L7 20l-3-3z" /><path d="m14 7 3 3M11 10l2 2M8 13l3 3" /></svg>,
  dollar: <svg {...svg}><path d="M12 2v20m5-17H9.5a3.5 3.5 0 1 0 0 7h5a3.5 3.5 0 1 1 0 7H7" /></svg>,
  clock: <svg {...svg}><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></svg>,
} as const;

function MetaItem({ icon, booky, children }: { icon?: React.ReactNode; booky: boolean; children: React.ReactNode }) {
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4.8, fontSize: 12.48, color: booky ? 'var(--ink-dim)' : 'var(--muted)' }}>
      {icon ? <span style={{ display: 'inline-flex', opacity: 0.6 }}>{icon}</span> : null}
      {children}
    </span>
  );
}

function Chip({ icon, href, mono, children }: { icon?: React.ReactNode; href?: string; mono?: boolean; children: React.ReactNode }) {
  const [hover, setHover] = React.useState(false);
  const style: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4.8,
    paddingBlock: 4,
    paddingInline: 9.6,
    background: color.panel,
    border: `1px solid ${hover && href ? color.gold : color.panelBorder}`,
    borderRadius: radius.pill,
    fontFamily: mono ? font.mono : undefined,
    fontSize: mono ? 11.68 : 12.48,
    color: hover && href ? color.gold : mono ? 'var(--muted)' : color.text,
    textDecoration: 'none',
    transition: `border-color ${motion.fast}`,
    whiteSpace: 'nowrap',
  };
  const content = <>{icon}{icon ? ' ' : null}{children}</>;
  return href ? (
    <a href={href} style={style} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>{content}</a>
  ) : (
    <span style={style}>{content}</span>
  );
}

function Thumb({ reference, index, onOpen }: { reference: BookingRequestReference; index: number; onOpen?: (url: string, index: number) => void }) {
  const [hover, setHover] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);
  const note = reference.note ?? (failed === reference.thumbUrl ? 'No preview' : null);
  return (
    <button
      type="button"
      aria-label={`Open reference ${index + 1} at full resolution`}
      onClick={() => onOpen?.(reference.fullUrl, index)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        position: 'relative',
        width: 72,
        height: 72,
        borderRadius: 6,
        overflow: 'hidden',
        border: `1px solid ${hover ? color.gold : color.borderSubtle}`,
        transition: `border-color ${motion.fast}`,
        padding: 0,
        background: 'var(--surface-2)',
        cursor: 'pointer',
        display: 'block',
      }}
    >
      {note ? (
        <span style={{ display: 'block', padding: '9px 4px 0', color: 'var(--muted)', fontFamily: font.body, fontSize: 11, lineHeight: 1.25, textAlign: 'center' }}>{note}</span>
      ) : (
        <img
          src={reference.thumbUrl}
          alt={`Reference ${index + 1}`}
          onError={() => setFailed(reference.thumbUrl)}
          style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'center', display: 'block' }}
        />
      )}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          right: 5,
          bottom: 5,
          width: 22,
          height: 22,
          display: 'grid',
          placeItems: 'center',
          border: '1px solid rgba(var(--cream-rgb), .56)',
          borderRadius: '50%',
          color: 'var(--accent-cream)',
          background: 'var(--well)',
          boxShadow: 'var(--shadow-md)',
          pointerEvents: 'none',
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" width={13} height={13} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
          <circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4 4" />
        </svg>
      </span>
    </button>
  );
}

function Note({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ minWidth: 0, paddingBlock: 8.8, paddingInline: 10.4, border: '1px solid var(--line)', borderRadius: 6, background: 'var(--surface-2)' }}>
      <span style={{ display: 'block', marginBottom: 4, color: 'var(--gold-fill)', fontFamily: font.mono, fontSize: 8.96, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase' }}>{label}</span>
      <p style={{ margin: 0, color: color.textMuted, fontSize: 11.84, lineHeight: 1.45 }}>{children}</p>
    </div>
  );
}

export function BookingRequestCard({
  clientName,
  status,
  statusLabel,
  participantCount,
  consultationMethod,
  isConsultation,
  artistName,
  style,
  placement,
  requestedSlots = [],
  bookedLabel,
  loading,
  writtenRequest,
  email,
  phone,
  referenceCode,
  sizeEstimate,
  budget,
  timeline,
  references = [],
  collectorNotes,
  staffNotes,
  onOpenImage,
  referenceView,
  variant = 'thread',
  children,
}: BookingRequestCardProps) {
  const booky = variant === 'booky';
  const I = BookingRequestIcons;
  const ledColor = booky && status === 'pending' ? 'rgb(var(--brick-red-rgb))' : (STATUS_EDGE[status] ?? 'var(--line)');
  return (
    <div
      data-ryozan-booking-request={variant}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10.4,
        width: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
        paddingBlock: 12,
        paddingInlineStart: 13.6 + LED_W + 4,
        paddingInlineEnd: 13.6,
        border: `1px solid ${booky ? 'rgba(var(--cream-rgb), .3)' : color.panelBorder}`,
        borderRadius: booky ? 19 : 8,
        background: booky ? 'var(--surface)' : color.panel,
        overflow: 'visible',
        transition: `border-color ${motion.fast}, background ${motion.fast}`,
      }}
    >
      {/* State LED (Phosphor panel edge, LW-01): an inset edge on a layer that
          inherits the card's radius, so it hugs the outside left edge and
          tapers to nothing as it wraps the top and bottom corners. The beam
          is the faint wash the lit edge throws into the gutter; it breathes
          slowly while the edge itself stays steady. */}
      <span
        aria-hidden="true"
        data-ryozan-state-led={status}
        style={{
          position: 'absolute',
          inset: -1,
          borderRadius: (booky ? 19 : 8) + 1,
          pointerEvents: 'none',
          boxShadow: `inset ${LED_W}px 0 0 ${ledColor}`,
        }}
      >
        <span
          className="ryozan-state-led__beam"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            background: `linear-gradient(90deg, color-mix(in srgb, ${ledColor} ${LED_BEAM_MIX}%, transparent), transparent ${LED_BEAM}px)`,
          }}
        />
      </span>

      <div style={{ position: 'relative', flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5.12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 7.2, minWidth: 0 }}>
            {booky ? null : <span style={{ fontWeight: 600, fontSize: 15.2, color: color.text }}>{clientName}</span>}
            {participantCount !== undefined && (
              <span style={{ color: 'var(--muted)', fontFamily: font.mono, fontSize: 9.28, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                {participantCount} participant{participantCount !== 1 ? 's' : ''}
              </span>
            )}
          </div>
          <Badge tone={STATUS_TONE[status] ?? 'neutral'}>{statusLabel ?? status}</Badge>
          {isConsultation && (
            <MetaItem booky={booky}>Consultation{consultationMethod ? ` - ${consultationMethod.replace('_', ' ')}` : ''}</MetaItem>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {artistName && <MetaItem icon={I.user} booky={booky}>{artistName}</MetaItem>}
          {style && <MetaItem icon={I.palette} booky={booky}>{style}</MetaItem>}
          {placement && <MetaItem icon={I.pin} booky={booky}>{placement}</MetaItem>}
          {requestedSlots.map((slot, index) => (
            <MetaItem key={`${slot}-${index}`} icon={I.calendar} booky={booky}>
              Requested{requestedSlots.length > 1 ? ` option ${index + 1}` : ''}: {slot}
            </MetaItem>
          ))}
          {bookedLabel && <MetaItem icon={I.calendar} booky={booky}>Booked {bookedLabel}</MetaItem>}
          {loading && <span style={{ display: 'flex', alignItems: 'center', fontSize: 12.48, color: color.gold }}>Loading full intake...</span>}
        </div>

        {/* One column: the written request runs the full card width, the references
            sit in their own row under it, and the contact chips follow. A side-by-side
            row let three thumbnails squeeze the request to a word or two per line on a
            phone (Courier thread, Dec 8). */}
        {writtenRequest && (
          <div
            style={{
              minWidth: 0,
              paddingBlock: 8,
              paddingInline: 9.28,
              borderLeft: '2px solid var(--line-live)',
              background: booky ? 'var(--surface-3)' : 'var(--gold-wash)',
            }}
          >
            <span style={{ display: 'block', marginBottom: 3.52, color: 'rgba(var(--cream-rgb), .58)', fontFamily: font.btn, fontSize: 8, letterSpacing: '0.13em', textTransform: 'uppercase' }}>
              Written request
            </span>
            <p style={{ margin: 0, color: booky ? 'var(--ink-dim)' : 'var(--accent-cream)', fontSize: 11.68, lineHeight: 1.48, whiteSpace: 'pre-wrap' }}>
              {writtenRequest}
            </p>
          </div>
        )}
        {references.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {references.map((reference, i) => (
              <Thumb key={`${reference.fullUrl}-${i}`} reference={reference} index={i} onOpen={onOpenImage} />
            ))}
          </div>
        )}
        {referenceView}

        {(email || phone || referenceCode || sizeEstimate || budget || timeline) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5.12 }}>
          {email && <Chip icon={I.mail} href={`mailto:${email}`}>{email}</Chip>}
          {phone && <Chip icon={I.phone} href={`tel:${phone}`}>{phone}</Chip>}
          {referenceCode && <Chip icon={I.hash} mono>{referenceCode}</Chip>}
          {sizeEstimate && <Chip icon={I.ruler}>{sizeEstimate}</Chip>}
          {budget && <Chip icon={I.dollar}>{budget}</Chip>}
          {timeline && <Chip icon={I.clock}>{timeline}</Chip>}
        </div>
        )}

        {(collectorNotes || staffNotes) && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))', gap: 8 }}>
            {collectorNotes && <Note label="Collector notes">{collectorNotes}</Note>}
            {staffNotes && <Note label="Staff notes">{staffNotes}</Note>}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

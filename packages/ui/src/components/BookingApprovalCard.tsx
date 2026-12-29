import * as React from 'react';
import { color } from '../tokens';
import { Button } from './Button';
import { StatusText } from './Badge';
import { TextField } from './TextField';
import { TextArea } from './TextArea';
import { Chip, ChipGroup } from './Chip';

/**
 * Booking approval card: staff pick one of the collector's offered times (or
 * another time agreed by message), confirm the deposit and approve.
 *
 * Registered from the Ryozan app's BookingApprovalPanel. Purely presentational:
 * the host loads the approval defaults, formats slots and prices, and performs
 * the approval through `onApprove`. The card never calls an API itself.
 */

export interface ApprovalSlot {
  date: string;
  time: string;
}

export type ApprovalDepositSource = 'artist_default' | 'booking' | 'session_type' | 'duration_rule' | 'consultation';

export interface ApprovalDefaults {
  deposit_amount: number;
  deposit_source: ApprovalDepositSource;
  duration_minutes: number;
  stripe_ready: boolean;
  can_self_onboard: boolean;
  artist_name: string;
}

export interface ApprovalRequest {
  scheduled_date: string;
  scheduled_time: string;
  duration_minutes?: number;
  deposit_amount: number;
  artist_message?: string;
}

export interface ApprovalResult {
  scheduled_date: string;
  scheduled_time: string;
  deposit_amount: number;
  deposit_link_sent: boolean;
  email_queued: boolean;
  /** The host has no way to send email yet. */
  email_off?: boolean;
  deposit_url?: string | null;
  /** Booking status after the approval: quoted while something is still due, else confirmed. */
  status?: string;
  /** True when the host forwards an idempotent response for an existing approval. */
  already_approved?: boolean;
}

export interface BookingApprovalCardProps {
  requireCollectorConfirmation?: boolean;
  /** The collector's offered times, already validated (date and time both set). */
  offered: readonly ApprovalSlot[];
  /** Approval defaults; null while loading. */
  defaults: ApprovalDefaults | null;
  /** Error from loading defaults, shown in the card. */
  loadError?: string | null;
  initialSlot?: ApprovalSlot | null;
  initialCustom?: boolean;
  /** Length picked elsewhere for the handed-over time; otherwise the default. */
  initialDuration?: number | null;
  /** Formats a slot for display, e.g. "Sat, Dec 5, 2026 at 1:00 PM". */
  formatSlot: (date: string, time: string) => string;
  /** The collector-facing price for a base deposit (shop price adjustment applied). */
  collectorPrice: (amount: number) => number;
  /** Performs the approval. Resolve with the result; reject with an Error to show its message. */
  onApprove: (request: ApprovalRequest) => Promise<ApprovalResult>;
  onApproved?: (result: ApprovalResult) => void;
  /** Starts Stripe Connect onboarding for the artist (only offered when they can self-onboard). */
  onConnectStripe?: () => Promise<void>;
  onMessage?: () => void;
  messageLabel?: string;
  /**
   * Draw no frame of its own. Inside a phone page thread the request card is
   * already the container, so a second framed box would read as a nested card
   * (Ryozan-068). The times, fields and Approve button stay as they are.
   */
  bare?: boolean;
  /**
   * Show the deposit and note fields before a time is picked. For a host with
   * no page around the card (a chat), where the whole form should be in view.
   */
  alwaysOpen?: boolean;
  /** One-tap deposit amounts above the deposit field; 0 reads "No deposit". */
  depositPresets?: readonly number[];
  /** Give the note to the collector a paragraph field instead of one line. */
  noteMultiline?: boolean;
  /**
   * Loads the artist's open start times ("14:00") for a day typed under
   * "Another time". They are offered as pills; any time can still be typed, and
   * the host checks it on approval either way.
   */
  loadOpenTimes?: (date: string, durationMinutes?: number) => Promise<readonly string[]>;
  /** One plain line on what the approve button will do with these exact values. */
  describeOutcome?: (request: ApprovalRequest) => string;
}

const DEPOSIT_SOURCE_HINT: Record<ApprovalDepositSource, string> = {
  artist_default: 'From artist deposit settings',
  booking: 'Saved on this booking',
  session_type: 'Artist preset for this session',
  duration_rule: 'Shop default for this length',
  consultation: 'Consultations take no deposit',
};

/** "14:30" as "2:30 PM", for an open-time pill whose day is already chosen. */
function timeLabel(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return time;
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

function sameSlot(a: ApprovalSlot | null, b: ApprovalSlot | null): boolean {
  return Boolean(a && b && a.date === b.date && a.time === b.time);
}

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Could not approve this request';
}

const shell: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: 7.2,
  padding: 10.4,
  marginBottom: 12,
  minWidth: 0,
  border: '1px solid var(--line-2)',
  borderRadius: 10,
  background: 'var(--gold-wash)',
};

const bareShell: React.CSSProperties = {
  ...shell,
  padding: 0,
  marginBottom: 0,
  border: 0,
  borderRadius: 0,
  background: 'transparent',
};

const slotChip: React.CSSProperties = { minHeight: 'var(--touch-min)' };

const row: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 9.6, flexWrap: 'wrap' };
const copy: React.CSSProperties = { whiteSpace: 'normal', overflowWrap: 'anywhere' };

export function BookingApprovalCard({
  requireCollectorConfirmation = false,
  offered,
  defaults,
  loadError,
  initialSlot = null,
  initialCustom = false,
  initialDuration,
  formatSlot,
  collectorPrice,
  onApprove,
  onApproved,
  onConnectStripe,
  onMessage,
  messageLabel = 'Message to coordinate',
  bare = false,
  alwaysOpen = false,
  depositPresets,
  noteMultiline = false,
  loadOpenTimes,
  describeOutcome,
}: BookingApprovalCardProps) {
  const initialIsOffered = initialSlot ? offered.some((slot) => sameSlot(slot, initialSlot)) : false;
  const [selected, setSelected] = React.useState<ApprovalSlot | null>(initialIsOffered ? initialSlot : null);
  const [custom, setCustom] = React.useState(initialCustom || Boolean(initialSlot && !initialIsOffered));
  const [customDate, setCustomDate] = React.useState(initialSlot && !initialIsOffered ? initialSlot.date : '');
  const [customTime, setCustomTime] = React.useState(initialSlot && !initialIsOffered ? initialSlot.time : '');
  const [deposit, setDeposit] = React.useState(defaults ? String(defaults.deposit_amount) : '');
  const [note, setNote] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [connecting, setConnecting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ApprovalResult | null>(null);
  /** Open times for `date`; null times while they load or when they could not be read. */
  const [openTimes, setOpenTimes] = React.useState<{ date: string; times: readonly string[] | null; failed?: boolean } | null>(null);

  // Prefill the deposit once the defaults arrive.
  const prefilled = React.useRef(Boolean(defaults));
  React.useEffect(() => {
    if (defaults && !prefilled.current) {
      prefilled.current = true;
      setDeposit(String(defaults.deposit_amount));
    }
  }, [defaults]);

  const chosen: ApprovalSlot | null = custom
    ? (customDate && customTime ? { date: customDate, time: customTime } : null)
    : selected;
  const open = alwaysOpen || custom || selected !== null;
  const chosenDuration = (initialDuration && chosen && initialSlot && sameSlot(chosen, initialSlot))
    ? initialDuration
    : defaults?.duration_minutes;
  const depositValue = Number(deposit);
  const depositValid = deposit.trim() !== '' && Number.isFinite(depositValue) && depositValue >= 0;
  const needsDeposit = depositValid && depositValue > 0;

  const openTimesDuration = defaults?.duration_minutes;
  React.useEffect(() => {
    if (!loadOpenTimes || !custom || !/^\d{4}-\d{2}-\d{2}$/.test(customDate)) return undefined;
    let stale = false;
    setOpenTimes({ date: customDate, times: null });
    loadOpenTimes(customDate, openTimesDuration)
      .then((times) => { if (!stale) setOpenTimes({ date: customDate, times }); })
      .catch(() => { if (!stale) setOpenTimes({ date: customDate, times: null, failed: true }); });
    return () => { stale = true; };
  }, [loadOpenTimes, custom, customDate, openTimesDuration]);

  const canSubmit = Boolean(chosen && depositValid && defaults && !submitting);
  const shownError = error ?? loadError ?? null;

  const pick = (slot: ApprovalSlot) => {
    setCustom(false);
    setSelected(sameSlot(slot, selected) ? null : slot);
    setError(null);
  };

  const request: ApprovalRequest | null = chosen && depositValid ? {
    scheduled_date: chosen.date,
    scheduled_time: chosen.time,
    duration_minutes: chosenDuration,
    deposit_amount: Math.round(depositValue * 100) / 100,
    artist_message: note.trim() || undefined,
  } : null;

  const submit = async () => {
    if (!request || !defaults || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const approved = await onApprove(request);
      setResult(approved);
      onApproved?.(approved);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const connectStripe = async () => {
    if (!onConnectStripe) return;
    setConnecting(true);
    try {
      await onConnectStripe();
    } catch (err) {
      setError(errorMessage(err));
      setConnecting(false);
    }
  };

  if (result) {
    const when = formatSlot(result.scheduled_date, result.scheduled_time);
    const outcome = result.already_approved
      ? `Already approved for ${when}. Nothing changed and nothing was sent again.`
      : result.deposit_amount > 0
      ? `Approved for ${when}. $${collectorPrice(result.deposit_amount)} deposit due.`
      : result.status === "quoted"
        ? `Offered ${when}. Waiting for the client to confirm. No deposit needed.`
        : `Approved and booked for ${when}. No deposit needed.`;
    const email = result.already_approved
      ? 'The client already has this approval.'
      : result.email_off
      ? `Email is not set up yet, so nobody was emailed. ${result.deposit_url ? 'Send the client the deposit link below.' : 'Tell the client yourself.'}`
      : !result.email_queued
      ? result.deposit_url
        ? 'No client email on file. Send them the deposit link below.'
        : 'No client email on file, so no email was sent.'
      : result.deposit_link_sent
        ? 'Approval email with the deposit link is on its way to the client.'
        : 'Approval email is on its way to the client. It has no deposit link.';
    return (
      <div style={bare ? bareShell : shell} data-booking-approval="done" aria-live="polite">
        <StatusText style={copy} tone="ok">{outcome}</StatusText>
        <StatusText style={copy} tone={result.email_queued ? 'info' : 'pending'}>{email}</StatusText>
        {!result.email_queued && result.deposit_url && (
          <>
            <TextField label="Deposit link" value={result.deposit_url} readOnly onFocus={(e) => e.target.select()} />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => { void navigator.clipboard?.writeText(result.deposit_url ?? '').catch(() => {}); }}
            >
              Copy deposit link
            </Button>
          </>
        )}
      </div>
    );
  }

  return (
    <div style={bare ? bareShell : shell} data-booking-approval="open" aria-label="Approve this request">
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4.8, fontSize: 11.52, fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Approve request
        </span>
        <span style={{ color: color.textMuted, fontSize: 10.88 }}>
          {alwaysOpen && !onMessage
            ? (offered.length ? 'Pick a requested time or offer a new one' : 'Offer a time')
            : (offered.length ? 'Pick a time or message to coordinate' : 'Set a time or message to coordinate')}
        </span>
      </div>

      {/* Time choices are the design system's selectable pill (Chip: time
          slots, session types, artists), the same control as the booking
          sheet. Hit area is raised to the touch minimum. */}
      <ChipGroup>
        {offered.map((slot) => (
          <Chip
            key={`${slot.date}-${slot.time}`}
            selected={!custom && sameSlot(slot, selected)}
            onClick={() => pick(slot)}
            style={slotChip}
          >
            {formatSlot(slot.date, slot.time)}
          </Chip>
        ))}
        <Chip selected={custom} onClick={() => { setCustom(!custom); setSelected(null); setError(null); }} style={slotChip}>
          Another time
        </Chip>
      </ChipGroup>

      {custom && (
        <div style={row}>
          <TextField label="Date" type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)} />
          <TextField label="Time" type="time" value={customTime} onChange={(e) => setCustomTime(e.target.value)} />
        </div>
      )}
      {custom && openTimes && openTimes.date === customDate && (
        openTimes.times?.length ? (
          <ChipGroup label="Open that day">
            {openTimes.times.map((time) => (
              <Chip key={time} selected={customTime === time} onClick={() => { setCustomTime(time); setError(null); }} style={slotChip}>
                {timeLabel(time)}
              </Chip>
            ))}
          </ChipGroup>
        ) : (
          <StatusText style={copy} tone="neutral" dot={false} aria-live="polite">
            {openTimes.failed
              ? 'Could not read the calendar. Type a time and it is checked when you approve.'
              : openTimes.times
                ? 'No open times listed that day. A time you type is still checked when you approve.'
                : 'Checking the calendar...'}
          </StatusText>
        )
      )}

      {open && (
        <>
          {depositPresets?.length ? (
            <ChipGroup label="Deposit">
              {depositPresets.map((amount) => (
                <Chip key={amount} selected={depositValid && depositValue === amount} onClick={() => setDeposit(String(amount))} style={slotChip}>
                  {amount > 0 ? `$${amount}` : 'No deposit'}
                </Chip>
              ))}
            </ChipGroup>
          ) : null}
          <div style={row}>
            <TextField
              label={depositPresets?.length ? 'Deposit amount ($)' : 'Deposit ($)'}
              type="number"
              inputMode="decimal"
              min={0}
              step={5}
              value={deposit}
              onChange={(e) => setDeposit(e.target.value)}
              hint={defaults
                ? `${DEPOSIT_SOURCE_HINT[defaults.deposit_source]}${needsDeposit ? `. The client pays $${collectorPrice(depositValue)}` : ''}`
                : 'Loading preset...'}
            />
            {noteMultiline ? null : (
              <TextField
                label="Note to the client (optional)"
                value={note}
                maxLength={1000}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </div>
          {noteMultiline && (
            <TextArea
              label="Note to the client (optional)"
              rows={3}
              value={note}
              maxLength={1000}
              onChange={(e) => setNote(e.target.value)}
              hint="Goes in the approval email."
            />
          )}

          {defaults && needsDeposit && (defaults.stripe_ready ? (
            describeOutcome ? null : <StatusText style={copy} tone="ok">The approval email includes a deposit link.</StatusText>
          ) : (
            <div style={row}>
              <StatusText style={copy} tone="pending">
                Stripe is not connected for {defaults.artist_name}, so no deposit link will be sent. The email says a deposit is due.
              </StatusText>
              {defaults.can_self_onboard && onConnectStripe ? (
                <Button variant="outline" size="sm" type="button" disabled={connecting} onClick={connectStripe}>
                  {connecting ? 'Opening Stripe...' : 'Connect Stripe'}
                </Button>
              ) : (
                <StatusText style={copy} tone="info">Ask {defaults.artist_name} to connect Stripe from their Hub.</StatusText>
              )}
            </div>
          ))}

          {describeOutcome && request && defaults ? (
            <p data-booking-approval-outcome style={{ margin: 0, fontSize: 12.48, lineHeight: 1.5, color: 'var(--muted)', overflowWrap: 'anywhere' }}>
              {describeOutcome(request)}
            </p>
          ) : null}

          <div style={row}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                paddingBlock: 5.6,
                paddingInline: 12,
                border: `1px solid ${color.gold}`,
                borderRadius: 20,
                background: 'var(--gold-wash)',
                fontSize: 12.8,
                fontWeight: 600,
                color: color.gold,
              }}
            >
              {chosen ? formatSlot(chosen.date, chosen.time) : 'Choose a date and time'}
              {chosen && chosenDuration ? ` · ${chosenDuration % 60 === 0 ? `${chosenDuration / 60}h` : `${chosenDuration} min`}` : ''}
              {needsDeposit ? ` · $${depositValue} deposit` : depositValid ? ' · no deposit' : ''}
            </span>
            <Button
              variant="primary"
              size="sm"
              type="button"
              disabled={!canSubmit}
              onClick={submit}
              fullWidth={alwaysOpen}
              // A disabled Button looks live on its own; the open form shows it waiting for a time.
              style={alwaysOpen ? { minHeight: 'var(--touch-min)', opacity: canSubmit ? 1 : 0.45 } : undefined}
            >
              {submitting ? 'Approving...' : needsDeposit ? 'Approve and request deposit' : requireCollectorConfirmation ? 'Offer time' : 'Approve and book'}
            </Button>
          </div>
        </>
      )}

      {shownError && <StatusText style={copy} tone="danger" role="alert">{shownError}</StatusText>}

      {onMessage && (
        <div style={row}>
          <Button variant="ghost" size="sm" type="button" onClick={onMessage}>{messageLabel}</Button>
        </div>
      )}
    </div>
  );
}

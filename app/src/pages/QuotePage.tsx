/**
 * QuotePage: Public quote acceptance page (single-panel design).
 *
 * Client receives email with link → lands here → sees everything
 * in one clean card → picks slot → pays deposit via Stripe.
 */

import { useEffect, useState, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { quotes, type QuotePublicView } from '../lib/api'
import { customerPrice, formatCustomerPrice, formatTime12h } from '../lib/format'
import { Button, MetaList, SectionLabel } from '@ryozan/ui'
import '../styles/quote-flow.css'

function trackGoogleEvent(eventName: string, params: Record<string, string | number | boolean | undefined>) {
  const google = window as Window & {
    gtag?: (command: 'event', target: string, params?: Record<string, string | number | boolean>) => void
  }
  const cleanParams = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined),
  ) as Record<string, string | number | boolean>
  google.gtag?.('event', eventName, cleanParams)
}

export default function QuotePage() {
  const { token } = useParams<{ token: string }>()
  const [quote, setQuote] = useState<QuotePublicView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null)
  const [accepting, setAccepting] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [sendingReply, setSendingReply] = useState(false)
  const [replySent, setReplySent] = useState(false)
  const [lastSentMessage, setLastSentMessage] = useState('')
  const [attachments, setAttachments] = useState<{ file: File; preview: string }[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!token) return
    quotes.getPublic(token)
      .then((q) => {
        setQuote(q)
        if (q.available_slots.length === 1) setSelectedSlot(0)
      })
      .catch((err) => setError(err.message || 'Quote not found'))
      .finally(() => setLoading(false))
  }, [token])

  const handleReply = async () => {
    if (!replyText.trim() || !token) return
    setSendingReply(true)
    try {
      const msg = replyText.trim()
      await quotes.reply(token, msg)
      setLastSentMessage(msg)
      setReplySent(true)
      setReplyText('')
    } catch (err: unknown) {
      // Real error now — the endpoint exists. Surface it instead of
      // silently opening a mailto (the old fallback used to hide the
      // fact that the route 404'd).
      const message = err instanceof Error ? err.message : 'Could not send reply. Please try again.'
      setError(message)
    } finally {
      setSendingReply(false)
    }
  }

  const handleAccept = async () => {
    if (selectedSlot === null || !token) return
    setAccepting(true)
    try {
      if (quote && quote.deposit_amount > 0) trackGoogleEvent('begin_checkout', {
        currency: 'USD',
        value: customerPrice(quote?.deposit_amount ?? 0),
        checkout_type: 'quote_deposit',
        booking_reference: quote?.reference_code || undefined,
        artist_name: quote?.artist_name,
      })
      const { checkout_url } = await quotes.accept(token, selectedSlot)
      window.location.href = checkout_url
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to process')
      setAccepting(false)
    }
  }

  // Loading / error / expired / accepted states
  if (loading) return <PageShell><p>Loading your quote...</p></PageShell>
  if (error || !quote) return <PageShell><h2>Quote Not Found</h2><p>{error || 'This quote link may have expired or is invalid.'}</p></PageShell>
  if (quote.expired) return <PageShell><h2>Quote Expired</h2><p>This quote has expired. Please contact your artist for a new quote.</p></PageShell>
  if (quote.status === 'accepted') return <PageShell><span className="ryozan-state-check" aria-hidden="true">&#10003;</span><h2>You're Booked!</h2><p>{quote.deposit_amount > 0 ? 'Your deposit has been paid and your appointment is confirmed.' : 'Your appointment is confirmed. No deposit was required.'}</p></PageShell>

  const slotDay = (s: { date: string }) =>
    new Date(s.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  const slotTime = (s: { time: string; duration_minutes: number }) => `${formatTime12h(s.time)} · ${s.duration_minutes} min`
  const chosen = selectedSlot !== null ? quote.available_slots[selectedSlot] : null
  const deposit = quote.deposit_amount > 0 ? formatCustomerPrice(quote.deposit_amount) : null
  const estimate = quote.estimated_total_min != null && quote.estimated_total_max != null
    ? (quote.estimated_total_min === quote.estimated_total_max
      ? formatCustomerPrice(quote.estimated_total_min)
      : `${formatCustomerPrice(quote.estimated_total_min)} to ${formatCustomerPrice(quote.estimated_total_max)}`)
    : quote.estimated_total_min != null ? `From ${formatCustomerPrice(quote.estimated_total_min)}` : null
  const piece = [
    quote.description && { label: 'Design', value: quote.description },
    { label: 'Placement', value: quote.placement || 'To be set' },
    { label: 'Size', value: quote.size_estimate || 'To be set' },
    estimate && { label: 'Estimate', value: estimate },
  ].filter(Boolean) as Array<{ label: string; value: string }>
  const ctaLabel = accepting
    ? (deposit ? 'Opening Stripe' : 'Confirming')
    : chosen
      ? `Hold ${slotDay(chosen)}${deposit ? ` · Pay ${deposit}` : ''}`
      : (deposit ? 'Pick a time to pay the deposit' : 'Pick a time to confirm')

  return (
    <div className="quote-page qp">
      <main className="qp-deal">
        <header className="qp-head">
          <SectionLabel className="qp-eyebrow">◈ Your quote</SectionLabel>
          <h1>{quote.artist_name}</h1>
          {quote.reference_code && <span className="qp-ref">#{quote.reference_code}</span>}
        </header>

        <section className="qp-card">
          {quote.artist_message && (
            <div className="qp-bubble">
              <span className="qp-avatar" aria-hidden="true">{quote.artist_name.charAt(0)}</span>
              <p><b>{quote.artist_name}</b>{quote.artist_message}</p>
            </div>
          )}
          {replySent ? (
            <div className="qp-sent">
              <p className="qp-mine">{lastSentMessage}</p>
              {attachments.length > 0 && (
                <div className="qp-thumbs">
                  {attachments.map((a, i) => <img key={i} src={a.preview} alt="" />)}
                </div>
              )}
              <p className="qp-sent-note"><b>Message sent!</b> Create an account to keep this conversation in your portal.</p>
            </div>
          ) : (
            <>
              <div className="qp-reply">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    const files = Array.from(e.target.files || [])
                    const next = files.map(f => ({ file: f, preview: URL.createObjectURL(f) }))
                    setAttachments(prev => [...prev, ...next].slice(0, 3))
                    e.target.value = ''
                  }}
                />
                <button type="button" className="qp-icon" onClick={() => fileInputRef.current?.click()} aria-label="Attach a photo">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" />
                  </svg>
                </button>
                <input
                  type="text"
                  aria-label={`Reply to ${quote.artist_name}`}
                  placeholder={`Reply to ${quote.artist_name}`}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && replyText.trim()) handleReply() }}
                />
                <button
                  type="button"
                  className={`qp-send${replyText.trim() && !sendingReply ? ' on' : ''}`}
                  onClick={handleReply}
                  disabled={!replyText.trim() || sendingReply}
                  aria-label="Send"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" />
                  </svg>
                </button>
              </div>
              {attachments.length > 0 && (
                <div className="qp-thumbs">
                  {attachments.map((a, i) => (
                    <span key={i} className="qp-thumb">
                      <img src={a.preview} alt="" />
                      <button
                        type="button"
                        aria-label="Remove photo"
                        onClick={() => { URL.revokeObjectURL(a.preview); setAttachments(prev => prev.filter((_, j) => j !== i)) }}
                      >✕</button>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        <section className="qp-card">
          <SectionLabel>The piece</SectionLabel>
          <MetaList rows={piece} />
        </section>

        {quote.available_slots.length > 0 && (
          <section className="qp-card">
            <SectionLabel>{quote.available_slots.length === 1 ? 'Your time' : 'Pick a time'}</SectionLabel>
            <div className="qp-slots">
              {quote.available_slots.map((s, i) => (
                <button
                  key={i}
                  type="button"
                  className="qp-slot"
                  aria-pressed={selectedSlot === i}
                  onClick={() => setSelectedSlot(i)}
                >
                  {slotDay(s)} <small>{slotTime(s)}</small>
                </button>
              ))}
            </div>
            <MetaList rows={[{ label: deposit ? 'Deposit today' : 'Deposit', value: deposit || 'None' }]} />
          </section>
        )}

        <Button
          variant="primary"
          size="lg"
          fullWidth
          className="qp-cta"
          style={{ background: 'var(--accent-coral)', color: 'var(--accent-ink)' }}
          onClick={handleAccept}
          disabled={selectedSlot === null || accepting}
        >
          {ctaLabel}
        </Button>
        <p className="qp-note">{deposit ? 'Secure payment powered by Stripe' : 'No payment is required to confirm this appointment.'}</p>
        <img className="qp-mark" src="/assets/brand/ryozan-mark.svg" alt="Ryozan" />
      </main>
    </div>
  )
}

/* Shell for loading/error/accepted states */
function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="ryozan-error-boundary ryozan-state-boundary">
      <section className="ryozan-error-boundary__panel">
        {children}
      </section>
    </main>
  )
}


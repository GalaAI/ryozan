import { useEffect, useState } from 'react'
import { Button, Panel, SectionLabel } from '@ryozan/ui'
import { quotes, type CollectorDepositOffer } from '../../lib/api'

export function CollectorDepositCard({ conversationId, bookingId }: { conversationId: string; bookingId: string }) {
  const [offer, setOffer] = useState<CollectorDepositOffer>()
  const [loading, setLoading] = useState(true)
  const [checkingOut, setCheckingOut] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    quotes.collectorDeposit(conversationId, bookingId).then(
      (value) => {
        if (current) {
          setOffer(value)
          setLoading(false)
        }
      },
      () => {
        if (current) {
          setError('Could not check this deposit offer.')
          setLoading(false)
        }
      },
    )
    return () => { current = false }
  }, [attempt, bookingId, conversationId])

  function refresh() {
    setOffer(undefined)
    setLoading(true)
    setError('')
    setAttempt((current) => current + 1)
  }

  async function pay() {
    if (!offer || !['payable', 'confirmable'].includes(offer.state) || !offer.quote_id || typeof offer.deposit_cents !== 'number' || checkingOut) return
    setCheckingOut(true)
    setError('')
    try {
      const { checkout_url } = await quotes.startCollectorDeposit(conversationId, bookingId, offer.quote_id, offer.deposit_cents)
      window.location.assign(checkout_url)
    } catch {
      setOffer(undefined)
      setError(offer.state === 'confirmable'
        ? 'Could not confirm the appointment. The time may no longer be available. Check the offer or message your artist.'
        : 'Could not open Checkout. The time may no longer be available. Check the offer or message your artist.')
      setCheckingOut(false)
    }
  }

  return <CollectorDepositOfferView offer={offer} loading={loading} checkingOut={checkingOut} error={error} onPay={() => void pay()} onRefresh={refresh} />
}

export function CollectorDepositOfferView({ offer, loading, checkingOut, error, onPay, onRefresh }: {
  offer?: CollectorDepositOffer
  loading: boolean
  checkingOut: boolean
  error: string
  onPay: () => void
  onRefresh: () => void
}) {
  if (offer?.state === 'unavailable' && !error) return null
  const slot = offer?.slot
  const noDeposit = offer?.state === 'confirmable'
  const when = slot
    ? new Intl.DateTimeFormat('en-US', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
    }).format(new Date(`${slot.date}T${slot.time}Z`))
    : ''

  return (
    <Panel aria-label={noDeposit ? "Appointment confirmation" : "Booking deposit"} role="region" surface="flat">
      <SectionLabel tone="gold">{noDeposit ? "Confirm appointment" : "Booking deposit"} {offer?.reference_code && `· ${offer.reference_code}`}</SectionLabel>
      {loading && <p role="status">Checking deposit offer…</p>}
      {offer?.state === 'paid' && <p>Deposit paid.</p>}
      {offer?.state === 'expired' && <p>This deposit offer has expired. Message your artist for a new offer.</p>}
      {(offer?.state === 'payable' || noDeposit) && slot && typeof offer.deposit_cents === 'number' && (
        <>
          <p>{when} · {slot.duration_minutes} minutes</p>
          {noDeposit ? <p>No deposit is required. Confirm this time to book it.</p> : <>
            <p>{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(offer.deposit_cents / 100)} due at Checkout.</p>
            <p>Your booking is not confirmed until payment succeeds.</p>
          </>}
          <Button type="button" fullWidth disabled={checkingOut} onClick={onPay}>
            {noDeposit ? (checkingOut ? 'Confirming…' : 'Confirm appointment') : (checkingOut ? 'Opening Checkout…' : 'Pay deposit')}
          </Button>
        </>
      )}
      {error && (
        <>
          <p role="alert">{error}</p>
          <Button type="button" variant="outline" fullWidth onClick={onRefresh}>Check deposit offer</Button>
        </>
      )}
    </Panel>
  )
}

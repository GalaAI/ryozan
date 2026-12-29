/**
 * Staff approval card for a booking request.
 *
 * Mounts inside the booking's thread (Courier on desktop, the Booky booking
 * card on the phone portal). Staff pick one of the collector's offered times,
 * or enter the time they agreed by message, confirm the deposit (prefilled
 * from the artist's preset), and send. The backend emails the collector
 * "request approved, deposit pending" with a deposit link only when the
 * artist's Stripe Connect account is ready; otherwise this card offers Stripe
 * onboarding instead of a link.
 *
 * The card itself is BookingApprovalCard from @ryozan/ui, the same card AInbox
 * shows. This wrapper only loads the approval defaults and calls the
 * bookings API.
 */
import { useEffect, useMemo, useState } from 'react'
import { BookingApprovalCard, type ApprovalSlot } from '@ryozan/ui'
import {
  bookings as bookingsApi,
  calendar as calendarApi,
  stripeConnect,
  type Booking,
  type BookingApprovalDefaults,
  type BookingApprovalResult,
} from '../../lib/api'
import { customerPrice, formatRequestedSlot, isApprovableStatus, requestedBookingSlots } from '../../lib/format'

export type { ApprovalSlot }

type ApprovableBooking = Pick<Booking, 'id' | 'status' | 'preferred_slots' | 'preferred_date' | 'preferred_time'> &
  Partial<Pick<Booking, 'deposit_authorization_status' | 'booking_kind'>>

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  return 'Could not approve this request'
}

/** What Approve will do with this deposit, before it is pressed. */
function approvalOutcome(deposit: number, stripeReady: boolean): string {
  if (deposit <= 0) return 'Approve books this time and tells the client.'
  const price = `$${customerPrice(deposit)}`
  return stripeReady
    ? `Approve sends the client a ${price} deposit link. The time is booked once they pay.`
    : `Approve tells the client a ${price} deposit is due. When they have paid you, approve again with no deposit to book it.`
}

export default function BookingApprovalPanel({
  booking,
  initialSlot = null,
  initialCustom = false,
  initialDuration,
  onApproved,
  onMessage,
  messageLabel = 'Message to coordinate',
  bare = false,
}: {
  booking: ApprovableBooking
  initialSlot?: ApprovalSlot | null
  initialCustom?: boolean
  /** Length picked in Huddl for the handed-over time; otherwise the booking default. */
  initialDuration?: number | null
  onApproved?: (result: BookingApprovalResult) => void
  onMessage?: () => void
  messageLabel?: string
  /** No frame of its own: the phone page thread's request card is the container. */
  bare?: boolean
}) {
  const offered = useMemo(
    () => requestedBookingSlots({
      preferred_slots: booking.preferred_slots,
      preferred_date: booking.preferred_date,
      preferred_time: booking.preferred_time,
    }).filter((slot): slot is ApprovalSlot => Boolean(slot.date && slot.time)),
    [booking.preferred_slots, booking.preferred_date, booking.preferred_time],
  )
  const [defaults, setDefaults] = useState<BookingApprovalDefaults | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [approved, setApproved] = useState(false)

  useEffect(() => {
    let cancelled = false
    bookingsApi.approvalDefaults(booking.id)
      .then((loaded) => { if (!cancelled) setDefaults(loaded) })
      .catch((err) => { if (!cancelled) setLoadError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [booking.id])

  const artistSlug = defaults?.artist_slug
  const loadOpenTimes = useMemo(
    () => artistSlug
      ? async (date: string, durationMinutes?: number) => {
          const day = await calendarApi.getArtistSlots(artistSlug, {
            start: date, end: date, durationMinutes, consultation: booking.booking_kind === 'consultation',
          })
          return day.slots.map((slot) => slot.time)
        }
      : undefined,
    [artistSlug, booking.booking_kind],
  )
  // The artist's own deposit and none at all are the two amounts staff reach for.
  const depositPresets = useMemo(
    () => defaults && defaults.deposit_amount > 0 ? [defaults.deposit_amount, 0] : undefined,
    [defaults],
  )

  if ((!isApprovableStatus(booking.status) || booking.deposit_authorization_status === 'authorized') && !approved) return null

  return (
    <BookingApprovalCard
      offered={offered}
      defaults={defaults}
      loadError={loadError}
      initialSlot={initialSlot}
      initialCustom={initialCustom}
      initialDuration={initialDuration}
      formatSlot={formatRequestedSlot}
      collectorPrice={customerPrice}
      loadOpenTimes={loadOpenTimes}
      depositPresets={depositPresets}
      describeOutcome={(request) => approvalOutcome(request.deposit_amount, defaults?.stripe_ready ?? false)}
      onApprove={(request) => bookingsApi.approve(booking.id, {
        ...request,
        // The status this card showed: if another approval landed first, the
        // server refuses this one instead of re-quoting over it.
        expected_status: booking.status === 'pending' || booking.status === 'quoted' ? booking.status : undefined,
      })}
      onApproved={(result) => {
        setApproved(true)
        // onApprove resolves with the API's full result, so this is that same object.
        onApproved?.(result as BookingApprovalResult)
      }}
      onConnectStripe={async () => {
        const { url } = await stripeConnect.onboard()
        window.location.assign(url)
      }}
      onMessage={onMessage}
      messageLabel={messageLabel}
      bare={bare}
    />
  )
}

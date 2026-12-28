import { ROUTES, dynamicRoutes } from './routes'

export function collectorHomeBookingAction(booking: {
  status: string
  scheduled_date: string | null
  scheduled_time: string | null
  reference_code: string | null
  conversation_id: string | null
}, offer?: { state: string }) {
  const status = booking.status.toLowerCase()
  const scheduled = Boolean(booking.scheduled_date && booking.scheduled_time)
  const details = booking.reference_code
    ? dynamicRoutes.collectorBookingRef(booking.reference_code)
    : ROUTES.BOOKINGS_MANAGER

  if (status === 'confirmed' && scheduled) {
    return {
      label: booking.reference_code ? 'View your pass' : 'View booking details',
      title: booking.reference_code ? 'Session pass' : 'Appointment',
      status: 'Confirmed appointment',
      to: details,
    }
  }
  if (status === 'quoted') {
    return {
      label: booking.conversation_id && (offer?.state === 'confirmable' || offer?.state === 'payable') ? 'Confirm appointment' : 'View booking offer',
      title: 'Booking offer',
      status: offer?.state === 'expired' ? 'Offer expired' : 'Artist approved · not confirmed',
      to: booking.conversation_id ? dynamicRoutes.courierConvo(booking.conversation_id) : details,
    }
  }
  if (status === 'pending') {
    return { label: 'View booking request', title: 'Booking request', status: 'Pending artist approval', to: details }
  }
  return { label: 'View booking details', title: 'Booking details', status: 'See booking status', to: details }
}

import type { Booking, Conversation } from './api'
import { canApproveBooking } from './format'

/**
 * What belongs on the Home deck, worked out from data Home already loads.
 * New artifact justification: these rules decide what a person is told is
 * waiting on them, so they sit away from the screen and are tested alone
 * (app/home-deck.test.mjs).
 */

const DAY = 86_400_000

function dayStart(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** "today", "yesterday", "Thursday", then "Dec 17". Empty when the date is unreadable. */
export function dayName(value: string | null | undefined, now = new Date()): string {
  const date = new Date(value ?? '')
  if (Number.isNaN(date.getTime())) return ''
  const days = Math.round((dayStart(now) - dayStart(date)) / DAY)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 7) return date.toLocaleDateString('en-US', { weekday: 'long' })
  return date.toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', ...(date.getFullYear() === now.getFullYear() ? null : { year: 'numeric' as const }),
  })
}

/**
 * Requests this person can answer, longest wait first. A booking handled on
 * this screen wins over the row the page loaded, so it leaves the deck at once.
 */
export function requestsToAnswer(
  bookings: Booking[],
  viewer: { role: string; id?: string },
  handled: Record<string, Booking> = {},
): Booking[] {
  return bookings
    .map((booking) => handled[booking.id] ?? booking)
    .filter((booking) => booking.status.toLowerCase() === 'pending'
      && canApproveBooking(viewer.role, viewer.id, booking.artist_id))
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
}

/** The next session with a set time. A request is not a session until it is answered. */
export function nextSession(upcoming: Booking[]): Booking | undefined {
  return upcoming.find((booking) => Boolean(booking.scheduled_date) && booking.status.toLowerCase() !== 'pending')
}

/** Threads with something unread, newest first. */
export function unreadThreads(conversations: Conversation[]): Conversation[] {
  const at = (row: Conversation) => row.last_message?.created_at ?? row.updated_at
  return conversations
    .filter((row) => row.unread_count > 0)
    .sort((a, b) => at(b).localeCompare(at(a)))
}

/** What the other person last wrote, or nothing when the last entry is not words. */
export function lastWords(conversation: Conversation): string {
  const message = conversation.last_message
  const text = message?.message_type === 'booking_intake' ? '' : message?.content?.trim() ?? ''
  return text === '[redacted note]' ? '' : text
}

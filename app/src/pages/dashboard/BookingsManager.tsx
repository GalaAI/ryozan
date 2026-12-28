/**
 * BookingsManager: Full booking management dashboard.
 *
 * Role-based views:
 *   - Collector: sees own bookings
 *   - Artist: sees bookings assigned to them
 *   - Admin/Founder: sees all bookings with full controls
 *
 * Features: status tabs, search, expandable detail, status actions,
 * empty states, responsive layout.
 */

import { studioTimeZone } from '../../hooks/useStudioSettings'
import { useEffect, useRef, useState, useMemo, useCallback, lazy, Suspense } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { bookings as bookingsApi, quotes as quotesApi, calendar as calendarApi, artists as artistsApi, conversations as conversationsApi, crm as crmApi, type Booking, type BookingDraftRecord, type BookingLifecycleEvent, type BookingScheduleSuggestion, type QuoteCreate, type QuoteResponse, type CrmPipelineTaskRecord, type ArtistSummary } from '../../lib/api'
import { useAuthStore } from '../../stores/auth'
import { ROUTES } from '../../lib/routes'
import { isAdminRole, isArtistPlusRole } from '../../lib/roles'
import { formatTime12h, requestedBookingSlots, formatRequestedSlot, isApprovableStatus, canApproveBooking } from '../../lib/format'
import { Badge, Button, Chip, ChipGroup, MetaList, PageTitle, Panel, ProductGallery, ReceiptBlock, StatusText, TextArea, TextField, color, space, type BadgeTone } from '@ryozan/ui'
import BookingApprovalPanel from '../../components/courier/BookingApprovalPanel'
import { CourierBookingInquiryCard } from './CourierLayout'
import '../../styles/courier.css'
// The proxy "Add booking" form (.bkm-proxy-*) and its embedded DayPreference
// calendar (.day-pref-*) are styled in booking.css. Without this import the
// form renders as bare full-width inputs and an unstyled calendar.
import '../../styles/booking.css'
import { useToast } from '../../components/Toast'
import { DayPreference, type DayPreferenceValue } from '../../components/booking/DayPreference'

// Admin-only personal time-blocking panel, code-split so non-admin roles
// never download it (design system rule 5).
const TimeBlockManager = lazy(() => import('./huddle/TimeBlockManager'))

/* ── Image URL helper (handles Blob, Drive, and direct URLs) ── */

function imageThumb(url: string, size = 'w260'): string {
  // R2 and direct CDN URLs are directly embeddable
  if (url.startsWith('https://') && !url.includes('drive.google.com')) return url

  // Drive URLs: use Google's thumbnail service directly
  const m1 = url.match(/\/d\/([a-zA-Z0-9_-]+)/)
  if (m1) return `https://drive.google.com/thumbnail?id=${m1[1]}&sz=${size}`
  const m2 = url.match(/[?&]id=([a-zA-Z0-9_-]+)/)
  if (m2) return `https://drive.google.com/thumbnail?id=${m2[1]}&sz=${size}`

  // lh3 googleusercontent URLs work directly
  if (url.includes('lh3.googleusercontent.com')) return url

  // Other direct URLs
  return url
}

/* ── Style slug → display label mapping ── */

const STYLE_LABELS: Record<string, string> = {
  traditional: 'Traditional',
  japanese: 'Japanese',
  fineline: 'Fine Line',
  blackgrey: 'Black & Grey',
  'black-grey': 'Black & Grey',
  neotraditional: 'Neo-Traditional',
  realism: 'Realism',
  illustrative: 'Illustrative',
  othernotsure: 'Other / Not Sure',
}

function formatStyle(slug: string | null | undefined): string | null {
  if (!slug) return null
  return STYLE_LABELS[slug.toLowerCase()] || slug
}

interface ProxyClientOption {
  key: string
  source: 'inquiry' | 'rolodex'
  name: string
  email: string
  phone: string
  artistSlug?: string | null
  description?: string | null
  placement?: string | null
  meta: string
}

function firstDefined(...values: Array<string | null | undefined>): string {
  return values.find((value) => value && value.trim())?.trim() || ''
}

function inferDurationMinutes(prompt: string): string {
  const lower = prompt.toLowerCase()
  const hourMatch = lower.match(/(\d+(?:\.\d+)?)\s*(h|hr|hour|hours)\b/)
  if (hourMatch) return String(Math.round(Number(hourMatch[1]) * 60))
  const minuteMatch = lower.match(/(\d+)\s*(m|min|minute|minutes)\b/)
  if (minuteMatch) return minuteMatch[1]
  if (lower.includes('half day') || lower.includes('half-day')) return '240'
  if (lower.includes('full day') || lower.includes('full-day')) return '420'
  if (lower.includes('touch up') || lower.includes('touch-up')) return '60'
  return ''
}

function inferDepositAmount(prompt: string): string {
  const match = prompt.match(/\$?\b(\d{2,4})\b(?:\s*(deposit|down))?/i)
  return match?.[2] ? match[1] : ''
}

function inferPlacement(prompt: string): string {
  const lower = prompt.toLowerCase()
  const placements = [
    'forearm', 'upper arm', 'lower arm', 'sleeve', 'hand', 'wrist',
    'chest', 'back', 'ribs', 'stomach', 'thigh', 'calf', 'leg',
    'ankle', 'foot', 'neck', 'shoulder',
  ]
  return placements.find((placement) => lower.includes(placement)) || ''
}

/* ── Status badge mapping (component library) ── */


/* ── Status config ──────────────────────────── */

type BookingCategory = 'all' | 'new' | 'in_progress' | 'booked' | 'past'

const STATUS_TABS: { key: BookingCategory; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'new', label: 'New Requests' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'booked', label: 'Booked' },
  { key: 'past', label: 'Past' },
]

// Map categories to backend statuses
const CATEGORY_STATUSES: Record<BookingCategory, string[]> = {
  all: [],
  new: ['pending'],
  in_progress: ['quoted'],
  booked: ['confirmed'],
  past: ['completed', 'cancelled', 'no_show', 'expired'],
}

function categoryForStatus(status: string): BookingCategory {
  if (CATEGORY_STATUSES.new.includes(status)) return 'new'
  if (CATEGORY_STATUSES.in_progress.includes(status)) return 'in_progress'
  if (CATEGORY_STATUSES.booked.includes(status)) return 'booked'
  if (CATEGORY_STATUSES.past.includes(status)) return 'past'
  return 'all'
}

/* ── Smart Slot Picker ───────────────────────── */

interface SuggestedSlot {
  date: string   // YYYY-MM-DD
  time: string   // HH:MM
  label: string  // human-readable e.g. "Thu Apr 3 · 12:00 PM"
  duration_minutes: number
  confidence?: string
}

interface BlockedSlot {
  date: string
  reasons: string[]
}

/** Mini calendar + duration → smart slot suggestions */
function SlotPicker({
  bookingId: _bookingId,
  artistSlug,
  availabilitySource,
  preferredDate,
  onSelect,
  duration,
  onDurationChange,
}: {
  bookingId: string
  artistSlug: string | null
  availabilitySource: string
  preferredDate?: string | null
  onSelect: (date: string, time: string, duration: number) => void
  duration: number
  onDurationChange: (d: number) => void
}) {
  void _bookingId

  const isVenue = availabilitySource === 'venue'

  const [calMonth, setCalMonth]     = useState(() => {
    const d = preferredDate ? new Date(preferredDate + 'T00:00:00') : new Date()
    d.setDate(1)
    return d
  })
  const [selectedDate, setSelectedDate] = useState<string | null>(preferredDate || null)
  const [calendarConnected, setCalendarConnected] = useState<boolean>(true)
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [slots, setSlots]               = useState<SuggestedSlot[]>([])
  const [blockedSlots, setBlockedSlots] = useState<BlockedSlot[]>([])
  const [selectedSlot, setSelectedSlot] = useState<SuggestedSlot | null>(null)
  const [slotError, setSlotError] = useState<string | null>(null)

  useEffect(() => {
    if (isVenue) return
    if (!artistSlug) {
      const timer = window.setTimeout(() => {
        setCalendarConnected(false)
        setSlots([])
        setBlockedSlots([])
        setSlotError('Artist calendar profile is missing')
      }, 0)
      return () => window.clearTimeout(timer)
    }
    const start = new Date(calMonth)
    const end   = new Date(calMonth)
    end.setMonth(end.getMonth() + 2)
    const startStr = start.toISOString().slice(0, 10)
    const endStr = end.toISOString().slice(0, 10)
    let cancelled = false
    Promise.resolve()
      .then(() => {
        setLoadingSlots(true)
        setSlotError(null)
        return calendarApi.getArtistSlots(artistSlug, {
          start: startStr,
          end: endStr,
          durationMinutes: duration,
          limit: 120,
          includeBlocked: true,
          blockedLimit: 120,
        })
      })
      .then(res => {
        if (cancelled) return
        setSlots(res.slots)
        setBlockedSlots(res.blocked_slots || [])
        setCalendarConnected(res.calendar_connected !== false)
        setSelectedSlot(null)
      })
      .catch(() => {
        if (cancelled) return
        setSlots([])
        setBlockedSlots([])
        setCalendarConnected(false)
        setSlotError('Could not load server availability')
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false)
      })
    return () => { cancelled = true }
  }, [calMonth, artistSlug, isVenue, duration])

  // Calendar grid helpers
  const daysInMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 0).getDate()
  const today       = new Date().toISOString().slice(0, 10)

  // Busy day set for calendar shading
  const openDays = useMemo(() => new Set(slots.map((slot) => slot.date)), [slots])
  const blockedDays = useMemo(() => new Set(blockedSlots.map((slot) => slot.date)), [blockedSlots])
  const visibleSlots = useMemo(
    () => (selectedDate ? slots.filter((slot) => slot.date === selectedDate) : slots).slice(0, 12),
    [selectedDate, slots],
  )
  // Venue artists don't use Ryozan's calendar; their scheduling is
  // handled entirely in their external booking system.
  if (isVenue) {
    return (
      <StatusText tone="info" dot={false}>
        This artist books through Venue. Use the Slots tool to propose times manually, or manage scheduling in Venue.
      </StatusText>
    )
  }

  const preferredDayStr = preferredDate?.slice(0, 10)
  const monthDays = Array.from({ length: daysInMonth }, (_, i) =>
    `${calMonth.getFullYear()}-${String(calMonth.getMonth() + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`)
  const pickableDays = loadingSlots
    ? []
    : monthDays.filter((dateStr) => dateStr >= today && (openDays.has(dateStr) || blockedDays.has(dateStr)))

  return (
    <>
      <ChipGroup label={calMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} aria-label="Month">
        <Chip onClick={() => setCalMonth((m) => { const n = new Date(m); n.setMonth(n.getMonth() - 1); return n })}>Previous month</Chip>
        <Chip onClick={() => setCalMonth((m) => { const n = new Date(m); n.setMonth(n.getMonth() + 1); return n })}>Next month</Chip>
      </ChipGroup>
      {pickableDays.length > 0 && (
        <ChipGroup label="Open days" aria-label="Open days">
          {pickableDays.map((dateStr) => {
            const day = new Date(`${dateStr}T00:00:00`)
            const blockedOnly = !openDays.has(dateStr) && blockedDays.has(dateStr)
            return (
              <Chip
                key={dateStr}
                selected={dateStr === selectedDate}
                title={dateStr === preferredDayStr ? 'Client preferred date' : undefined}
                onClick={() => setSelectedDate((prev) => (prev === dateStr ? null : dateStr))}
              >
                {day.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })}
                {dateStr === preferredDayStr ? ' · preferred' : ''}
                {blockedOnly ? ' · blocked' : ''}
              </Chip>
            )
          })}
        </ChipGroup>
      )}
      <StatusText tone="neutral" dot={false}>
        {loadingSlots
          ? 'Finding openings...'
          : `${visibleSlots.length} server-verified slot${visibleSlots.length !== 1 ? 's' : ''} · ${bookingDurationLabel(duration)} session`}
      </StatusText>
      {!calendarConnected && !loadingSlots && (
        <StatusText tone="pending">
          Google Calendar not connected for this artist. Slots use Ryozan booking rules and local booking conflicts only.
        </StatusText>
      )}
      {slotError && !loadingSlots && <StatusText tone="danger">{slotError}</StatusText>}
      {visibleSlots.length === 0 && !loadingSlots && !slotError && (
        <StatusText tone="neutral" dot={false}>Pick a different date</StatusText>
      )}
      {visibleSlots.length > 0 && (
        <ChipGroup label="Openings" aria-label="Openings">
          {visibleSlots.map((slot) => (
            <Chip
              key={`${slot.date}-${slot.time}`}
              selected={selectedSlot?.date === slot.date && selectedSlot?.time === slot.time}
              onClick={() => {
                setSelectedSlot(slot)
                onDurationChange(slot.duration_minutes)
                onSelect(slot.date, slot.time, slot.duration_minutes)
              }}
            >
              {slot.label} · {bookingDurationLabel(slot.duration_minutes)}
            </Chip>
          ))}
        </ChipGroup>
      )}
    </>
  )
}

/* ── Helpers ─────────────────────────────────── */

const pageStyle = { background: 'var(--color-cream)', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: space.s4, padding: space.s6, maxWidth: '64rem' } as const
const panelStyle = { gap: space.s3, padding: space.s4 } as const

function bookingTone(status: string): BadgeTone {
  switch (status) {
    case 'pending': return 'pending'
    case 'quoted': return 'info'
    case 'confirmed': return 'ok'
    case 'completed': return 'gold'
    case 'cancelled': return 'danger'
    default: return 'neutral'
  }
}

function quoteColor(status: string): string | undefined {
  switch (status) {
    case 'accepted': return color.ok
    case 'viewed': return color.info
    case 'expired': return undefined
    default: return color.pending
  }
}

function depositHoldLabel(status: string): string {
  switch (status) {
    case 'authorized': return 'Active'
    case 'captured': return 'Captured'
    case 'reauthorization_required': return 'Reauthorization needed'
    case 'released': return 'Released'
    default: return status.replace(/_/g, ' ')
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 30) return `${days}d ago`
  return formatDate(iso)
}

function formatEventLabel(type: string): string {
  return type
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function isSparseGoogleImport(b: Booking): boolean {
  return (
    !b.reference_code &&
    b.status === 'confirmed' &&
    (b.artist_notes || '').startsWith('Imported from Google Calendar')
  )
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function startOfLocalDay(date: Date): Date {
  const copy = new Date(date)
  copy.setHours(0, 0, 0, 0)
  return copy
}

function bookingScheduleDate(b: Booking): string | null {
  return b.scheduled_date || b.preferred_date
}

function bookingScheduleTime(b: Booking): string {
  return (b.scheduled_time || b.preferred_time || '').slice(0, 5)
}

function bookingDurationLabel(minutes: number | null): string {
  const value = minutes || 120
  return value >= 60 ? `${value / 60}h` : `${value}m`
}

function scheduleSortValue(b: Booking): string {
  return `${bookingScheduleDate(b) || '9999-99-99'}T${bookingScheduleTime(b) || '99:99'}`
}

function hasScheduleOverlap(a: Booking, b: Booking): boolean {
  const aDate = bookingScheduleDate(a)
  const bDate = bookingScheduleDate(b)
  const aTime = bookingScheduleTime(a)
  const bTime = bookingScheduleTime(b)
  if (!aDate || !bDate || aDate !== bDate || !aTime || !bTime) return false
  const aStart = new Date(`${aDate}T${aTime}:00`).getTime()
  const bStart = new Date(`${bDate}T${bTime}:00`).getTime()
  const aEnd = aStart + (a.duration_minutes || 120) * 60000
  const bEnd = bStart + (b.duration_minutes || 120) * 60000
  return aStart < bEnd && bStart < aEnd
}

/* ── Component ──────────────────────────────── */

// ProductGallery shows at most 8 photos, so longer reference lists page through 8 at a time.
const REFERENCE_PAGE_SIZE = 8

function PagedReferences({ title, urls, altPrefix }: { title: string; urls: string[]; altPrefix: string }) {
  const [page, setPage] = useState(0)
  const pageCount = Math.max(1, Math.ceil(urls.length / REFERENCE_PAGE_SIZE))
  const current = Math.min(page, pageCount - 1)
  const start = current * REFERENCE_PAGE_SIZE
  const visible = urls.slice(start, start + REFERENCE_PAGE_SIZE)
  return (
    <>
      {pageCount > 1 && (
        <ChipGroup label={`References ${start + 1}-${start + visible.length} of ${urls.length}`}>
          {Array.from({ length: pageCount }, (_, index) => (
            <Chip key={index} selected={index === current} onClick={() => setPage(index)}>{`Page ${index + 1}`}</Chip>
          ))}
        </ChipGroup>
      )}
      <ProductGallery
        title={title}
        photos={visible.map((url, i) => ({ url: imageThumb(url, 'w800'), alt: `${altPrefix} ${start + i + 1}` }))}
      />
    </>
  )
}

export default function BookingsManager() {
  const user = useAuthStore((s) => s.user)
  const effectiveRole = useAuthStore((s) => s.effectiveRole)
  const canManage = ['assistant', 'artist', 'admin', 'founder'].includes(effectiveRole)
  const navigate = useNavigate()
  const [openingThreadId, setOpeningThreadId] = useState<string | null>(null)

  // Approval happens right here on the inquiry card. Reply opens the booking's
  // own Courier thread so the collector sees the message in their thread.
  const openReplyThread = async (booking: Booking) => {
    setOpeningThreadId(booking.id)
    try {
      let convId = booking.conversation_id
      if (!convId) {
        convId = (await bookingsApi.ensureConversation(booking.id)).conversation_id
        setAllBookings((prev) => prev.map((bk) => (bk.id === booking.id ? { ...bk, conversation_id: convId } : bk)))
      }
      navigate(`${ROUTES.COURIER}?convo=${encodeURIComponent(convId)}`, {
        state: { conversationId: convId },
      })
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not open the booking thread')
      setOpeningThreadId(null)
    }
  }
  const canOverrideSchedule = ['admin', 'founder'].includes(effectiveRole)
  const canReassign = ['admin', 'founder'].includes(effectiveRole)
  const [searchParams, setSearchParams] = useSearchParams()

  const [allBookings, setAllBookings] = useState<Booking[]>([])
  const [bookingDrafts, setBookingDrafts] = useState<BookingDraftRecord[]>([])
  const [pipelineTasks, setPipelineTasks] = useState<CrmPipelineTaskRecord[]>([])
  const [draftsTotal, setDraftsTotal] = useState(0)
  const [draftsError, setDraftsError] = useState<string | null>(null)
  const [pipelineError, setPipelineError] = useState<string | null>(null)
  // Maps artist UUID -> slug and availability_source, so SlotPicker can
  // read the right artist's calendar and adapt its UI per source.
  const [artistSlugById, setArtistSlugById] = useState<Record<string, string>>({})
  const [artistSourceById, setArtistSourceById] = useState<Record<string, string>>({})
  // Full artist roster for the admin act-as selector, venue artists excluded
  // (they schedule in an external system, not Ryozan's calendar).
  const [actAsArtists, setActAsArtists] = useState<ArtistSummary[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<BookingCategory>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  // A request approved here keeps its row and receipt (and any deposit link)
  // in view until staff collapse it, even after its status leaves the tab.
  const [heldApprovalId, setHeldApprovalId] = useState<string | null>(null)
  // Bumped after an inline quote or slot proposal saves, so the approval card
  // reloads its deposit defaults instead of approving with the old amount.
  const [approvalRev, setApprovalRev] = useState<Record<string, number>>({})
  const refreshApprovalDefaults = (bookingId: string) => {
    if (heldApprovalId === bookingId) return
    setApprovalRev((p) => ({ ...p, [bookingId]: (p[bookingId] ?? 0) + 1 }))
  }
  const [updatingId, setUpdatingId] = useState<string | null>(null)

  // Inline editing state (keyed by booking id)
  const [editNotes, setEditNotes] = useState<Record<string, string>>({})
  const [editSchedDate, setEditSchedDate] = useState<Record<string, string>>({})
  const [editSchedTime, setEditSchedTime] = useState<Record<string, string>>({})
  const [editDuration, setEditDuration] = useState<Record<string, string>>({})
  const [overrideConflict, setOverrideConflict] = useState<Record<string, boolean>>({})
  const [overrideBounds, setOverrideBounds] = useState<Record<string, boolean>>({})
  const [overrideReason, setOverrideReason] = useState<Record<string, string>>({})
  const [scheduleSuggestions, setScheduleSuggestions] = useState<Record<string, BookingScheduleSuggestion[]>>({})
  const [scheduleSuggestionLoading, setScheduleSuggestionLoading] = useState<string | null>(null)
  const [editInlineDeposit, setEditInlineDeposit] = useState<Record<string, string>>({})
  const [editInlineTotal, setEditInlineTotal] = useState<Record<string, string>>({})
  const [quoteComposerOpen, setQuoteComposerOpen] = useState<Record<string, boolean>>({})
  const [slotComposerOpen, setSlotComposerOpen] = useState<Record<string, boolean>>({})
  // Whitelisted slots the artist picks for the client (keyed by booking id)
  const [proposedSlots, setProposedSlots] = useState<Record<string, { date: string; time: string; duration_minutes: number; label: string }[]>>({})
  const [slotDuration, setSlotDuration] = useState<Record<string, number>>({})
  const [galaLoading, setGalaLoading] = useState<string | null>(null)

  // Schedule-on-confirm flow
  const [, setSchedulingId] = useState<string | null>(null)
  const [, setSchedDate] = useState('')
  const [, setSchedTime] = useState('')
  const [, setSchedDuration] = useState('60')

  // Loaded quotes per booking
  const [bookingQuotes, setBookingQuotes] = useState<Record<string, QuoteResponse[]>>({})
  const [bookingHistory, setBookingHistory] = useState<Record<string, BookingLifecycleEvent[]>>({})
  const [bookingHistoryError, setBookingHistoryError] = useState<Record<string, string>>({})

  // Lightbox for reference images
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const lightboxRef = useRef<HTMLDivElement>(null)
  const [slotDraftDate, setSlotDraftDate] = useState<Record<string, string>>({})
  const [slotDraftTime, setSlotDraftTime] = useState<Record<string, string>>({})

  // References open inline at the top of the page; bring that panel into view.
  useEffect(() => {
    if (lightboxUrl) lightboxRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [lightboxUrl])

  // Admin/founder act-as proxy booking form
  const canProxyBook = isAdminRole(effectiveRole)
  // Time blocks are self-service for artists and above; the backend
  // (_resolve_block_artist_id) lets an artist block only their own calendar
  // while admins may target any artist. Assistants are excluded (backend
  // requires artist rank).
  const canBlockTime = isArtistPlusRole(effectiveRole)
  const [proxyFormOpen, setProxyFormOpen] = useState(false)
  // Personal time-blocking panel. Mutually exclusive with the proxy form so
  // only one composer occupies the header area at a time.
  const [blockTimeOpen, setBlockTimeOpen] = useState(false)
  const [proxySubmitting, setProxySubmitting] = useState(false)
  const [proxyError, setProxyError] = useState<string | null>(null)
  const [proxyBookyPrompt, setProxyBookyPrompt] = useState('')
  const [proxyBookySearchOpen, setProxyBookySearchOpen] = useState(false)
  const [proxyForm, setProxyForm] = useState({
    artist_id: '',
    guest_name: '',
    guest_email: '',
    guest_phone: '',
    description: '',
    placement: '',
    scheduled_date: '',
    scheduled_time: '',
    duration_minutes: '',
    deposit_amount: '',
    status: 'confirmed',
    confirm_calendar: true,
  })
  // Calendar-tile date/time selection for the proxy form. Drives
  // scheduled_date/scheduled_time off the artist's TRUE availability
  // (Google Calendar + personal time blocks + shop hours) via the same
  // DayPreference component the public booking flow uses, so staff can
  // only pick real openings instead of typing a date that may conflict.
  const [proxyDayPref, setProxyDayPref] = useState<DayPreferenceValue | null>(null)
  // Stable inquiry id so slot holds from this form group/release together.
  const [proxyInquiryId] = useState(() => `staff-${crypto.randomUUID()}`)

  const toast = useToast()

  /* ── Fetch ──────────────────────── */

  const fetchBookings = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      // Scope by role:
      //   assistant/admin/founder → full shop pipeline (?all=true)
      //   artist                  → bookings assigned to them (server default)
      //   collector               → their own bookings (server default)
      // Assistants are intentionally given the shop-wide view because they
      // manage bookings on behalf of every artist in the shop.
      const needsAllView = effectiveRole === 'assistant'
        || effectiveRole === 'admin'
        || effectiveRole === 'founder'
      const bookParams: Parameters<typeof bookingsApi.list>[0] = needsAllView
        ? { limit: 100, all: true }
        : { limit: 100 }
      const data = await bookingsApi.list(bookParams)
      setAllBookings(data.bookings)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load bookings')
    } finally {
      setIsLoading(false)
    }
  }, [effectiveRole])

  // Pre-select the proxy target if it is an eligible artist, else the first.
  useEffect(() => {
    if (proxyForm.artist_id || actAsArtists.length === 0) return
    const proxyId = user?.proxy_for ?? null
    const preferred = actAsArtists.find((a) => a.id === proxyId) ?? actAsArtists[0]
    if (preferred) setProxyForm((f) => ({ ...f, artist_id: preferred.id }))
  }, [actAsArtists, user?.proxy_for, proxyForm.artist_id])

  // The artist the proxy form is currently booking for; gives DayPreference
  // the slug + availability source to query true openings.
  const selectedProxyArtist = useMemo(
    () => actAsArtists.find((a) => a.id === proxyForm.artist_id) ?? null,
    [actAsArtists, proxyForm.artist_id],
  )

  const proxyClientOptions = useMemo<ProxyClientOption[]>(() => {
    const options = new Map<string, ProxyClientOption>()

    for (const draft of bookingDrafts.filter((record) => record.status !== 'submitted')) {
      const form = draft.form_data ?? {}
      const name = firstDefined(draft.guest_name, [form.first_name, form.last_name].filter(Boolean).join(' '))
      const email = firstDefined(draft.guest_email, form.email)
      const phone = firstDefined(draft.guest_phone, form.phone)
      if (!name && !email && !phone) continue
      const key = `inquiry:${draft.id}`
      options.set(key, {
        key,
        source: 'inquiry',
        name: name || email || phone || 'New inquiry',
        email,
        phone,
        artistSlug: draft.artist_slug,
        description: form.description || form.client_notes || '',
        placement: form.placement || '',
        meta: draft.updated_at ? `Inquiry updated ${new Date(draft.updated_at).toLocaleDateString()}` : 'Current inquiry',
      })
    }

    for (const booking of allBookings) {
      const name = firstDefined(booking.resolved_name, booking.client_name, booking.guest_name)
      const email = firstDefined(booking.resolved_email, booking.guest_email)
      const phone = firstDefined(booking.resolved_phone, booking.guest_phone)
      if (!name && !email && !phone) continue
      const key = `rolodex:${(email || phone || name).toLowerCase()}`
      if (options.has(key)) continue
      options.set(key, {
        key,
        source: 'rolodex',
        name: name || email || phone || 'Past client',
        email,
        phone,
        description: booking.description,
        placement: booking.placement,
        meta: booking.artist_name ? `Past booking with ${booking.artist_name}` : 'Past booking',
      })
    }

    return [...options.values()].slice(0, 16)
  }, [bookingDrafts, allBookings])

  const proxyPromptMatches = useMemo(() => {
    const query = `${proxyBookyPrompt} ${proxyForm.guest_name}`.trim().toLowerCase()
    const pool = query ? proxyClientOptions.filter((option) => (
      option.name.toLowerCase().includes(query)
      || option.email.toLowerCase().includes(query)
      || option.phone.toLowerCase().includes(query)
      || query.includes(option.name.toLowerCase().split(' ')[0] || '__no_match__')
    )) : proxyClientOptions

    return pool.slice(0, 3)
  }, [proxyBookyPrompt, proxyClientOptions, proxyForm.guest_name])
  const showProxyBookySearch = proxyBookySearchOpen
    && proxyBookyPrompt.trim().length >= 2
    && proxyPromptMatches.length > 0

  // Keep scheduled_date/scheduled_time in sync with the calendar-tile pick.
  const handleProxyDayPref = useCallback((value: DayPreferenceValue | null) => {
    setProxyDayPref(value)
    setProxyForm((f) => ({
      ...f,
      scheduled_date: value?.date || '',
      scheduled_time: value?.time || '',
    }))
  }, [])

  const clearProxySlot = useCallback(() => {
    setProxyDayPref(null)
    setProxyForm((f) => ({ ...f, scheduled_date: '', scheduled_time: '' }))
  }, [])

  const handleProxyArtistChange = useCallback((artistId: string) => {
    setProxyDayPref(null)
    setProxyForm((f) => ({
      ...f,
      artist_id: artistId,
      scheduled_date: '',
      scheduled_time: '',
    }))
  }, [])

  const applyProxyClient = useCallback((option: ProxyClientOption) => {
    const matchedArtist = option.artistSlug
      ? actAsArtists.find((artist) => artist.slug === option.artistSlug)
      : null

    setProxyForm((f) => ({
      ...f,
      artist_id: matchedArtist?.id || f.artist_id,
      guest_name: option.name || f.guest_name,
      guest_email: option.email || f.guest_email,
      guest_phone: option.phone || f.guest_phone,
      description: f.description || option.description || '',
      placement: f.placement || option.placement || '',
      scheduled_date: matchedArtist ? '' : f.scheduled_date,
      scheduled_time: matchedArtist ? '' : f.scheduled_time,
    }))
    if (matchedArtist) setProxyDayPref(null)
  }, [actAsArtists])

  const applyBookyPrompt = useCallback(() => {
    const prompt = proxyBookyPrompt.trim()
    if (!prompt) return

    const lower = prompt.toLowerCase()
    const promptDigits = lower.replace(/\D/g, '')
    const matchedArtist = actAsArtists.find((artist) => lower.includes(artist.name.toLowerCase()))
      ?? actAsArtists.find((artist) => lower.includes(artist.name.split(' ')[0].toLowerCase()))
    const matchedClient = proxyClientOptions.find((option) => (
      lower.includes(option.name.toLowerCase())
      || lower.includes(option.name.toLowerCase().split(' ')[0] || '__no_match__')
      || (option.email && lower.includes(option.email.toLowerCase()))
      || (option.phone && promptDigits.includes(option.phone.replace(/\D/g, '')))
    ))
    const duration = inferDurationMinutes(prompt)
    const deposit = inferDepositAmount(prompt)
    const placement = inferPlacement(prompt)

    setProxyForm((f) => ({
      ...f,
      artist_id: matchedArtist?.id || f.artist_id,
      guest_name: matchedClient?.name || f.guest_name,
      guest_email: matchedClient?.email || f.guest_email,
      guest_phone: matchedClient?.phone || f.guest_phone,
      description: f.description || matchedClient?.description || prompt,
      placement: placement || f.placement || matchedClient?.placement || '',
      duration_minutes: duration || f.duration_minutes,
      deposit_amount: deposit || f.deposit_amount,
      status: lower.includes('draft') || lower.includes('pending') ? 'pending' : f.status,
      confirm_calendar: lower.includes('no notify') || lower.includes('do not notify') ? false : f.confirm_calendar,
      scheduled_date: matchedArtist ? '' : f.scheduled_date,
      scheduled_time: matchedArtist ? '' : f.scheduled_time,
    }))
    if (matchedArtist) setProxyDayPref(null)
  }, [actAsArtists, proxyBookyPrompt, proxyClientOptions])

  const submitProxyBooking = async () => {
    setProxyError(null)
    if (!proxyForm.artist_id) { setProxyError('Pick an artist.'); return }
    if (!proxyForm.description.trim()) { setProxyError('Description is required.'); return }
    if (!proxyForm.guest_name.trim() || !(proxyForm.guest_email.trim() || proxyForm.guest_phone.trim())) {
      setProxyError('Provide a client name and an email or phone.'); return
    }
    setProxySubmitting(true)
    try {
      await bookingsApi.staffCreate({
        artist_id: proxyForm.artist_id,
        guest_name: proxyForm.guest_name.trim(),
        guest_email: proxyForm.guest_email.trim() || undefined,
        guest_phone: proxyForm.guest_phone.trim() || undefined,
        description: proxyForm.description.trim(),
        placement: proxyForm.placement.trim() || undefined,
        scheduled_date: proxyForm.scheduled_date || undefined,
        scheduled_time: proxyForm.scheduled_time || undefined,
        duration_minutes: proxyForm.duration_minutes ? Number(proxyForm.duration_minutes) : undefined,
        deposit_amount: proxyForm.deposit_amount ? Number(proxyForm.deposit_amount) : undefined,
        status: proxyForm.status,
        confirm_calendar: proxyForm.confirm_calendar,
      })
      setProxyFormOpen(false)
      setProxyForm((f) => ({
        ...f,
        guest_name: '', guest_email: '', guest_phone: '', description: '',
        placement: '', scheduled_date: '', scheduled_time: '',
        duration_minutes: '', deposit_amount: '',
      }))
      setProxyDayPref(null)
      toast.success('Booking created.')
      await fetchBookings()
    } catch (e) {
      setProxyError(e instanceof Error ? e.message : 'Failed to create booking.')
    } finally {
      setProxySubmitting(false)
    }
  }

  const fetchBookingDrafts = useCallback(async () => {
    if (!canManage) return
    setDraftsError(null)
    try {
      const data = await bookingsApi.listDrafts({ limit: 25 })
      setBookingDrafts(data.drafts)
      setDraftsTotal(data.total)
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to load recovery drafts'
      if (message.includes('valid UUID') || message.includes('Not Found')) {
        setBookingDrafts([])
        setDraftsTotal(0)
        return
      }
      setDraftsError(message)
    }
  }, [canManage])

  const fetchPipelineTasks = useCallback(async () => {
    if (!canManage) return
    setPipelineError(null)
    try {
      const data = await crmApi.listPipelineTasks({ status: 'open', limit: 25 })
      setPipelineTasks(data.tasks)
    } catch (err: unknown) {
      setPipelineError(err instanceof Error ? err.message : 'Failed to load CRM queue')
    }
  }, [canManage])

  useEffect(() => { fetchBookings() }, [fetchBookings])
  useEffect(() => { fetchBookingDrafts() }, [fetchBookingDrafts])
  useEffect(() => { fetchPipelineTasks() }, [fetchPipelineTasks])

  // Build a UUID -> slug lookup so SlotPicker can fetch the *assigned*
  // artist's calendar instead of the current user's.
  useEffect(() => {
    let cancelled = false
    artistsApi.list()
      .then((list) => {
        if (cancelled) return
        const slugMap: Record<string, string> = {}
        const sourceMap: Record<string, string> = {}
        for (const a of list) {
          if (a.id && a.slug) slugMap[a.id] = a.slug
          if (a.id) sourceMap[a.id] = a.availability_source || 'none'
        }
        const eligible = list.filter((a) => a.availability_source !== 'venue')
        setActAsArtists(eligible)
        setArtistSlugById(slugMap)
        setArtistSourceById(sourceMap)
      })
      .catch(() => {
        /* non-fatal — SlotPicker falls back to work-schedule defaults */
      })
    return () => { cancelled = true }
  }, [])

  /* ── Filter & search ────────────── */

  const visibleBookingBase = useMemo(
    () => allBookings.filter((b) => !isSparseGoogleImport(b)),
    [allBookings],
  )

  const filtered = useMemo(() => {
    let result = visibleBookingBase

    // Category filter
    if (activeTab !== 'all') {
      const statuses = CATEGORY_STATUSES[activeTab]
      result = result.filter((b) => statuses.includes(b.status) || b.id === heldApprovalId)
    }

    // Search
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      result = result.filter((b) =>
        (b.client_name || '').toLowerCase().includes(q) ||
        (b.artist_name || '').toLowerCase().includes(q) ||
        (b.description || '').toLowerCase().includes(q) ||
        (b.style_preference || '').toLowerCase().includes(q) ||
        (b.placement || '').toLowerCase().includes(q)
      )
    }

    return result
  }, [visibleBookingBase, activeTab, searchQuery, heldApprovalId])

  useEffect(() => {
    if (heldApprovalId && expandedId !== heldApprovalId) setHeldApprovalId(null)
  }, [expandedId, heldApprovalId])

  /* ── Status counts ──────────────── */

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: visibleBookingBase.length }
    for (const [cat, statuses] of Object.entries(CATEGORY_STATUSES)) {
      if (cat === 'all') continue
      c[cat] = visibleBookingBase.filter((b) => statuses.includes(b.status)).length
    }
    return c
  }, [visibleBookingBase])

  const scheduleBoard = useMemo(() => {
    const today = startOfLocalDay(new Date())
    const days = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(today)
      day.setDate(today.getDate() + index)
      const key = dateKey(day)
      const items = visibleBookingBase
        .filter((b) => bookingScheduleDate(b) === key && !['cancelled', 'no_show', 'expired'].includes(b.status))
        .sort((a, b) => scheduleSortValue(a).localeCompare(scheduleSortValue(b)))
      const conflicts = items.filter((item, itemIndex) =>
        items.some((candidate, candidateIndex) => candidateIndex !== itemIndex && hasScheduleOverlap(item, candidate)),
      )
      const totalMinutes = items.reduce((sum, item) => sum + (item.duration_minutes || 120), 0)
      return { key, day, items, conflicts, totalMinutes }
    })
    const unscheduled = visibleBookingBase.filter((b) =>
      ['pending', 'quoted'].includes(b.status) && !b.scheduled_date && !b.preferred_date,
    )
    const conflictCount = days.reduce((sum, day) => sum + day.conflicts.length, 0)
    const bookedCount = days.reduce((sum, day) => sum + day.items.filter((item) => item.status === 'confirmed').length, 0)
    return { days, unscheduled, conflictCount, bookedCount }
  }, [visibleBookingBase])

  const recoveryDrafts = useMemo(
    () => bookingDrafts.filter((draft) => draft.status !== 'submitted'),
    [bookingDrafts],
  )

  const openPipelineTasks = useMemo(
    () => pipelineTasks.filter((task) => task.status === 'open'),
    [pipelineTasks],
  )

  const completePipelineTaskForBooking = useCallback(async (bookingId: string) => {
    const task = pipelineTasks.find((item) => item.booking_id === bookingId && item.status === 'open')
    if (!task) return
    try {
      const updated = await crmApi.setPipelineTaskStatus(task.id, 'done')
      setPipelineTasks((prev) => prev.map((item) => item.id === task.id ? updated : item))
    } catch {
      /* task completion is supplemental */
    }
  }, [pipelineTasks])

  const openTaskBooking = async (task: CrmPipelineTaskRecord) => {
    if (!task.booking_id) return
    setSearchQuery('')
    const cached = allBookings.find((item) => item.id === task.booking_id)
    if (cached) {
      setActiveTab(categoryForStatus(cached.status))
      setExpandedId(task.booking_id)
      return
    }
    // Not in local cache (e.g. artist clicked task for booking assigned to another
    // artist, or list was paginated and this booking fell outside). Fetch on demand
    // and inject into allBookings so the card can render + expand.
    try {
      const fresh = await bookingsApi.get(task.booking_id)
      setAllBookings((prev) => {
        const exists = prev.some((b) => b.id === fresh.id)
        return exists ? prev.map((b) => (b.id === fresh.id ? fresh : b)) : [fresh, ...prev]
      })
      setActiveTab(categoryForStatus(fresh.status))
      setExpandedId(task.booking_id)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to open booking'
      toast.error(msg)
    }
  }

  const openScheduleBooking = (booking: Booking) => {
    setSearchQuery('')
    setActiveTab(categoryForStatus(booking.status))
    setExpandedId(booking.id)
    loadQuotes(booking.id)
    loadHistory(booking.id)
  }

  /* ── Status update ──────────────── */

  const handleStatusUpdate = async (bookingId: string, newStatus: string) => {
    if (newStatus === 'quote') {
      const booking = allBookings.find((b) => b.id === bookingId)
      if (!booking) return

      const message = (editNotes[bookingId] ?? '').trim()
      const depositRaw = editInlineDeposit[bookingId] ?? ''
      const totalRaw = editInlineTotal[bookingId] ?? ''
      const depositNum = depositRaw ? Number(depositRaw) : 0
      const totalNum = totalRaw ? Number(totalRaw) : undefined
      const composerActive = quoteComposerOpen[bookingId]

      // ── New path: quote_proposal artifact message ──
      // Fires when the $ Quote composer panel is open AND has pricing.
      // Sends a text message with an attached quote_proposal artifact
      // in the booking's conversation thread.
      if (composerActive && (depositNum > 0 || totalNum)) {
        if (!message) {
          toast.error('Add a message to go with your quote proposal')
          return
        }
        setUpdatingId(bookingId)
        try {
          // Ensure the booking has a conversation thread (creates one
          // on demand for guest bookings that lack a client account).
          let convId = booking.conversation_id
          if (!convId) {
            const res = await bookingsApi.ensureConversation(bookingId)
            convId = res.conversation_id
          }

          // Send the message with the quote_proposal artifact attached.
          await conversationsApi.sendMessage(
            convId,
            message,
            'quote_proposal',
            undefined,
            {
              booking_id: bookingId,
              deposit_amount: depositNum,
              estimated_total_max: totalNum ?? null,
              expires_in_days: 7,
            },
          )

          // Update local booking state
          setAllBookings((prev) =>
            prev.map((b) =>
              b.id === bookingId
                ? {
                    ...b,
                    status: 'quoted',
                    conversation_id: convId,
                    deposit_amount: depositNum || null,
                    estimated_total: totalNum ?? b.estimated_total,
                  }
                : b
            )
          )

          // Close the composer + clear fields
          setQuoteComposerOpen(p => ({ ...p, [bookingId]: false }))
          setEditInlineDeposit(p => { const n = { ...p }; delete n[bookingId]; return n })
          setEditInlineTotal(p => { const n = { ...p }; delete n[bookingId]; return n })
          setEditNotes(p => { const n = { ...p }; delete n[bookingId]; return n })
          await completePipelineTaskForBooking(bookingId)

          refreshApprovalDefaults(bookingId)
          toast.success('Quote proposal sent in conversation!')
        } catch (err: unknown) {
          toast.error(err instanceof Error ? err.message : 'Failed to send quote proposal')
        } finally {
          setUpdatingId(null)
        }
        return
      }

      // ── Slot proposal path ──
      // Fires when the 📅 Slot composer has whitelisted slots.
      const slotsReady = proposedSlots[bookingId]?.length > 0 && slotComposerOpen[bookingId]
      if (slotsReady) {
        if (!message) {
          toast.error('Add a message to go with your slot proposal')
          return
        }
        setUpdatingId(bookingId)
        try {
          let convId = booking.conversation_id
          if (!convId) {
            const res = await bookingsApi.ensureConversation(bookingId)
            convId = res.conversation_id
          }
          await conversationsApi.sendMessage(
            convId,
            message,
            'slot_proposal',
            undefined,
            {
              booking_id: bookingId,
              slots: proposedSlots[bookingId],
            },
          )
          setAllBookings(prev =>
            prev.map(bk => bk.id === bookingId ? { ...bk, conversation_id: convId } : bk)
          )
          setSlotComposerOpen(p => ({ ...p, [bookingId]: false }))
          setProposedSlots(p => { const n = { ...p }; delete n[bookingId]; return n })
          setEditNotes(p => { const n = { ...p }; delete n[bookingId]; return n })
          await completePipelineTaskForBooking(bookingId)
          refreshApprovalDefaults(bookingId)
          toast.success('Slot proposal sent! Client will pick a time.')
        } catch (err: unknown) {
          toast.error(err instanceof Error ? err.message : 'Failed to send slot proposal')
        } finally {
          setUpdatingId(null)
        }
        return
      }

      // ── Legacy path: uses the /quotes/ endpoint ──
      // Fires when neither composer is active or has content.
      // Sends via the legacy create-quote flow which fires an email +
      // creates a ryozan_quotes row. Kept for backward compatibility
      // until the client-side quote page is migrated to artifact cards.
      const date = editSchedDate[bookingId] ?? booking.scheduled_date ?? ''
      const time = editSchedTime[bookingId] ?? booking.scheduled_time ?? ''
      const dur = editDuration[bookingId] ?? booking.duration_minutes ?? 60
      const hasSlot = Boolean(date && time)

      if (!hasSlot && !depositNum && !totalNum && !message) {
        toast.error('Add a message, a slot, or pricing before sending')
        return
      }

      setUpdatingId(bookingId)
      try {
        const payload: QuoteCreate = {
          booking_id: bookingId,
          deposit_amount: depositNum,
          available_slots: hasSlot
            ? [{ date, time, duration_minutes: Number(dur) || 60 }]
            : [],
          estimated_total_max: totalNum,
          artist_message: message || undefined,
          expires_in_days: 7,
        }
        const quote = await quotesApi.create(payload)
        setAllBookings((prev) =>
          prev.map((b) =>
            b.id === bookingId
              ? {
                  ...b,
                  status: 'quoted',
                  deposit_amount: depositNum || null,
                  estimated_total: totalNum ?? b.estimated_total,
                }
              : b
          )
        )
        setBookingQuotes((prev) => ({ ...prev, [bookingId]: [quote, ...(prev[bookingId] || [])] }))
        await completePipelineTaskForBooking(bookingId)
        refreshApprovalDefaults(bookingId)
        toast.success('Sent! Client will receive an email.')
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : 'Failed to send')
      } finally {
        setUpdatingId(null)
      }
      return
    }
    // If confirming, open scheduling flow instead of immediate update
    if (newStatus === 'confirmed') {
      setSchedulingId(bookingId)
      const booking = allBookings.find((b) => b.id === bookingId)
      setSchedDate(booking?.scheduled_date || booking?.preferred_date || '')
      setSchedTime(booking?.scheduled_time || booking?.preferred_time || '')
      setSchedDuration(String(booking?.duration_minutes || 60))
      return
    }
    setUpdatingId(bookingId)
    try {
      const updated = newStatus === 'cancelled'
        ? await bookingsApi.cancel(bookingId, {
            reason: 'Cancelled from Huddl',
            notify_client: false,
            delete_calendar_event: true,
          })
        : await bookingsApi.update(bookingId, { status: newStatus })
      setAllBookings((prev) => prev.map((b) => (b.id === bookingId ? updated : b)))
      if (newStatus !== 'pending') await completePipelineTaskForBooking(bookingId)
      toast.success(`Booking ${newStatus}`)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update booking')
    } finally {
      setUpdatingId(null)
    }
  }

  const handleRescheduleBooking = async (
    booking: Booking,
    options: { notifyClient?: boolean; reason?: string } = {},
  ) => {
    const date = editSchedDate[booking.id] || booking.scheduled_date || booking.preferred_date || ''
    const time = editSchedTime[booking.id] || booking.scheduled_time || booking.preferred_time || ''
    const duration = Number(editDuration[booking.id] || booking.duration_minutes || 120)

    if (!date || !time) {
      toast.error('Choose a date and time before saving')
      return
    }
    // A deposit-pending booking moves by re-approval: the collector's old link
    // stops working and the new terms go to them, so staff confirm first.
    const reapproves = booking.status === 'quoted' && !booking.deposit_paid
    if (reapproves && !confirm('The deposit is still pending. Saving sends the collector the new time and a new deposit link. Continue?')) {
      return
    }

    setUpdatingId(booking.id)
    try {
      const allowConflict = canOverrideSchedule && Boolean(overrideConflict[booking.id])
      const allowOutOfBounds = canOverrideSchedule && Boolean(overrideBounds[booking.id])
      const cleanOverrideReason = (overrideReason[booking.id] || '').trim()
      if ((allowConflict || allowOutOfBounds) && !cleanOverrideReason) {
        toast.error('Add an override reason before saving')
        setUpdatingId(null)
        return
      }
      const updated = await bookingsApi.reschedule(booking.id, {
        scheduled_date: date,
        scheduled_time: time,
        duration_minutes: Number.isFinite(duration) ? duration : 120,
        reason: options.reason || 'Updated from Huddl',
        notify_client: options.notifyClient ?? false,
        allow_conflict: allowConflict || undefined,
        allow_out_of_bounds: allowOutOfBounds || undefined,
        override_reason: cleanOverrideReason || undefined,
      })
      setAllBookings((prev) => prev.map((b) => (b.id === booking.id ? updated : b)))
      setEditSchedDate((prev) => { const next = { ...prev }; delete next[booking.id]; return next })
      setEditSchedTime((prev) => { const next = { ...prev }; delete next[booking.id]; return next })
      setEditDuration((prev) => { const next = { ...prev }; delete next[booking.id]; return next })
      setOverrideConflict((prev) => { const next = { ...prev }; delete next[booking.id]; return next })
      setOverrideBounds((prev) => { const next = { ...prev }; delete next[booking.id]; return next })
      setOverrideReason((prev) => { const next = { ...prev }; delete next[booking.id]; return next })
      await completePipelineTaskForBooking(booking.id)
      toast.success(
        reapproves
          ? 'New time sent to the collector with an updated deposit link'
          : options.notifyClient ? 'Appointment confirmed and collector notified' : 'Booking time saved',
      )
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save booking time')
    } finally {
      setUpdatingId(null)
    }
  }

  const handleCancelBooking = async (booking: Booking) => {
    setUpdatingId(booking.id)
    try {
      const updated = await bookingsApi.cancel(booking.id, {
        reason: 'Cancelled from Huddl',
        notify_client: false,
        delete_calendar_event: true,
      })
      setAllBookings((prev) => prev.map((b) => (b.id === booking.id ? updated : b)))
      await completePipelineTaskForBooking(booking.id)
      toast.success('Booking cancelled')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to cancel booking')
    } finally {
      setUpdatingId(null)
    }
  }

  const handleReassignBooking = async (booking: Booking, newArtistId: string) => {
    if (!newArtistId || newArtistId === booking.artist_id) return
    const targetArtist = actAsArtists.find((a) => a.id === newArtistId)
    const targetName = targetArtist?.name || 'the selected artist'

    const hasHold =
      booking.deposit_authorization_status === 'authorized' ||
      booking.deposit_authorization_status === 'pending_checkout'
    const message = hasHold
      ? `Reassign this booking to ${targetName}?\n\nThis will release the existing deposit hold and notify the collector that a new authorization may be required.`
      : `Reassign this booking to ${targetName}?`

    if (!confirm(message)) return

    setUpdatingId(booking.id)
    try {
      const updated = await bookingsApi.update(booking.id, {
        artist_id: newArtistId,
        notify_client: true,
      })
      setAllBookings((prev) =>
        prev.map((b) => (b.id === booking.id ? { ...b, ...updated, artist_id: newArtistId, artist_name: targetName } : b))
      )
      toast.success(`Booking reassigned to ${targetName}`)
      try {
        const history = await bookingsApi.history(booking.id)
        setBookingHistory((prev) => ({ ...prev, [booking.id]: history }))
      } catch {
        // history refresh is best-effort
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to reassign booking')
    } finally {
      setUpdatingId(null)
    }
  }

  const loadScheduleSuggestions = async (booking: Booking) => {
    setScheduleSuggestionLoading(booking.id)
    try {
      const response = await bookingsApi.scheduleSuggestions(booking.id, { days: 60, limit: 5 })
      setScheduleSuggestions((prev) => ({ ...prev, [booking.id]: response.suggestions }))
      if (response.suggestions.length === 0) {
        toast.error('No verified openings found')
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to load schedule suggestions')
    } finally {
      setScheduleSuggestionLoading(null)
    }
  }

  // Deep-link from email: ?ref=<reference>&action=accept|reject
  useEffect(() => {
    const ref = searchParams.get('ref')
    const action = searchParams.get('action')
    if (!ref || isLoading) return

    const booking = allBookings.find((b) => b.reference_code === ref)
    if (!booking) {
      // Booking not in local cache. Fall through silently for now; the on-demand
      // fetch happens via openTaskBooking when triggered from the CRM card. For
      // email deep-links we can't search-by-ref via the API yet (only by id), so
      // logging is the best signal. TODO: add bookings.getByRef API for this path.
      if (allBookings.length > 0) {
        console.warn(`[BookingsManager] Deep-link ?ref=${ref} did not match any cached booking. ` +
          `User may not have access OR list was paginated.`)
      }
      return
    }

    // Auto-expand the booking
    setSearchQuery('')
    setExpandedId(booking.id)
    setActiveTab(action ? 'all' : categoryForStatus(booking.status))

    // Auto-trigger action if provided
    const nextStatus = action === 'accept' ? 'quoted' : action === 'reject' ? 'cancelled' : null
    const nextTab = nextStatus === 'quoted' ? 'in_progress' : nextStatus === 'cancelled' ? 'past' : null
    if (nextStatus && booking.status === 'pending' && canManage) {
      setUpdatingId(booking.id)
      const request = nextStatus === 'cancelled'
        ? bookingsApi.cancel(booking.id, {
            reason: 'Rejected from Huddl deep link',
            notify_client: false,
            delete_calendar_event: true,
          })
        : bookingsApi.update(booking.id, { status: nextStatus })
      request
        .then((updated) => {
          setAllBookings((prev) => prev.map((b) => (b.id === booking.id ? updated : b)))
          if (nextTab) setActiveTab(nextTab)
          completePipelineTaskForBooking(booking.id)
          toast.success(`Booking ${nextStatus}`)
        })
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : 'Failed to update booking')
        })
        .finally(() => setUpdatingId(null))
    }

    // Clear action params so it doesn't re-trigger on refresh, but keep charm=bookings.
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('ref')
    nextParams.delete('action')
    nextParams.delete('focus')
    setSearchParams(nextParams, { replace: true })
  }, [allBookings, isLoading, searchParams, canManage, setSearchParams, toast, completePipelineTaskForBooking])

  /* ── Load quotes for expanded booking ── */

  const loadQuotes = useCallback(async (bookingId: string) => {
    if (bookingQuotes[bookingId]) return // already loaded
    try {
      const quotes = await quotesApi.forBooking(bookingId)
      setBookingQuotes((prev) => ({ ...prev, [bookingId]: quotes }))
    } catch {
      // silent, quotes are supplementary info
    }
  }, [bookingQuotes])

  const loadHistory = useCallback(async (bookingId: string) => {
    if (bookingHistory[bookingId]) return
    try {
      setBookingHistoryError((prev) => {
        const next = { ...prev }
        delete next[bookingId]
        return next
      })
      const history = await bookingsApi.history(bookingId)
      setBookingHistory((prev) => ({ ...prev, [bookingId]: history }))
    } catch (err: unknown) {
      setBookingHistoryError((prev) => ({
        ...prev,
        [bookingId]: err instanceof Error ? err.message : 'Failed to load booking history',
      }))
    }
  }, [bookingHistory])

  // loadQuotes and loadHistory skip bookings they already cached. An approval adds a
  // request_approved event and may create or expire quotes, so fetch both again.
  const refreshQuotesAndHistory = useCallback((bookingId: string) => {
    void quotesApi.forBooking(bookingId)
      .then((quotes) => setBookingQuotes((prev) => ({ ...prev, [bookingId]: quotes })))
      .catch(() => {})
    void bookingsApi.history(bookingId)
      .then((history) => {
        setBookingHistory((prev) => ({ ...prev, [bookingId]: history }))
        setBookingHistoryError((prev) => {
          const next = { ...prev }
          delete next[bookingId]
          return next
        })
      })
      .catch(() => {})
  }, [])

  /* ── Inline field save ──────────── */

  /* ── Toggle expand ──────────────── */

  const toggleExpand = (id: string) => {
    const opening = expandedId !== id
    setExpandedId((prev) => (prev === id ? null : id))
    if (opening) {
      loadQuotes(id)
      loadHistory(id)
    }
  }

  /* ── Render ─────────────────────── */

  const clientLabel = (booking: Booking) =>
    booking.resolved_name || booking.client_name || booking.guest_name || 'Guest Client'

  return (
    <Panel surface="flat" bordered={false} className="huddl-bookings-paper" style={pageStyle}>
      <PageTitle
        meta={`Huddl queue · ${filtered.length} shown`}
        action={canManage && scheduleBoard.conflictCount > 0
          ? <Badge tone="danger">{scheduleBoard.conflictCount} conflict flags</Badge>
          : undefined}
      >
        Bookings
      </PageTitle>

      <TextField
        label="Search"
        placeholder="Search client, artist, style, placement..."
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
      />

      <ChipGroup label="Show" aria-label="Booking status filters">
        {STATUS_TABS.map((tab) => (
          <Chip key={tab.key} selected={activeTab === tab.key} onClick={() => setActiveTab(tab.key)}>
            {tab.label}{counts[tab.key] !== undefined ? ` (${counts[tab.key] || 0})` : ''}
          </Chip>
        ))}
      </ChipGroup>

      {!proxyFormOpen && !blockTimeOpen && (canProxyBook || canBlockTime) && (
        <ChipGroup aria-label="Booking actions">
          {canProxyBook && (
            <Chip onClick={() => { setBlockTimeOpen(false); setProxyFormOpen(true) }}>Add booking</Chip>
          )}
          {canBlockTime && (
            <Chip onClick={() => { setProxyFormOpen(false); setBlockTimeOpen(true) }}>Block time</Chip>
          )}
        </ChipGroup>
      )}

      {lightboxUrl && (
        <Panel ref={lightboxRef} tabIndex={-1} surface="raised" radiusStep="lg" bordered style={panelStyle}>
          <PageTitle
            as="h2"
            compact
            action={<Button variant="ghost" size="sm" onClick={() => setLightboxUrl(null)}>Close</Button>}
          >
            Reference
          </PageTitle>
          <ProductGallery title="Reference image" photos={[{ url: lightboxUrl, alt: 'Reference' }]} />
        </Panel>
      )}

      {canBlockTime && blockTimeOpen && (
        <Suspense fallback={<StatusText tone="neutral">Loading time blocks...</StatusText>}>
          <TimeBlockManager
            artists={actAsArtists}
            canTargetOthers={canProxyBook}
            onClose={() => setBlockTimeOpen(false)}
          />
        </Suspense>
      )}

      {canProxyBook && proxyFormOpen && (
        <Panel surface="raised" radiusStep="lg" bordered style={panelStyle}>
          <PageTitle
            as="h2"
            compact
            meta="Booky can draft the setup. Staff reviews the client, artist, slot, and notification before saving."
            action={<Button variant="ghost" size="sm" onClick={() => setProxyFormOpen(false)}>Close</Button>}
          >
            Booking composer
          </PageTitle>
          {actAsArtists.length === 0 ? (
            <StatusText tone="neutral" dot={false}>
              No Ryozan-scheduling artists available; venue artists book in their external system.
            </StatusText>
          ) : (
            <>
              <TextField
                label="Booky"
                value={proxyBookyPrompt}
                onChange={(e) => setProxyBookyPrompt(e.target.value)}
                onFocus={() => setProxyBookySearchOpen(true)}
                onBlur={() => window.setTimeout(() => setProxyBookySearchOpen(false), 120)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    applyBookyPrompt()
                  }
                }}
                placeholder="Book Erin with Alex, 2h forearm, $100 deposit"
              />
              <ChipGroup aria-label="Booky actions">
                <Chip onClick={applyBookyPrompt}>Fill from Booky</Chip>
              </ChipGroup>
              {showProxyBookySearch && (
                <ChipGroup label="Matches" aria-label="Booky source suggestions">
                  {proxyPromptMatches.map((option) => (
                    <Chip
                      key={option.key}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        applyProxyClient(option)
                        setProxyBookySearchOpen(false)
                      }}
                    >
                      {option.name} · {option.source === 'inquiry' ? 'Inquiry' : 'Rolodex'}
                    </Chip>
                  ))}
                </ChipGroup>
              )}

              <Panel surface="well" radiusStep="md" style={panelStyle}>
                <PageTitle
                  as="h2"
                  compact
                  action={<Badge tone={proxyForm.guest_email || proxyForm.guest_phone ? 'ok' : 'pending'}>
                    {proxyForm.guest_email || proxyForm.guest_phone ? 'Ready' : 'Needs contact'}
                  </Badge>}
                >
                  Client
                </PageTitle>
                <TextField label="Name" value={proxyForm.guest_name} onChange={(e) => setProxyForm((f) => ({ ...f, guest_name: e.target.value }))} />
                <TextField label="Email" type="email" value={proxyForm.guest_email} onChange={(e) => setProxyForm((f) => ({ ...f, guest_email: e.target.value }))} />
                <TextField label="Phone" value={proxyForm.guest_phone} onChange={(e) => setProxyForm((f) => ({ ...f, guest_phone: e.target.value }))} />
              </Panel>

              <Panel surface="well" radiusStep="md" style={panelStyle}>
                <PageTitle
                  as="h2"
                  compact
                  action={<Badge tone="neutral">
                    {selectedProxyArtist?.availability_source === 'google_calendar' ? 'Calendar linked' : 'Shop hours fallback'}
                  </Badge>}
                >
                  Artist
                </PageTitle>
                <ChipGroup aria-label="Artist">
                  {actAsArtists.map((artist) => (
                    <Chip
                      key={artist.id}
                      selected={proxyForm.artist_id === artist.id}
                      title={artist.availability_source === 'venue' ? 'Venue managed' : 'Ryozan calendar'}
                      onClick={() => handleProxyArtistChange(artist.id)}
                    >
                      {artist.name}
                    </Chip>
                  ))}
                </ChipGroup>
              </Panel>

              <Panel surface="well" radiusStep="md" style={panelStyle}>
                <PageTitle
                  as="h2"
                  compact
                  action={<Badge tone={proxyForm.description ? 'ok' : 'pending'}>{proxyForm.description ? 'Drafted' : 'Required'}</Badge>}
                >
                  Tattoo details
                </PageTitle>
                <ChipGroup label="Quick placement" aria-label="Quick placement options">
                  {['Forearm', 'Upper arm', 'Thigh', 'Calf', 'Chest', 'Back'].map((placement) => (
                    <Chip
                      key={placement}
                      selected={proxyForm.placement.toLowerCase() === placement.toLowerCase()}
                      onClick={() => setProxyForm((f) => ({ ...f, placement }))}
                    >
                      {placement}
                    </Chip>
                  ))}
                </ChipGroup>
                <TextField label="Placement" value={proxyForm.placement} onChange={(e) => setProxyForm((f) => ({ ...f, placement: e.target.value }))} />
                <TextArea label="Description" rows={3} value={proxyForm.description} onChange={(e) => setProxyForm((f) => ({ ...f, description: e.target.value }))} />
              </Panel>

              <Panel surface="well" radiusStep="md" style={panelStyle}>
                <PageTitle
                  as="h2"
                  compact
                  action={<Badge tone={proxyForm.status === 'confirmed' ? 'ok' : 'pending'}>{proxyForm.status === 'confirmed' ? 'Confirmed' : 'Pending'}</Badge>}
                >
                  Session
                </PageTitle>
                <ChipGroup label="Length" aria-label="Duration presets">
                  {[
                    ['60', '1h'],
                    ['120', '2h'],
                    ['180', '3h'],
                    ['240', 'Half day'],
                    ['420', 'Full day'],
                  ].map(([value, label]) => (
                    <Chip
                      key={value}
                      selected={proxyForm.duration_minutes === value}
                      onClick={() => {
                        setProxyForm((f) => ({ ...f, duration_minutes: value }))
                        clearProxySlot()
                      }}
                    >
                      {label}
                    </Chip>
                  ))}
                </ChipGroup>
                <TextField
                  label="Minutes"
                  type="number"
                  value={proxyForm.duration_minutes}
                  onChange={(e) => {
                    setProxyForm((f) => ({ ...f, duration_minutes: e.target.value }))
                    clearProxySlot()
                  }}
                />
                <TextField label="Deposit" type="number" value={proxyForm.deposit_amount} onChange={(e) => setProxyForm((f) => ({ ...f, deposit_amount: e.target.value }))} />
                <ChipGroup label="Status" aria-label="Booking status">
                  {[
                    ['pending', 'Pending'],
                    ['confirmed', 'Confirmed'],
                  ].map(([value, label]) => (
                    <Chip key={value} selected={proxyForm.status === value} onClick={() => setProxyForm((f) => ({ ...f, status: value }))}>
                      {label}
                    </Chip>
                  ))}
                </ChipGroup>
              </Panel>

              {/* Date + time off the artist's TRUE availability (calendar +
                  time blocks + shop hours), reusing the public-flow calendar
                  tile. Staff can only pick real openings; the chosen slot is
                  held so it cannot be double-booked mid-entry. Venue-managed
                  artists never reach this form (excluded from actAsArtists). */}
              <Panel surface="well" radiusStep="md" style={panelStyle}>
                <PageTitle
                  as="h2"
                  compact
                  action={<Badge tone={proxyForm.scheduled_date && proxyForm.scheduled_time ? 'ok' : 'neutral'}>
                    {proxyForm.scheduled_date && proxyForm.scheduled_time ? `${proxyForm.scheduled_date} ${proxyForm.scheduled_time}` : 'Pick from openings'}
                  </Badge>}
                >
                  Calendar and time
                </PageTitle>
                {selectedProxyArtist?.slug ? (
                  <DayPreference
                    artistSlug={selectedProxyArtist.slug}
                    availabilitySource={selectedProxyArtist.availability_source}
                    selectedSize={null}
                    selectedPlacement={proxyForm.placement || null}
                    selectedDurationMinutes={proxyForm.duration_minutes ? Number(proxyForm.duration_minutes) : null}
                    inquiryId={proxyInquiryId}
                    guestEmail={proxyForm.guest_email}
                    value={proxyDayPref}
                    onChange={handleProxyDayPref}
                  />
                ) : (
                  <StatusText tone="neutral" dot={false}>Pick an artist to load their open times.</StatusText>
                )}
              </Panel>

              <ChipGroup aria-label="Create booking">
                <Chip
                  selected={proxyForm.confirm_calendar}
                  onClick={() => setProxyForm((f) => ({ ...f, confirm_calendar: !f.confirm_calendar }))}
                >
                  Post to calendar and notify client when confirmed
                </Chip>
                <Button variant="primary" size="sm" disabled={proxySubmitting} onClick={submitProxyBooking}>
                  {proxySubmitting ? 'Creating...' : 'Create booking'}
                </Button>
              </ChipGroup>
              {proxyError && <StatusText tone="danger">{proxyError}</StatusText>}
            </>
          )}
        </Panel>
      )}

      {!isLoading && canManage && (
        <Panel surface="raised" radiusStep="lg" bordered style={panelStyle} aria-label="Huddl schedule board">
          <PageTitle
            as="h2"
            compact
            meta={`Schedule board · ${scheduleBoard.bookedCount} booked · ${scheduleBoard.unscheduled.length} unscheduled`}
          >
            Next 7 days
          </PageTitle>
          {scheduleBoard.days.map((day) => (
            <ChipGroup
              key={day.key}
              label={[
                day.day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
                day.items.length === 0 ? 'Open' : `${day.items.length} session${day.items.length === 1 ? '' : 's'}`,
                day.totalMinutes > 0 ? bookingDurationLabel(day.totalMinutes) : null,
                day.conflicts.length > 0 ? 'Conflict' : null,
              ].filter(Boolean).join(' · ')}
              aria-label={day.day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            >
              {day.items.slice(0, 4).map((booking) => {
                const conflict = day.conflicts.some((item) => item.id === booking.id)
                return (
                  <Chip
                    key={booking.id}
                    selected={conflict}
                    title={conflict ? 'Overlaps another scheduled booking' : undefined}
                    onClick={() => openScheduleBooking(booking)}
                  >
                    {bookingScheduleTime(booking) || 'Time TBD'} · {clientLabel(booking)}{conflict ? ' · overlap' : ''}
                  </Chip>
                )
              })}
              {day.items.length > 4 && (
                <Chip onClick={() => openScheduleBooking(day.items[4])}>+{day.items.length - 4} more</Chip>
              )}
            </ChipGroup>
          ))}
          {scheduleBoard.unscheduled.length > 0 && (
            <ChipGroup label="Needs time" aria-label="Needs time">
              {scheduleBoard.unscheduled.slice(0, 6).map((booking) => (
                <Chip key={booking.id} onClick={() => openScheduleBooking(booking)}>{clientLabel(booking)}</Chip>
              ))}
              {scheduleBoard.unscheduled.length > 6 && (
                <Chip onClick={() => openScheduleBooking(scheduleBoard.unscheduled[6])}>+{scheduleBoard.unscheduled.length - 6} more</Chip>
              )}
            </ChipGroup>
          )}
        </Panel>
      )}

      {/* CRM queue: native booking handoff tasks from public submissions */}
      {canManage && (openPipelineTasks.length > 0 || pipelineError) && (
        <Panel surface="raised" radiusStep="lg" bordered style={panelStyle}>
          <PageTitle
            as="h2"
            compact
            meta={`CRM queue · ${openPipelineTasks.length} open`}
            action={<Button variant="ghost" size="sm" onClick={fetchPipelineTasks}>Refresh</Button>}
          >
            Booking handoff
          </PageTitle>
          {pipelineError && (
            <ChipGroup label={pipelineError} aria-label="Booking handoff error">
              <Chip onClick={() => setPipelineError(null)}>Dismiss</Chip>
            </ChipGroup>
          )}
          {openPipelineTasks.slice(0, 6).map((task) => {
            const booking = task.booking_id ? allBookings.find((item) => item.id === task.booking_id) : null
            const clientName = task.booking_client_name || booking?.resolved_name || booking?.client_name || 'New inquiry'
            const reference = task.booking_reference_code || booking?.reference_code
            const conversationUrl = task.courier_url || (task.conversation_id ? `/dashboard/courier?convo=${task.conversation_id}` : null)
            const project = task.body
              ? task.body.split('\n').find((line) => line.startsWith('Project: '))?.replace('Project: ', '') || task.title
              : null
            return (
              <Panel key={task.id} surface="well" radiusStep="md" style={panelStyle}>
                <PageTitle
                  as="h2"
                  compact
                  meta={[reference, task.booking_artist_name, timeAgo(task.created_at)].filter(Boolean).join(' · ')}
                  action={<Badge tone="pending">{task.priority || 'open'}</Badge>}
                >
                  {clientName}
                </PageTitle>
                {project && <MetaList rows={[{ label: 'Project', value: project }]} />}
                <ChipGroup aria-label={`Actions for ${clientName}`}>
                  {task.booking_id && <Chip onClick={() => openTaskBooking(task)}>Open booking</Chip>}
                  {conversationUrl && <Chip onClick={() => navigate(conversationUrl)}>Courier</Chip>}
                  <Chip
                    onClick={async () => {
                      const updated = await crmApi.setPipelineTaskStatus(task.id, 'done')
                      setPipelineTasks((prev) => prev.map((item) => item.id === task.id ? updated : item))
                    }}
                  >
                    Done
                  </Chip>
                </ChipGroup>
              </Panel>
            )
          })}
        </Panel>
      )}

      {/* Recovery queue: partial public submissions saved before final submit */}
      {canManage && recoveryDrafts.length > 0 && (
        <Panel surface="raised" radiusStep="lg" bordered style={panelStyle}>
          <PageTitle
            as="h2"
            compact
            meta={`Recovery queue · ${recoveryDrafts.length} open${draftsTotal > recoveryDrafts.length ? ` / ${draftsTotal} total` : ''}`}
            action={<Button variant="ghost" size="sm" onClick={fetchBookingDrafts}>Refresh</Button>}
          >
            Partial booking inquiries
          </PageTitle>
          {draftsError && (
            <ChipGroup label={draftsError} aria-label="Recovery queue error">
              <Chip onClick={() => setDraftsError(null)}>Dismiss</Chip>
            </ChipGroup>
          )}
          {recoveryDrafts.slice(0, 5).map((draft) => {
            const data = draft.form_data || {}
            const description = data.description || ''
            const name = draft.guest_name || [data.first_name, data.last_name].filter(Boolean).join(' ') || 'Unknown client'
            return (
              <Panel key={draft.id} surface="well" radiusStep="md" style={panelStyle}>
                <PageTitle
                  as="h2"
                  compact
                  meta={timeAgo(draft.updated_at)}
                  action={<Badge tone="pending">{draft.status.replace(/_/g, ' ')}</Badge>}
                >
                  {name}
                </PageTitle>
                <MetaList
                  rows={[
                    draft.guest_email ? { label: 'Email', value: draft.guest_email } : null,
                    draft.guest_phone ? { label: 'Phone', value: draft.guest_phone } : null,
                    draft.artist_slug ? { label: 'Artist', value: draft.artist_slug } : null,
                    description ? { label: 'Idea', value: description } : null,
                  ].filter((row): row is { label: string; value: string } => row !== null)}
                />
                {(draft.guest_email || draft.guest_phone) && (
                  <ChipGroup aria-label={`Contact ${name}`}>
                    {draft.guest_email && <Chip onClick={() => window.location.assign(`mailto:${draft.guest_email}`)}>Email</Chip>}
                    {draft.guest_phone && <Chip onClick={() => window.location.assign(`tel:${draft.guest_phone}`)}>Call</Chip>}
                  </ChipGroup>
                )}
                {draft.image_urls && draft.image_urls.length > 0 && (
                  <PagedReferences title={`${name} references`} urls={draft.image_urls} altPrefix="Draft reference" />
                )}
              </Panel>
            )
          })}
        </Panel>
      )}

      {error && (
        <ChipGroup label={error} aria-label="Bookings error">
          <Chip onClick={() => setError(null)}>Dismiss</Chip>
        </ChipGroup>
      )}

      {isLoading && <StatusText tone="neutral">Loading bookings...</StatusText>}

      {!isLoading && filtered.length === 0 && (
        <Panel surface="well" radiusStep="md" style={panelStyle}>
          <PageTitle
            as="h2"
            compact
            meta={searchQuery ? 'Try a different search term' : 'Bookings will appear here when clients submit requests'}
          >
            {searchQuery ? 'No matches found' : activeTab === 'all' ? 'No bookings yet' : `No ${activeTab.replace(/_/g, ' ')} bookings`}
          </PageTitle>
        </Panel>
      )}

      {!isLoading && filtered.map((b) => {
        const isExpanded = expandedId === b.id
        const email = b.resolved_email || b.guest_email
        const phone = b.resolved_phone || b.guest_phone
        const approvable = isApprovableStatus(b.status)
        const showsApproval = canApproveBooking(effectiveRole, user?.id, b.artist_id)
          && (b.deposit_authorization_status !== 'authorized' || heldApprovalId === b.id)
        return (
          <Panel key={b.id} surface="raised" radiusStep="lg" bordered style={panelStyle}>
            <PageTitle
              as="h2"
              compact
              meta={[
                b.artist_name,
                formatStyle(b.style_preference),
                b.placement,
                ...requestedBookingSlots(b).map((slot) => `Requested ${formatRequestedSlot(slot.date, slot.time)}`),
                timeAgo(b.created_at),
              ].filter(Boolean).join(' · ')}
              action={<Badge tone={bookingTone(b.status)}>{b.status.replace(/_/g, ' ')}</Badge>}
            >
              {b.resolved_name || b.client_name || 'Guest Client'}
            </PageTitle>
            {b.description && !isExpanded && <MetaList rows={[{ label: 'Idea', value: b.description }]} />}
            <ChipGroup aria-label={`Booking for ${clientLabel(b)}`}>
              <Chip selected={isExpanded} onClick={() => toggleExpand(b.id)}>
                {isExpanded ? 'Hide details' : 'Show details'}
              </Chip>
              {isExpanded && !approvable && email && (
                <Chip title={email} onClick={() => window.location.assign(`mailto:${email}`)}>Email</Chip>
              )}
              {isExpanded && !approvable && phone && (
                <Chip title={phone} onClick={() => window.location.assign(`tel:${phone}`)}>Call</Chip>
              )}
            </ChipGroup>

            {isExpanded && (
              <>
                {canReassign && (
                  <ChipGroup label="Artist" aria-label="Reassign booking to artist">
                    {!actAsArtists.some((a) => a.id === b.artist_id) && b.artist_name && (
                      <Chip selected disabled>{b.artist_name} (current)</Chip>
                    )}
                    {actAsArtists.map((a) => (
                      <Chip
                        key={a.id}
                        selected={a.id === b.artist_id}
                        disabled={updatingId === b.id}
                        onClick={() => { if (a.id !== b.artist_id) handleReassignBooking(b, a.id) }}
                      >
                        {a.name}
                      </Chip>
                    ))}
                  </ChipGroup>
                )}

                <MetaList
                  rows={[
                    b.deposit_authorization_status ? { label: 'Deposit hold', value: depositHoldLabel(b.deposit_authorization_status) } : null,
                    !approvable && email ? { label: 'Email', value: email } : null,
                    !approvable && phone ? { label: 'Phone', value: phone } : null,
                    phone ? { label: 'SMS reminders', value: b.sms_opt_in ? 'On' : 'Off' } : null,
                    !approvable && b.reference_code ? { label: 'Reference', value: b.reference_code } : null,
                    !approvable && b.size_estimate ? { label: 'Size', value: b.size_estimate } : null,
                    !approvable && b.budget ? { label: 'Budget', value: b.budget } : null,
                    !approvable && b.timeline ? { label: 'Timeline', value: b.timeline } : null,
                    b.description ? { label: 'Idea', value: b.description } : null,
                    b.client_notes ? { label: 'Client notes', value: b.client_notes } : null,
                    b.status !== 'pending' && b.scheduled_date
                      ? { label: 'Scheduled', value: `${formatDate(b.scheduled_date)}${b.scheduled_time ? ` · ${formatTime12h(b.scheduled_time)}` : ''}` }
                      : null,
                    b.status !== 'pending' && !b.scheduled_date && b.preferred_date
                      ? { label: 'Prefers', value: `${formatDate(b.preferred_date)}${b.preferred_time ? ` · ${b.preferred_time}` : ''}` }
                      : null,
                  ].filter((row): row is { label: string; value: string } => row !== null)}
                />

                {!approvable && b.reference_urls && b.reference_urls.length > 0 && (
                  <PagedReferences title={`${clientLabel(b)} references`} urls={b.reference_urls} altPrefix="Reference" />
                )}

                {/* Inquiry: the shared AInbox request card with Approve and Reply */}
                {(isApprovableStatus(b.status) || heldApprovalId === b.id) && (
                  <CourierBookingInquiryCard
                    booking={b}
                    context={{
                      id: b.id,
                      reference_code: b.reference_code,
                      status: b.status,
                      client_name: b.resolved_name || b.client_name || b.guest_name,
                      client_email: email,
                      client_phone: phone,
                      artist_name: b.artist_name,
                      description: b.description,
                      reference_urls: b.reference_urls ?? [],
                      booking_kind: b.booking_kind ?? 'tattoo_session',
                      consultation_method: b.consultation_method ?? null,
                      placement: b.placement,
                      style_preference: b.style_preference,
                      preferred_date: b.preferred_date,
                      preferred_time: b.preferred_time,
                      preferred_slots: b.preferred_slots,
                      scheduled_date: b.scheduled_date,
                      scheduled_time: b.scheduled_time,
                      booking_url: ROUTES.BOOKINGS,
                    }}
                    threadName={b.resolved_name || b.client_name || 'Guest Client'}
                    participantCount={undefined}
                    loading={false}
                    onOpenImage={(url) => setLightboxUrl(url)}
                    slotsAsButtons={showsApproval}
                  >
                    {showsApproval ? (
                      <BookingApprovalPanel
                        // A time picked in the calendar below, or a new artist, remounts the
                        // card so it reloads that artist's defaults with the time selected.
                        // An inline quote bumps approvalRev so saved deposits reload too.
                        key={`${b.id}-${b.artist_id}-${editSchedDate[b.id] ?? ''}-${editSchedTime[b.id] ?? ''}-${approvalRev[b.id] ?? 0}`}
                        booking={b}
                        initialSlot={editSchedDate[b.id] && editSchedTime[b.id]
                          ? { date: editSchedDate[b.id], time: editSchedTime[b.id] }
                          : null}
                        initialDuration={editDuration[b.id] ? Number(editDuration[b.id]) : null}
                        onApproved={(result) => {
                          setHeldApprovalId(b.id)
                          setAllBookings((prev) => prev.map((bk) => (bk.id === b.id ? { ...bk, ...result.booking } : bk)))
                          refreshQuotesAndHistory(b.id)
                          void completePipelineTaskForBooking(b.id)
                        }}
                        onMessage={() => void openReplyThread(b)}
                        messageLabel={openingThreadId === b.id ? 'Opening thread...' : 'Reply'}
                      />
                    ) : canManage ? (
                      <Button variant="ghost" size="sm" disabled={openingThreadId === b.id} onClick={() => void openReplyThread(b)}>
                        {openingThreadId === b.id ? 'Opening thread...' : 'Reply'}
                      </Button>
                    ) : null}
                  </CourierBookingInquiryCard>
                )}

                {/* Pending: pick a time, then reply with a quote or proposed slots */}
                {canManage && b.status === 'pending' && (
                  <Panel surface="well" radiusStep="md" style={panelStyle}>
                    <PageTitle as="h2" compact meta="Openings come from the artist's calendar and booking rules">
                      Schedule and reply
                    </PageTitle>
                    <ChipGroup label="Session length" aria-label="Session length">
                      {[60, 90, 120, 180, 240].map((m) => (
                        <Chip key={m} selected={(slotDuration[b.id] ?? 120) === m} onClick={() => setSlotDuration((p) => ({ ...p, [b.id]: m }))}>
                          {bookingDurationLabel(m)}
                        </Chip>
                      ))}
                    </ChipGroup>
                    <SlotPicker
                      bookingId={b.id}
                      artistSlug={artistSlugById[b.artist_id] ?? null}
                      availabilitySource={artistSourceById[b.artist_id] ?? 'none'}
                      preferredDate={b.preferred_date}
                      duration={slotDuration[b.id] ?? 120}
                      onDurationChange={(d) => setSlotDuration((p) => ({ ...p, [b.id]: d }))}
                      onSelect={(date, time, dur) => {
                        setEditSchedDate((p) => ({ ...p, [b.id]: date }))
                        setEditSchedTime((p) => ({ ...p, [b.id]: time }))
                        setEditDuration((p) => ({ ...p, [b.id]: String(dur) }))
                      }}
                    />
                    {editSchedDate[b.id] && editSchedTime[b.id] && (
                      <ChipGroup label="Selected time · set it in the approval card above" aria-label="Selected time">
                        <Chip
                          selected
                          title="Clear selected time"
                          onClick={() => {
                            setEditSchedDate((p) => { const n = { ...p }; delete n[b.id]; return n })
                            setEditSchedTime((p) => { const n = { ...p }; delete n[b.id]; return n })
                            setEditDuration((p) => { const n = { ...p }; delete n[b.id]; return n })
                          }}
                        >
                          {new Date(`${editSchedDate[b.id]}T${editSchedTime[b.id]}`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                          {' · '}
                          {formatTime12h(editSchedTime[b.id])}
                          {editDuration[b.id] ? ` · ${bookingDurationLabel(Number(editDuration[b.id]))}` : ''}
                          {' · clear'}
                        </Chip>
                      </ChipGroup>
                    )}

                    <ChipGroup label="Reply tools" aria-label="Reply tools">
                      <Chip
                        disabled={galaLoading === b.id}
                        onClick={async () => {
                          setGalaLoading(b.id)
                          try {
                            const res = await bookingsApi.galaAssist(b.id)
                            setEditNotes((p) => ({ ...p, [b.id]: res.draft }))
                          } catch { toast.error('Gala could not generate a response') }
                          finally { setGalaLoading(null) }
                        }}
                      >
                        {galaLoading === b.id ? 'Gala drafting...' : 'Gala draft'}
                      </Chip>
                      <Chip
                        onClick={() => {
                          const template = user?.nexus_profile?.response_templates?.new_inquiry
                            || "Hey {name}, thanks for reaching out! I'd love to work on this piece with you. Let me put together a quote and we'll get you scheduled."
                          const clientFirst = (b.resolved_name || b.client_name || 'there').split(' ')[0]
                          setEditNotes((p) => ({ ...p, [b.id]: template.replace(/\{name\}/g, clientFirst) }))
                        }}
                      >
                        Template
                      </Chip>
                      <Chip selected={Boolean(quoteComposerOpen[b.id])} onClick={() => setQuoteComposerOpen((p) => ({ ...p, [b.id]: !p[b.id] }))}>
                        Quote
                      </Chip>
                      <Chip selected={Boolean(slotComposerOpen[b.id])} onClick={() => setSlotComposerOpen((p) => ({ ...p, [b.id]: !p[b.id] }))}>
                        Propose times
                      </Chip>
                    </ChipGroup>

                    {quoteComposerOpen[b.id] && (
                      <Panel surface="flat" radiusStep="md" bordered style={panelStyle}>
                        <PageTitle
                          as="h2"
                          compact
                          meta="Attached to your message. The client sees a Confirm or Decline card."
                          action={<Button variant="ghost" size="sm" onClick={() => setQuoteComposerOpen((p) => ({ ...p, [b.id]: false }))}>Close</Button>}
                        >
                          Quote proposal
                        </PageTitle>
                        <TextField
                          label="Deposit ($)"
                          type="number" min={0} step={25} placeholder="0"
                          value={editInlineDeposit[b.id] ?? ''}
                          onChange={(e) => setEditInlineDeposit((p) => ({ ...p, [b.id]: e.target.value }))}
                        />
                        <TextField
                          label="Est. total ($)"
                          type="number" min={0} step={50} placeholder="Optional"
                          value={editInlineTotal[b.id] ?? ''}
                          onChange={(e) => setEditInlineTotal((p) => ({ ...p, [b.id]: e.target.value }))}
                        />
                      </Panel>
                    )}

                    {slotComposerOpen[b.id] && (
                      <Panel surface="flat" radiusStep="md" bordered style={panelStyle}>
                        <PageTitle
                          as="h2"
                          compact
                          meta={(proposedSlots[b.id]?.length || 0) === 0
                            ? 'Add at least one slot for the client to pick from.'
                            : `${proposedSlots[b.id]!.length} slot${proposedSlots[b.id]!.length > 1 ? 's' : ''} ready. Client picks one.`}
                          action={<Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setSlotComposerOpen((p) => ({ ...p, [b.id]: false }))
                              setProposedSlots((p) => { const n = { ...p }; delete n[b.id]; return n })
                            }}
                          >
                            Close
                          </Button>}
                        >
                          Slot proposal
                        </PageTitle>
                        {(proposedSlots[b.id] || []).length > 0 && (
                          <ChipGroup label="Proposed" aria-label="Proposed slots">
                            {(proposedSlots[b.id] || []).map((s, i) => (
                              <Chip
                                key={`${s.date}-${s.time}-${i}`}
                                selected
                                title="Remove this slot"
                                onClick={() => setProposedSlots((p) => ({
                                  ...p,
                                  [b.id]: (p[b.id] || []).filter((_, j) => j !== i),
                                }))}
                              >
                                {s.label || `${s.date} ${s.time}`} · remove
                              </Chip>
                            ))}
                          </ChipGroup>
                        )}
                        <TextField
                          label="Date"
                          type="date"
                          min={new Date().toISOString().slice(0, 10)}
                          value={slotDraftDate[b.id] ?? ''}
                          onChange={(e) => setSlotDraftDate((p) => ({ ...p, [b.id]: e.target.value }))}
                        />
                        <TextField
                          label="Time"
                          type="time"
                          value={slotDraftTime[b.id] ?? '11:00'}
                          onChange={(e) => setSlotDraftTime((p) => ({ ...p, [b.id]: e.target.value }))}
                        />
                        <ChipGroup aria-label="Add slot">
                          <Chip
                            disabled={!slotDraftDate[b.id]}
                            onClick={() => {
                              const date = slotDraftDate[b.id]
                              const time = slotDraftTime[b.id] ?? '11:00'
                              if (!date || !time) return
                              const d = new Date(`${date}T${time}`)
                              const dur = slotDuration[b.id] ?? 120
                              const label = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
                                + ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: studioTimeZone() })
                              setProposedSlots((p) => ({
                                ...p,
                                [b.id]: [...(p[b.id] || []), { date, time, duration_minutes: dur, label }],
                              }))
                            }}
                          >
                            Add slot
                          </Chip>
                        </ChipGroup>
                      </Panel>
                    )}

                    <TextArea
                      label="Response"
                      rows={4}
                      placeholder="Type your response..."
                      value={editNotes[b.id] ?? ''}
                      onChange={(e) => setEditNotes((p) => ({ ...p, [b.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && (editNotes[b.id] ?? '').trim()) {
                          e.preventDefault()
                          handleStatusUpdate(b.id, 'quote')
                        }
                      }}
                    />
                    <ChipGroup aria-label="Send response">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={updatingId === b.id || !(editNotes[b.id] ?? '').trim()}
                        onClick={() => handleStatusUpdate(b.id, 'quote')}
                      >
                        Send
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={updatingId === b.id}
                        onClick={() => {
                          if (confirm('Cancel this inquiry?')) handleCancelBooking(b)
                        }}
                      >
                        Cancel inquiry
                      </Button>
                    </ChipGroup>
                  </Panel>
                )}

                {/* Quoted or confirmed: move the time or cancel */}
                {canManage && (b.status === 'quoted' || b.status === 'confirmed') && (
                  <Panel surface="well" radiusStep="md" style={panelStyle}>
                    <PageTitle as="h2" compact>Reschedule</PageTitle>
                    <TextField
                      label="Date"
                      type="date"
                      min={new Date().toISOString().slice(0, 10)}
                      value={editSchedDate[b.id] ?? b.scheduled_date ?? b.preferred_date ?? ''}
                      onChange={(e) => setEditSchedDate((p) => ({ ...p, [b.id]: e.target.value }))}
                    />
                    <TextField
                      label="Time"
                      type="time"
                      value={editSchedTime[b.id] ?? b.scheduled_time ?? b.preferred_time ?? ''}
                      onChange={(e) => setEditSchedTime((p) => ({ ...p, [b.id]: e.target.value }))}
                    />
                    <ChipGroup label="Length" aria-label="Duration">
                      {[60, 90, 120, 180, 240, 360].map((minutes) => (
                        <Chip
                          key={minutes}
                          selected={(editDuration[b.id] ?? String(b.duration_minutes || 120)) === String(minutes)}
                          onClick={() => setEditDuration((p) => ({ ...p, [b.id]: String(minutes) }))}
                        >
                          {bookingDurationLabel(minutes)}
                        </Chip>
                      ))}
                    </ChipGroup>
                    {canOverrideSchedule && (
                      <ChipGroup label="Overrides" aria-label="Schedule overrides">
                        <Chip selected={Boolean(overrideConflict[b.id])} onClick={() => setOverrideConflict((p) => ({ ...p, [b.id]: !p[b.id] }))}>
                          Override conflicts
                        </Chip>
                        <Chip selected={Boolean(overrideBounds[b.id])} onClick={() => setOverrideBounds((p) => ({ ...p, [b.id]: !p[b.id] }))}>
                          Override bounds
                        </Chip>
                      </ChipGroup>
                    )}
                    {canOverrideSchedule && (overrideConflict[b.id] || overrideBounds[b.id]) && (
                      <TextField
                        label="Override reason"
                        value={overrideReason[b.id] ?? ''}
                        onChange={(e) => setOverrideReason((p) => ({ ...p, [b.id]: e.target.value }))}
                        placeholder="Required for audited override"
                      />
                    )}
                    <ChipGroup label="Smoku schedule suggestions" aria-label="Smoku schedule suggestions">
                      <Chip disabled={scheduleSuggestionLoading === b.id} onClick={() => loadScheduleSuggestions(b)}>
                        {scheduleSuggestionLoading === b.id ? 'Finding...' : 'Suggest times'}
                      </Chip>
                      {(scheduleSuggestions[b.id] || []).map((slot) => (
                        <Chip
                          key={`${slot.date}-${slot.time}-${slot.duration_minutes}`}
                          title={slot.rationale}
                          selected={editSchedDate[b.id] === slot.date && editSchedTime[b.id] === slot.time}
                          onClick={() => {
                            setEditSchedDate((p) => ({ ...p, [b.id]: slot.date }))
                            setEditSchedTime((p) => ({ ...p, [b.id]: slot.time }))
                            setEditDuration((p) => ({ ...p, [b.id]: String(slot.duration_minutes) }))
                          }}
                        >
                          {slot.label} · {bookingDurationLabel(slot.duration_minutes)}
                        </Chip>
                      ))}
                    </ChipGroup>
                    <ChipGroup aria-label="Save or cancel">
                      <Button variant="primary" size="sm" disabled={updatingId === b.id} onClick={() => handleRescheduleBooking(b)}>
                        Save time
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={updatingId === b.id}
                        onClick={() => {
                          if (confirm('Cancel this booking and remove the calendar event?')) handleCancelBooking(b)
                        }}
                      >
                        Cancel booking
                      </Button>
                    </ChipGroup>
                  </Panel>
                )}

                {(b.status === 'quoted' || b.status === 'confirmed') && bookingQuotes[b.id] && bookingQuotes[b.id].length > 0 && (
                  <ReceiptBlock
                    eyebrow="Quote history"
                    rows={bookingQuotes[b.id].map((q) => ({
                      label: `${q.status} · sent ${timeAgo(q.sent_at)}`,
                      value: [
                        `$${q.deposit_amount} deposit`,
                        q.estimated_total_min
                          ? `Est $${q.estimated_total_min}${q.estimated_total_max && q.estimated_total_max !== q.estimated_total_min ? `-$${q.estimated_total_max}` : ''}`
                          : null,
                        q.selected_date ? `Booked ${formatDate(q.selected_date)} at ${formatTime12h(q.selected_time)}` : null,
                      ].filter(Boolean).join(' · '),
                      valueColor: quoteColor(q.status),
                    }))}
                  />
                )}

                {(bookingHistory[b.id] || bookingHistoryError[b.id]) && (
                  <ReceiptBlock
                    eyebrow="Booking history"
                    note={bookingHistoryError[b.id]
                      ? `Unavailable: ${bookingHistoryError[b.id]}`
                      : bookingHistory[b.id]?.length === 0 ? 'No lifecycle events recorded yet' : undefined}
                    rows={(bookingHistory[b.id] || []).map((event) => ({
                      label: `${formatEventLabel(event.event_type)} · ${timeAgo(event.created_at)}`,
                      value: [
                        event.summary,
                        `Source: ${event.source}`,
                        event.reference_code ? `Ref ${event.reference_code}` : null,
                        event.hold_token ? `Hold ${event.hold_token.slice(0, 8)}` : null,
                      ].filter(Boolean).join(' · '),
                    }))}
                  />
                )}
              </>
            )}
          </Panel>
        )
      })}
    </Panel>
  )
}

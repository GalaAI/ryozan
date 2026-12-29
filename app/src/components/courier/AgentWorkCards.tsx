/**
 * The two jobs an agent can put in its chat: answer a booking request, or
 * answer a client. They are the same cards Home, Books and Inbox use, loaded
 * fresh here, so a card further up the chat never acts on old details.
 * The agent never approves or sends. The person's press does.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MediaTray, ReplyCard } from '@ryozan/ui'
import { bookings as bookingsApi, conversations as conversationsApi, type Booking, type ConversationMessage } from '../../lib/api'
import { mediaMessage, messageWords } from '../../lib/courierMedia'
import { canApproveBooking, isApprovableStatus } from '../../lib/format'
import { onPhone } from '../../lib/phone'
import { ROUTES } from '../../lib/routes'
import { MediaUploadError, useMediaPicker } from '../../lib/useMediaPicker'
import { CourierBookingInquiryCard } from '../../pages/dashboard/CourierLayout'
import { useAuthStore } from '../../stores/auth'
import BookingApprovalPanel from './BookingApprovalPanel'
import { MediaButton } from './MediaButton'
import { MessageMedia } from './MessageMedia'

const SHOWN_MESSAGES = 4
/** The Inbox this screen uses: the phone's own page, or the computer portal's. */
const inboxPath = (conversationId: string) => {
  const id = encodeURIComponent(conversationId)
  return onPhone()
    ? `${ROUTES.COURIER}?convo=${id}`
    : `${ROUTES.DASHBOARD}?portal=courier&convo=${id}`
}
const clientName = (booking: Booking) => booking.resolved_name || booking.client_name || booking.guest_name || 'Client'

export function AgentBookingCard({ bookingId }: { bookingId: string }) {
  const user = useAuthStore((state) => state.user)
  const navigate = useNavigate()
  const [booking, setBooking] = useState<Booking | null>(null)
  const [approvedHere, setApprovedHere] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    bookingsApi.get(bookingId).then(
      (loaded) => { if (current) setBooking(loaded) },
      () => { if (current) setProblem('This request did not load. It is still in Books.') },
    )
    return () => { current = false }
  }, [bookingId])

  if (problem && !booking) return <p role="alert">{problem}</p>
  if (!booking) return <p role="status">Loading the request.</p>

  const canApprove = canApproveBooking(user?.role, user?.id, booking.artist_id)
    && (approvedHere || (isApprovableStatus(booking.status) && booking.deposit_authorization_status !== 'authorized'))
  const openConversation = async () => {
    try {
      const id = booking.conversation_id || (await bookingsApi.ensureConversation(booking.id)).conversation_id
      navigate(inboxPath(id))
    } catch {
      setProblem('The conversation did not open. Try again from your Inbox.')
    }
  }

  return (
    <div data-agent-work-card="booking">
      <CourierBookingInquiryCard
        booking={booking}
        context={{
          id: booking.id,
          reference_code: booking.reference_code,
          status: booking.status,
          client_name: clientName(booking),
          client_email: booking.resolved_email || booking.guest_email,
          client_phone: booking.resolved_phone || booking.guest_phone,
          artist_name: booking.artist_name,
          description: booking.description,
          reference_urls: booking.reference_urls ?? [],
          booking_kind: booking.booking_kind ?? 'tattoo_session',
          consultation_method: booking.consultation_method ?? null,
          placement: booking.placement,
          style_preference: booking.style_preference,
          preferred_date: booking.preferred_date,
          preferred_time: booking.preferred_time,
          preferred_slots: booking.preferred_slots,
          scheduled_date: booking.scheduled_date,
          scheduled_time: booking.scheduled_time,
          booking_url: ROUTES.BOOKINGS,
        }}
        threadName={clientName(booking)}
        participantCount={undefined}
        loading={false}
        onOpenImage={(url) => window.open(url, '_blank', 'noopener,noreferrer')}
        slotsAsButtons={canApprove}
      >
        {canApprove ? (
          <BookingApprovalPanel
            booking={booking}
            bare
            onApproved={(result) => {
              setApprovedHere(true)
              setBooking(result.booking)
            }}
            onMessage={() => void openConversation()}
            messageLabel="Message the client"
          />
        ) : null}
      </CourierBookingInquiryCard>
      {problem ? <p role="alert">{problem}</p> : null}
    </div>
  )
}

const messageTime = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// The computer keeps its chats for the visit, so a reply that went out must
// still read "Sent" when its card is drawn again.
const SENT_KEY = 'ryozan:sent-reply-cards'
const sentCards = (): string[] => {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(SENT_KEY) ?? '[]')
    return Array.isArray(kept) ? kept.map(String) : []
  } catch {
    return []
  }
}
const keepSent = (cardId: string) => {
  try {
    sessionStorage.setItem(SENT_KEY, JSON.stringify([...sentCards(), cardId].slice(-200)))
  } catch {
    // Private browsing can refuse storage. The card on screen still reads "Sent".
  }
}

export function AgentReplyCard({ cardId, conversationId, name, draft }: { cardId: string; conversationId: string; name: string; draft: string }) {
  const user = useAuthStore((state) => state.user)
  const navigate = useNavigate()
  const [messages, setMessages] = useState<ConversationMessage[] | null>(null)
  const [words, setWords] = useState(draft)
  const [state, setState] = useState<'ready' | 'sending' | 'sent'>(() => sentCards().includes(cardId) ? 'sent' : 'ready')
  const [problem, setProblem] = useState<string | null>(null)
  const media = useMediaPicker(conversationId)
  const { upload, clear } = media
  // Two quick presses are one reply.
  const busy = useRef(false)

  const load = useCallback(() => conversationsApi.getMessages(conversationId, { limit: SHOWN_MESSAGES })
    .then((page) => setMessages([...page.messages].reverse())), [conversationId])

  useEffect(() => {
    load().catch(() => {
      setMessages([])
      setProblem('The last messages did not load. Open the conversation to read them before you send.')
    })
  }, [load])

  const send = async () => {
    if (busy.current || state !== 'ready') return
    busy.current = true
    setState('sending')
    setProblem(null)
    try {
      const files = await upload(conversationId)
      const message = mediaMessage(words, files)
      await conversationsApi.sendMessage(conversationId, message.content, message.messageType, message.metadata)
      keepSent(cardId)
      clear()
      setState('sent')
      // Answered here, so the Inbox and Home stop showing it as new.
      void conversationsApi.markRead(conversationId).catch(() => undefined)
      void load().catch(() => undefined)
    } catch (error) {
      setState('ready')
      setProblem(error instanceof MediaUploadError
        ? error.message
        : 'That may not have gone. Open the conversation to check before you send again.')
    } finally {
      busy.current = false
    }
  }

  return (
    <div data-agent-work-card="reply">
      <ReplyCard
        name={name}
        lines={messages?.map((message) => ({
          id: message.id,
          mine: message.sender_id === user?.id,
          from: message.sender_id === user?.id ? 'You' : message.sender_name || name,
          when: messageTime(message.created_at),
          words: messageWords(message.content),
          media: <MessageMedia message={message} />,
        })) ?? null}
        words={words}
        onWords={setWords}
        state={state}
        onSend={() => void send()}
        canSend={Boolean(words.trim() || media.items.length)}
        problem={problem ?? media.problem}
        photoButton={<MediaButton picker={media} disabled={state === 'sending'} />}
        photos={<MediaTray items={media.items} sending={state === 'sending'} removable={state !== 'sending'} onRemove={media.remove} />}
        onOpen={() => navigate(inboxPath(conversationId))}
      />
    </div>
  )
}

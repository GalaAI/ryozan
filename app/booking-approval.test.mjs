// Render the shipped approval card with synthetic data and stubbed API
// clients, so these regressions can never approve a real booking or email a
// collector. Interaction and network paths are covered by the backend
// PostgreSQL suite; this locks what staff see first.
// Received times show in the reader's own time zone.
process.env.TZ = 'America/New_York'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const nativeRequire = createRequire(import.meta.url)

function transpile(path, extra = {}, transform = source => source) {
  const exports = {}
  const source = transform(readFileSync(new URL(path, import.meta.url), 'utf8'))
  runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, ...extra })
  return exports
}

function loadPanel() {
  const format = transpile('./src/lib/format.ts')
  const stub = (name) => ({ children, label, hint, ...rest }) => createElement('span', { 'data-ui': name, ...rest }, label, hint, children)
  const primitives = {
    Button: ({ children, ...rest }) => createElement('button', rest, children),
    StatusText: stub('status'),
    TextField: ({ label, hint, ...rest }) => createElement('label', null, label, createElement('input', rest), hint),
  }
  // The card itself ships in @ryozan/ui; load the installed package source the app renders,
  // with the same primitive stubs.
  const tokens = transpile('./node_modules/@ryozan/ui/src/tokens/index.ts')
  const card = transpile('./node_modules/@ryozan/ui/src/components/BookingApprovalCard.tsx', {
    require: (name) => {
      if (name === 'react' || name === 'react/jsx-runtime') return nativeRequire(name)
      if (name === '../tokens') return tokens
      if (name === './Button') return { Button: primitives.Button }
      if (name === './Badge') return { StatusText: primitives.StatusText }
      if (name === './TextField') return { TextField: primitives.TextField }
      // Times are the design system Chip, rendered for real so aria-pressed shows.
      if (name === './Chip') return transpile('./node_modules/@ryozan/ui/src/components/Chip.tsx', {
        require: (dep) => (dep === '../tokens' ? tokens : nativeRequire(dep)),
      })
      return {}
    },
  })
  const ui = { ...primitives, BookingApprovalCard: card.BookingApprovalCard }
  const api = {
    bookings: { approvalDefaults: () => new Promise(() => {}), approve: () => new Promise(() => {}) },
    stripeConnect: { onboard: () => new Promise(() => {}) },
  }
  const panel = transpile('./src/components/courier/BookingApprovalPanel.tsx', {
    require: (name) => {
      if (name === 'react' || name === 'react/jsx-runtime') return nativeRequire(name)
      if (name === '@ryozan/ui') return ui
      if (name === '../../lib/api') return api
      if (name === '../../lib/format') return format
      return {}
    },
  })
  return { Panel: panel.default, format }
}

const pending = {
  id: 'synthetic-booking',
  status: 'pending',
  preferred_slots: [
    { date: '2026-11-03', time: '14:30' },
    { date: '2026-11-05', time: '11:00' },
    { date: '2026-11-07', time: '16:00' },
  ],
  preferred_date: null,
  preferred_time: null,
}

test('approval card lists every offered time, another time, and the message path', () => {
  const { Panel } = loadPanel()
  const markup = renderToStaticMarkup(createElement(Panel, { booking: pending, onMessage() {}, messageLabel: 'Message to coordinate a time' }))
  assert.match(markup, /Approve request/)
  assert.match(markup, /Tue, Nov 3, 2026 at 2:30 PM/)
  assert.match(markup, /Thu, Nov 5, 2026 at 11:00 AM/)
  assert.match(markup, /Sat, Nov 7, 2026 at 4:00 PM/)
  assert.match(markup, /Another time/)
  assert.match(markup, /Message to coordinate a time/)
  assert.doesNotMatch(markup, /Deposit/, 'deposit stays hidden until a time is chosen')
})

test('a time handed over from Huddl opens the confirm step with that slot selected', () => {
  const { Panel } = loadPanel()
  const markup = renderToStaticMarkup(createElement(Panel, { booking: pending, initialSlot: pending.preferred_slots[1] }))
  assert.match(markup, /aria-pressed="true"[^>]*>Thu, Nov 5, 2026 at 11:00 AM/)
  assert.match(markup, /Deposit \(\$\)/)
  assert.match(markup, /Loading preset/)
  assert.match(markup, /<button[^>]*disabled=""[^>]*>Approve and book<\/button>/, 'cannot send before the deposit preset loads')
})

test('a time agreed by message opens date and time fields', () => {
  const { Panel } = loadPanel()
  const markup = renderToStaticMarkup(createElement(Panel, { booking: pending, initialCustom: true }))
  assert.match(markup, /type="date"/)
  assert.match(markup, /type="time"/)
  assert.match(markup, /Choose a date and time/)
})

test('booked, cancelled and completed requests show no approval card', () => {
  const { Panel, format } = loadPanel()
  for (const status of ['confirmed', 'cancelled', 'completed']) {
    assert.equal(renderToStaticMarkup(createElement(Panel, { booking: { ...pending, status } })), '')
    assert.equal(format.isApprovableStatus(status), false)
  }
  assert.equal(format.isApprovableStatus('quoted'), true)
})

test('only shop managers and the booking artist see the approval card', () => {
  const { format } = loadPanel()
  for (const role of ['assistant', 'admin', 'founder']) assert.equal(format.canApproveBooking(role, 'u1', 'other'), true)
  assert.equal(format.canApproveBooking('artist', 'u1', 'u1'), true)
  assert.equal(format.canApproveBooking('artist', 'u1', 'other'), false)
  assert.equal(format.canApproveBooking('collector', 'u1', 'u1'), false)
  assert.equal(format.canApproveBooking('artist', null, null), false)
})

const courierMedia = transpile('./src/lib/courierMedia.ts', { JSON })
const mediaTile = transpile('../packages/ui/src/components/MediaTile.tsx', { require: nativeRequire })
const messageMedia = transpile('./src/components/courier/MessageMedia.tsx', {
  require: name => {
    if (name.endsWith('/courierMedia')) return courierMedia
    if (name === '@ryozan/ui') return mediaTile
    if (name.endsWith('/MediaViewer')) return { MediaViewer: () => null }
    return nativeRequire(name)
  },
})

function desktopCourier(overrides = {}) {
  const { Panel, format } = loadPanel()
  const { CourierWorkspace } = transpile('./src/components/desktop-portal/CourierWorkspace.tsx', {
    require: name => {
      if (name === 'react' || name === 'react/jsx-runtime') return nativeRequire(name)
      if (name === '../../lib/format') return format
      if (name === '../courier/BookingApprovalPanel') return { default: Panel }
      if (name === '../courier/CollectorDepositCard') return { CollectorDepositCard: props => createElement('span', { 'data-deposit-booking': props.bookingId }, 'Owned deposit card') }
      if (name === '@ryozan/ui') return { StatusText: ({ children }) => createElement('span', null, children) }
      if (name.endsWith('/useStudioSettings')) return { studioTimeZone: () => 'America/New_York' }
      if (name.endsWith('/useLightbox')) return { useLightbox: () => ({ open: false }) }
      if (name.endsWith('/lib/courierMedia')) return courierMedia
      if (name.endsWith('/MessageMedia')) return messageMedia
      return {}
    },
  })
  const booking = { ...pending, status: 'quoted', artist_id: 'assigned-artist', client_id: 'synthetic-client', deposit_paid: false }
  const conversation = { id: 'synthetic-thread', name: 'Fixture inquiry', booking_context: { id: booking.id, status: booking.status, reference_urls: [] } }
  const props = {
    inbox: { status: 'ready', data: { items: [], total: 0 } },
    selectedId: conversation.id,
    thread: { conversation, booking, messages: [], total: 0, has_more: false, bookingError: null },
    threadLoading: false, threadError: '', user: { id: 'manager', role: 'founder' },
    bookings: [booking], draft: '', working: false, artifactTypes: [],
    onApproved() {}, onSelect() {}, onDraft() {}, onSend() {}, onAction() {}, onMercury() {}, onRetry() {},
    ...overrides,
  }
  return { props, render: changes => renderToStaticMarkup(createElement(CourierWorkspace, { ...props, ...changes })) }
}

test('native desktop Courier renders the shared approval card for pending and quoted unpaid inquiries', () => {
  const app = desktopCourier()
  for (const status of ['pending', 'quoted']) {
    for (const role of ['founder', 'admin', 'assistant', 'artist']) {
      const markup = app.render({
        user: { id: 'assigned-artist', role },
        thread: { ...app.props.thread, booking: { ...app.props.thread.booking, status } },
      })
      assert.match(markup, /Approve request/, `${role}: ${status}`)
      assert.match(markup, /Another time/)
    }
  }
})

test('received metadata uses original server creation in Eastern time, never updated or scheduled time', () => {
  const { formatBookingReceived } = transpile('./src/lib/format.ts')
  assert.equal(formatBookingReceived('2026-12-03T15:00:00Z'), 'Received Dec 3, 2026, 10:00 AM')
  assert.equal(formatBookingReceived('2026-07-03T15:00:00Z'), 'Received Jul 3, 2026, 11:00 AM')
  for (const value of [null, undefined, '', 'invalid', '2026-12-03T15:00:00']) {
    assert.equal(formatBookingReceived(value), 'Received time unavailable')
  }
  const app = desktopCourier()
  const booking = { ...app.props.thread.booking, created_at: '2026-12-03T15:00:00Z', updated_at: '2026-12-04T16:00:00Z', scheduled_date: '2026-12-12' }
  assert.match(app.render({ thread: { ...app.props.thread, booking } }), /Received Dec 3, 2026, 10:00 AM/)
  assert.doesNotMatch(app.render({ thread: { ...app.props.thread, booking } }), /Received Dec (4|12)/)
  const unavailable = app.render({ bookings: [booking], thread: { ...app.props.thread, booking: null, bookingError: 'Failed detail read' } })
  assert.match(unavailable, /Received time unavailable/)
  assert.doesNotMatch(unavailable, /Received Dec 3/)
})

test('desktop queue and detail retain received metadata from each request', () => {
  const format = transpile('./src/lib/format.ts')
  const { default: Booky } = transpile('./src/components/desktop-portal/BookyWorkspace.tsx', {
    require: name => {
      if (name === 'react' || name === 'react/jsx-runtime') return nativeRequire(name)
      if (name === '../../lib/format') return format
      if (name === './template') return { compileTemplate: () => ({ css: '', render: values => createElement('div', null, values.inqStatusTag, ...values.hudInq.map(row => createElement('span', { key: row.id }, row.piece))) }) }
      return {}
    },
  })
  const booking = { ...pending, created_at: '2026-12-03T15:00:00Z', updated_at: '2026-12-04T16:00:00Z' }
  const markup = renderToStaticMarkup(createElement(Booky, { bookings: [booking], total: 1, collector: false, selectedId: booking.id }))
  assert.equal(markup.match(/Received Dec 3, 2026, 10:00 AM/g)?.length, 2)
  assert.doesNotMatch(markup, /Received Dec 4/)
})

test('native desktop collector receives only the latest matching deposit card after a verified detail read', () => {
  const app = desktopCourier()
  const message = id => ({ id, message_type: 'booking_approval', content: 'Approval recorded', metadata_json: JSON.stringify({ booking_id: app.props.thread.booking.id }), created_at: '2026-12-03T15:00:00Z' })
  const thread = { ...app.props.thread, messages: [message('earlier'), message('latest')] }
  const user = { id: 'synthetic-client', role: 'collector' }
  const render = changes => app.render({ thread, user, ...changes })
  assert.equal(render().match(/Owned deposit card/g)?.length, 1)
  assert.match(render(), /data-message-id="latest"[^]*Owned deposit card/)
  assert.doesNotMatch(render(), /Approve request/)
  for (const changes of [{ user: { id: 'other', role: 'collector' } }, { selectedId: 'wrong' }, { thread: { ...thread, bookingError: 'Unavailable' } }, { thread: { ...thread, booking: null } }, { thread: { ...thread, messages: [{ ...message('wrong'), metadata_json: '{"booking_id":"other"}' }] } }]) {
    assert.doesNotMatch(render(changes), /Owned deposit card/)
  }
})

test('shared phone and legacy request cards show original received time in both variants', () => {
  const format = transpile('./src/lib/format.ts')
  const { CourierBookingInquiryCard } = transpile('./src/pages/dashboard/CourierLayout.tsx', {
    require: name => {
      if (name === 'react' || name === 'react/jsx-runtime') return nativeRequire(name)
      if (name === '../../lib/format') return format
      if (name === '@ryozan/ui') return { BookingRequestCard: ({ children }) => createElement('section', null, children), StatusText: ({ children }) => createElement('span', null, children) }
      return {}
    },
  })
  for (const variant of ['thread', 'booky']) {
    const markup = renderToStaticMarkup(createElement(CourierBookingInquiryCard, { booking: { ...pending, created_at: '2026-12-03T15:00:00Z' }, context: { reference_urls: [] }, variant }))
    assert.match(markup, /Received Dec 3, 2026, 10:00 AM/)
  }
})

test('native desktop Courier never approves paid, authorized, terminal, unauthorized or unverified bookings', () => {
  const app = desktopCourier()
  for (const changes of [{ deposit_paid: true }, { deposit_authorization_status: 'authorized' }, { status: 'confirmed' }, { status: 'completed' }, { status: 'cancelled' }, { id: 'wrong-booking' }]) {
    assert.doesNotMatch(app.render({ thread: { ...app.props.thread, booking: { ...app.props.thread.booking, ...changes } } }), /Approve request/)
  }
  for (const user of [{ id: 'unassigned-artist', role: 'artist' }, { id: 'synthetic-client', role: 'collector' }]) {
    assert.doesNotMatch(app.render({ user }), /Approve request/)
  }
  for (const changes of [{ booking: null, bookingError: 'Read failed' }, { booking: null }, { bookingError: 'Identity mismatch' }]) {
    assert.doesNotMatch(app.render({ thread: { ...app.props.thread, ...changes } }), /Approve request/, 'cached booking list must not enable a failed thread read')
  }
  for (const changes of [{ selectedId: 'another-thread' }, { threadLoading: true }, { threadError: 'Unavailable' }]) {
    assert.doesNotMatch(app.render(changes), /Approve request/)
  }
})

test('Huddl Bookings shows inquiries on the shared request card with Approve and Reply in place', () => {
  const source = readFileSync(new URL('./src/pages/dashboard/BookingsManager.tsx', import.meta.url), 'utf8')
  assert.match(source, /\(isApprovableStatus\(b\.status\) \|\| heldApprovalId === b\.id\) && \(\s*<CourierBookingInquiryCard/)
  assert.match(source, /<BookingApprovalPanel[\s\S]*?onMessage=\{\(\) => void openReplyThread\(b\)\}/)
  assert.doesNotMatch(source, /approveBookingId/, 'approving no longer leaves the Bookings tab')
  // A reassigned request reloads the new artist's defaults (deposit, duration, Stripe).
  assert.match(source, /<BookingApprovalPanel[\s\S]*?key=\{`\$\{b\.id\}-\$\{b\.artist_id\}-/)
  // An approved request stays in its tab with its receipt until staff collapse it.
  assert.match(source, /statuses\.includes\(b\.status\) \|\| b\.id === heldApprovalId/)
  assert.match(source, /onApproved=\{\(result\) => \{\s*setHeldApprovalId\(b\.id\)/)
  // Approving refetches the cached quote and lifecycle history for that booking.
  assert.match(source, /onApproved=\{\(result\) => \{[\s\S]*?refreshQuotesAndHistory\(b\.id\)/)
})

test('the phone Books tab lists inquiries, not confirmed sessions', () => {
  const source = readFileSync(new URL('./src/pages/dashboard/MobilePortalHome.tsx', import.meta.url), 'utf8')
  assert.match(source, /const inquiries = bookings[\s\S]*?\.filter\(\(booking\) => isApprovableStatus\(booking\.status\)\)/)
})

test('collector deposit card presents the exact offer and hides payment in terminal states', () => {
  const { CollectorDepositOfferView: View } = transpile('./src/components/courier/CollectorDepositCard.tsx', {
    require: (name) => {
      if (name === '../../lib/api') return {}
      if (name === '@ryozan/ui') return {
        Button: ({ children, disabled }) => createElement('button', { disabled }, children),
        Panel: ({ children }) => createElement('section', null, children),
        SectionLabel: ({ children }) => createElement('span', null, children),
      }
      return nativeRequire(name)
    },
  })
  const render = (offer, props = {}) => renderToStaticMarkup(createElement(View, {
    offer,
    loading: false,
    checkingOut: false,
    error: '',
    onPay() {},
    onRefresh() {},
    ...props,
  }))
  const payable = {
    state: 'payable', quote_id: 'synthetic-quote', reference_code: 'BKG-PORTAL',
    slot: { date: '2026-11-25', time: '13:00', duration_minutes: 120 }, deposit_cents: 5200,
  }
  const ready = render(payable)
  assert.match(ready, /1:00 PM/)
  assert.match(ready, /\$52\.00/)
  assert.match(ready, /Pay deposit/)
  const free = render({ ...payable, state: 'confirmable', deposit_cents: 0 })
  assert.match(free, /Confirm appointment/)
  assert.match(free, /No deposit is required/)
  assert.doesNotMatch(free, /Pay deposit|Checkout/)
  assert.doesNotMatch(ready, /synthetic-quote/)
  assert.match(render(payable, { checkingOut: true }), /disabled/)
  assert.match(render({ state: 'expired' }), /expired/)
  assert.match(render({ state: 'paid' }), /Deposit paid/)
  assert.doesNotMatch(render({ state: 'expired' }), /Pay deposit/)
  assert.doesNotMatch(render({ state: 'paid' }), /Pay deposit/)
  assert.equal(render({ state: 'unavailable' }), '')
})

test('collector inbox selects only the latest approval per booking', () => {
  const { collectorDepositCards } = transpile('./src/lib/format.ts')
  const msg = (id, message_type, metadata_json) => ({ id, message_type, metadata_json })
  const result = collectorDepositCards([
    msg('old', 'booking_approval', '{"booking_id":"one"}'),
    msg('other', 'booking_approval', { booking_id: 'two' }),
    msg('malformed', 'booking_approval', '{'),
    msg('new', 'booking_approval', { booking_id: 'one' }),
    msg('text', 'text', { booking_id: 'one' }),
  ])
  assert.deepEqual(Array.from(result.entries(), ([id, booking]) => [id, booking]), [['new', 'one'], ['other', 'two']])
})

function phoneThreadPage() {
  const format = transpile('./src/lib/format.ts')
  return transpile('./src/pages/dashboard/MobilePortalHome.tsx', {
    require: (name) => {
      if (name === 'react' || name === 'react/jsx-runtime') return nativeRequire(name)
      if (name === '../../lib/format') return format
      if (name === 'gsap') return { gsap: { registerPlugin() {} } }
      if (name.endsWith('/lib/courierMedia')) return courierMedia
      if (name.endsWith('/MessageMedia')) return messageMedia
      if (name === '@ryozan/ui') return { MediaTray: ({ items }) => createElement('i', null, `${items.length} ready`) }
      if (name.endsWith('/MediaButton')) return {
        MediaButton: ({ disabled }) => createElement('button', { 'aria-label': 'Add photos or videos', disabled }),
      }
      if (name.endsWith('/CollectorDepositCard')) return {
        CollectorDepositCard: props => createElement('button', {
          'data-conversation': props.conversationId, 'data-booking': props.bookingId,
        }, 'Pay deposit'),
      }
      return {}
    },
  }, source => source.replaceAll('import.meta.env.DEV', 'false').replace('function CourierThreadPage(', 'export function CourierThreadPage(')).CourierThreadPage
}

test('native collector phone thread mounts the owned booking card on only the latest approval', () => {
  const CourierThreadPage = phoneThreadPage()
  const message = (id, content, message_type = 'booking_approval') => ({
    id, content, message_type, sender_id: 'artist', sender_name: 'Artist',
    created_at: '2026-11-28T18:00:00Z', metadata_json: '{"booking_id":"test-booking"}',
  })
  const markup = renderToStaticMarkup(createElement(CourierThreadPage, {
    conversation: { id: 'test-thread', name: 'Ryozan', participant_count: 2 },
    state: 'ready', currentUserId: 'collector', draft: '', sending: false, media: { items: [], problem: null },
    messages: [message('old', 'Earlier offer'), message('latest', 'New offer'), message('reply', 'Thanks', 'text')],
  }))
  assert.match(markup, /New offer<\/p><button data-conversation="test-thread" data-booking="test-booking">Pay deposit/)
  assert.equal(markup.match(/Pay deposit/g)?.length, 1)
})

const sentPhoto = {
  id: 'photo', content: '[Image: Photo]', message_type: 'image', sender_id: 'client', sender_name: 'Test Client',
  created_at: '2026-12-28T18:00:00Z',
  metadata_json: JSON.stringify({ attachments: [{ url: 'https://files.example.test/one.jpg', name: 'Photo 1', type: 'image/jpeg' }] }),
}

test('native collector phone thread offers photos, shows sent ones, and can send a photo with no words', () => {
  const CourierThreadPage = phoneThreadPage()
  const render = (changes) => renderToStaticMarkup(createElement(CourierThreadPage, {
    conversation: { id: 'test-thread', name: 'Ryozan', participant_count: 2 },
    state: 'ready', currentUserId: 'client', draft: '', sending: false, messages: [sentPhoto],
    media: { items: [], problem: null }, ...changes,
  }))
  assert.match(render(), /aria-label="Add photos or videos"/)
  assert.match(render(), /<img src="https:\/\/files\.example\.test\/one\.jpg" alt="Photo 1 from Test Client"/)
  assert.match(render(), /<button type="button" aria-label="Open Photo 1 from Test Client"/)
  assert.doesNotMatch(render(), /\[Image: Photo\]|Attachment or action card/)
  assert.match(render(), /<button type="submit" disabled=""/)
  assert.match(render({ media: { items: [{}], problem: null } }), /<button type="submit">Send/)
  assert.match(render({ media: { items: [], problem: 'That video is too big.' } }), /role="alert">That video is too big\./)
})

test('staff read a phone thread on the same screen, with no client deposit button', () => {
  const CourierThreadPage = phoneThreadPage()
  const offer = {
    id: 'offer', content: 'New offer', message_type: 'booking_approval', sender_id: 'artist', sender_name: 'Test Artist',
    created_at: '2026-12-28T18:00:00Z', metadata_json: '{"booking_id":"test-booking"}',
  }
  const render = (changes) => renderToStaticMarkup(createElement(CourierThreadPage, {
    conversation: { id: 'test-thread', name: 'Test Client', participant_count: 2 },
    state: 'ready', currentUserId: 'artist', staff: { role: 'artist', id: 'artist' }, draft: '', sending: false,
    messages: [offer], media: { items: [], problem: null }, ...changes,
  }))
  assert.match(render(), /aria-label="Add photos or videos"/)
  assert.match(render(), /ryozan-collector-message is-mine/)
  assert.match(render(), /New offer/)
  assert.doesNotMatch(render(), /Pay deposit/)
  // A reply sent for someone this person answers for is stored under that name.
  assert.match(render({ currentUserId: 'assistant', actingForId: 'artist' }), /ryozan-collector-message is-mine/)
})

test('full size view steps through photos and videos only, and saves each by its place in the message', () => {
  const opened = []
  const reactWithOpenViewer = { ...nativeRequire('react'), useState: (initial) => [initial === null ? 1 : initial, () => {}] }
  const { MessageMedia } = transpile('./src/components/courier/MessageMedia.tsx', {
    require: name => {
      if (name === 'react') return reactWithOpenViewer
      if (name === '@ryozan/ui') return { MediaGrid: ({ children }) => createElement('div', null, children), MediaTile: () => null }
      if (name.endsWith('/courierMedia')) return courierMedia
      if (name.endsWith('/MediaViewer')) return { MediaViewer: (props) => { opened.push(props); return null } }
      return nativeRequire(name)
    },
  })
  const attachments = [['one.jpg', 'image/jpeg'], ['card.pdf', 'application/pdf'], ['two.mp4', 'video/mp4']]
    .map(([name, type]) => ({ url: `https://files.example.test/${name}`, name, type }))
  renderToStaticMarkup(createElement(MessageMedia, { message: { ...sentPhoto, metadata_json: JSON.stringify({ attachments }) } }))
  assert.deepEqual(Array.from(opened[0].media, ({ file, place }) => [file.name, place]), [['one.jpg', 0], ['two.mp4', 2]])
  assert.equal(opened[0].index, 1)
})

test('native desktop Courier shows a sent photo instead of a details card', () => {
  const app = desktopCourier()
  const markup = app.render({ thread: { ...app.props.thread, messages: [sentPhoto] } })
  assert.match(markup, /<img src="https:\/\/files\.example\.test\/one\.jpg"/)
  assert.doesNotMatch(markup, /Open image card|\[Image: Photo\]/)
})

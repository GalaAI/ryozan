import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function load(path, require) {
  const exports = {}
  const input = readFileSync(new URL(path, import.meta.url), 'utf8')
  runInNewContext(ts.transpileModule(input, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, require })
  return exports
}
const format = load('./src/lib/format.ts')
const { dayName, requestsToAnswer, nextSession, unreadThreads, lastWords } = load('./src/lib/homeDeck.ts', () => format)
const ids = (rows) => Array.from(rows, (row) => row.id)
const booking = (id, extra) => ({ id, status: 'pending', artist_id: 'ash', scheduled_date: null, created_at: '2026-12-20T10:00:00', ...extra })

test('requests show the longest wait first, and only to someone who can answer', () => {
  const rows = [
    booking('new', { created_at: '2026-12-27T10:00:00' }),
    booking('old'),
    booking('other', { artist_id: 'rio' }),
    booking('done', { status: 'confirmed' }),
    booking('quoted', { status: 'quoted' }),
  ]
  assert.deepEqual(ids(requestsToAnswer(rows, { role: 'artist', id: 'ash' })), ['old', 'new'])
  assert.deepEqual(ids(requestsToAnswer(rows, { role: 'assistant', id: 'x' })), ['old', 'other', 'new'])
  assert.deepEqual(ids(requestsToAnswer(rows, { role: 'collector', id: 'ash' })), [])
})

test('a request answered here leaves the deck before the page reloads', () => {
  const rows = [booking('one'), booking('two')]
  const handled = { one: booking('one', { status: 'quoted' }) }
  assert.deepEqual(ids(requestsToAnswer(rows, { role: 'founder' }, handled)), ['two'])
})

test('a request is never shown as the next session', () => {
  const rows = [
    booking('asked', { scheduled_date: '2026-12-29' }),
    booking('no-date', { status: 'confirmed' }),
    booking('booked', { status: 'confirmed', scheduled_date: '2026-12-30' }),
  ]
  assert.equal(nextSession(rows).id, 'booked')
  assert.equal(nextSession(rows.slice(0, 2)), undefined)
})

test('unread threads come newest first and read ones stay out', () => {
  const thread = (id, unread_count, created_at) => ({ id, unread_count, updated_at: '2026-12-01T00:00:00', last_message: created_at ? { created_at, content: 'hi', message_type: 'text' } : null })
  assert.deepEqual(ids(unreadThreads([
    thread('a', 1, '2026-12-26T09:00:00'), thread('b', 0, '2026-12-28T09:00:00'), thread('c', 2, '2026-12-27T09:00:00'), thread('d', 1),
  ])), ['c', 'a', 'd'])
})

test('the quote is only ever someone’s own words', () => {
  const said = (content, message_type = 'text') => lastWords({ last_message: { content, message_type } })
  assert.equal(said('  Is 2 still good? '), 'Is 2 still good?')
  assert.equal(said('[redacted note]'), '')
  assert.equal(said('{"placement":"calf"}', 'booking_intake'), '')
  assert.equal(lastWords({ last_message: null }), '')
})

test('days read the way people say them', () => {
  const now = new Date(2026, 11, 28, 9)
  assert.equal(dayName('2026-12-28T01:00:00', now), 'today')
  assert.equal(dayName('2026-12-27T23:00:00', now), 'yesterday')
  assert.equal(dayName('2026-12-24T12:00:00', now), 'Thursday')
  assert.equal(dayName('2026-12-17T12:00:00', now), 'Dec 17')
  assert.equal(dayName('2025-12-17T12:00:00', now), 'Dec 17, 2025')
  assert.equal(dayName(null, now), '')
})

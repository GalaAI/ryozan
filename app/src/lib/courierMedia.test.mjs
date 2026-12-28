import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('./courierMedia.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } })
const media = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)

const message = (metadata, message_type = 'image') => ({ message_type, metadata_json: JSON.stringify(metadata) })
const jpeg = { url: 'https://files.example.test/a.jpg', name: 'Photo 1', type: 'image/jpeg' }

test('files are read from app uploads, texted photos and older staff uploads', () => {
  assert.deepEqual(media.messageFiles(message({ attachments: [jpeg, { ...jpeg, name: 'Photo 2' }] })).map((f) => f.name), ['Photo 1', 'Photo 2'])
  assert.deepEqual(media.messageFiles(message(jpeg)), [jpeg])
  assert.deepEqual(media.messageFiles({ message_type: 'text', metadata_json: null }), [])
  assert.deepEqual(media.messageFiles({ message_type: 'text', metadata_json: 'not json' }), [])
})

test('a removed message and an unsafe link show nothing', () => {
  assert.deepEqual(media.messageFiles(message({ attachments: [jpeg] }, 'deleted')), [])
  assert.deepEqual(media.messageFiles(message({ url: 'javascript:alert(1)' })), [])
})

test('photos, videos and other files are told apart', () => {
  assert.equal(media.fileKind(jpeg), 'photo')
  assert.equal(media.fileKind({ url: 'https://x.test/a', name: 'v', type: 'video/quicktime' }), 'video')
  assert.equal(media.fileKind({ url: 'https://x.test/a.mov?sig=1', name: 'v', type: '' }), 'video')
  assert.equal(media.fileKind({ url: 'https://x.test/a.pdf', name: 'v', type: 'application/pdf' }), 'file')
})

test('storage labels never reach a person', () => {
  assert.equal(media.messageWords('[Image: Photo]'), '')
  assert.equal(media.messageWords('Left arm [+2 media]'), 'Left arm')
  assert.equal(media.messageWords('Left arm, 4 inches'), 'Left arm, 4 inches')
  assert.equal(media.mediaPreview('[Image: Photo]'), 'Sent a photo')
  assert.equal(media.mediaPreview('[Image: 3 photos]'), 'Sent 3 photos')
  assert.equal(media.mediaPreview('[File: Video]'), 'Sent a video')
  assert.equal(media.mediaPreview('[File: waiver.pdf]'), 'Sent a file')
  assert.equal(media.mediaPreview(' [+2 media]'), 'Sent 2 photos')
  assert.equal(media.mediaPreview('Left arm'), 'Left arm')
})

test('the message names its files by key only, and typed words stay a text', () => {
  const photo = { key: 'courier/threads/t/u/a.jpg', type: 'image/jpeg' }
  const video = { key: 'courier/threads/t/u/b.mp4', type: 'video/mp4' }
  assert.deepEqual(media.mediaMessage(' hi ', []), { content: 'hi', messageType: 'text' })
  assert.deepEqual(media.mediaMessage('Left arm', [photo]), {
    content: 'Left arm', messageType: 'text', metadata: JSON.stringify({ attachments: [{ key: photo.key }] }),
  })
  assert.equal(media.mediaMessage('', [photo, photo]).content, '[Image: 2 photos]')
  assert.deepEqual([media.mediaMessage('', [video]).content, media.mediaMessage('', [video]).messageType], ['[File: Video]', 'file'])
  assert.equal(media.mediaMessage('', [photo, video]).content, '[File: 2 files]')
})

test('picked files are checked before anything uploads', () => {
  assert.deepEqual(media.checkPickedFile({ name: 'IMG_1.HEIC', type: '', size: 5 }), { kind: 'photo' })
  assert.deepEqual(media.checkPickedFile({ name: 'a.mov', type: 'video/quicktime', size: 5 }), { kind: 'video' })
  assert.match(media.checkPickedFile({ name: 'a.mov', type: 'video/quicktime', size: media.MAX_VIDEO_BYTES + 1 }).problem, /50 MB/)
  assert.match(media.checkPickedFile({ name: 'a.pdf', type: 'application/pdf', size: 5 }).problem, /not a photo or a video/)
  assert.match(media.checkPickedFile({ name: 'a.jpg', type: 'image/jpeg', size: 0 }).problem, /empty/)
})

/**
 * Photos and videos in Courier messages: reading them off a message, plain
 * words for a message that is only files, and getting a phone photo ready to send.
 */
import type { ConversationMessage } from './api'

export interface MessageFile {
  url: string
  name: string
  type: string
}

export type MediaKind = 'photo' | 'video'

/** What the server stores for one uploaded file; it answers reads with a link. */
export interface UploadedMedia {
  key: string
  type: string
}

export const MAX_MEDIA_PER_MESSAGE = 10
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024
/** Both kinds in one picker. A phone offers its library and its camera for this. */
export const MEDIA_ACCEPT = 'image/*,video/*'

const PHOTO_EDGE = 2400
const PHOTO_QUALITY = 0.86
/** Below this a JPEG is sent as picked. */
const SMALL_PHOTO_BYTES = 600 * 1024

function messageMetadata(message: Pick<ConversationMessage, 'metadata_json'>): Record<string, unknown> | null {
  try {
    const parsed: unknown = message.metadata_json ? JSON.parse(message.metadata_json) : null
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
  } catch {
    return null
  }
}

function isWebLink(url: unknown): url is string {
  return typeof url === 'string' && /^(https?:\/\/|blob:|\/)/i.test(url)
}

/**
 * Every file on a message. App uploads and texted-in photos carry an
 * `attachments` list; older staff uploads carry one top-level url/name/type,
 * which is also mirrored from the first attachment.
 */
export function messageFiles(message: Pick<ConversationMessage, 'metadata_json' | 'message_type'>): MessageFile[] {
  if (message.message_type === 'deleted') return []
  const meta = messageMetadata(message)
  if (!meta) return []
  const list = Array.isArray(meta.attachments) ? meta.attachments : []
  const files = list
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && isWebLink((item as Record<string, unknown>).url))
    .map((item) => ({ url: String(item.url), name: String(item.name || 'file'), type: String(item.type || '') }))
  if (files.length) return files
  if (isWebLink(meta.url)) return [{ url: meta.url, name: String(meta.name || 'file'), type: String(meta.type || '') }]
  return []
}

export function fileKind(file: MessageFile, messageType?: string): MediaKind | 'file' {
  if (file.type.startsWith('image/')) return 'photo'
  if (file.type.startsWith('video/')) return 'video'
  if (file.type) return 'file'
  if (messageType === 'image' || /\.(jpe?g|png|gif|webp|heic|heif)(\?|$)/i.test(file.url)) return 'photo'
  return /\.(mp4|mov|webm|3gp)(\?|$)/i.test(file.url) ? 'video' : 'file'
}

const FILE_LABEL = /^\[(Image|File): ([^\]]*)\]$/

/** The words on a message, without the storage label that stands in for its files. */
export function messageWords(content: string): string {
  return FILE_LABEL.test(content.trim()) ? '' : content.replace(/\s*\[\+\d+ media\]$/, '')
}

/** One line for a thread list. "[Image: x]" and "[+N media]" are storage labels, so say it in words. */
export function mediaPreview(content: string): string {
  const label = content.trim().match(FILE_LABEL)
  if (label) {
    if (/^\d+ (photos|videos|files)$/.test(label[2])) return `Sent ${label[2]}`
    if (label[1] === 'Image') return 'Sent a photo'
    return label[2] === 'Video' ? 'Sent a video' : 'Sent a file'
  }
  const texted = content.match(/^\s*\[\+(\d+) media\]$/)
  if (texted) return Number(texted[1]) > 1 ? `Sent ${texted[1]} photos` : 'Sent a photo'
  return content.replace(/\s*\[\+\d+ media\]$/, ' (photo)')
}

/** The message to post for these files. Typed words stay an ordinary text message with files on it. */
export function mediaMessage(words: string, media: UploadedMedia[]): { content: string; messageType: string; metadata?: string } {
  const text = words.trim()
  if (!media.length) return { content: text, messageType: 'text' }
  const metadata = JSON.stringify({ attachments: media.map(({ key }) => ({ key })) })
  if (text) return { content: text, messageType: 'text', metadata }
  const videos = media.filter((item) => item.type.startsWith('video/')).length
  if (!videos) return { content: media.length > 1 ? `[Image: ${media.length} photos]` : '[Image: Photo]', messageType: 'image', metadata }
  const noun = videos === media.length ? 'videos' : 'files'
  return { content: media.length > 1 ? `[File: ${media.length} ${noun}]` : '[File: Video]', messageType: 'file', metadata }
}

/** What a picked file is, or why it can't be sent. Phones sometimes leave the type blank, so the name counts too. */
export function checkPickedFile(file: Pick<File, 'name' | 'type' | 'size'>): { kind: MediaKind } | { problem: string } {
  const isVideo = file.type.startsWith('video/') || (!file.type && /\.(mp4|mov|m4v|webm|3gp)$/i.test(file.name))
  const isPhoto = file.type.startsWith('image/') || (!file.type && /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name))
  if (!isVideo && !isPhoto) return { problem: `${file.name || 'That file'} is not a photo or a video.` }
  if (!file.size) return { problem: `${file.name || 'That file'} is empty.` }
  // A big photo is made smaller before it goes, so only a video is turned away here.
  if (isVideo && file.size > MAX_VIDEO_BYTES) return { problem: 'That video is too big. Videos can be up to 50 MB.' }
  return { kind: isVideo ? 'video' : 'photo' }
}

const THUMB_EDGE = 320
/** A phone can take a moment to show the first frame of a video, or never do it. */
const VIDEO_FRAME_MS = 4000

function dataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

/** Opens a photo from this device. Some phone web views refuse blob links, so it falls back to the file's own bytes. */
async function openPhoto(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    return await loadImage(url)
  } catch {
    return await loadImage(await dataUrl(file))
  } finally {
    URL.revokeObjectURL(url)
  }
}

function draw(source: CanvasImageSource, width: number, height: number, edge: number): HTMLCanvasElement | null {
  const scale = Math.min(1, edge / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) return null
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function firstFrame(file: Blob): Promise<HTMLCanvasElement | null> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  try {
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    await new Promise<void>((resolve, reject) => {
      window.setTimeout(() => reject(new Error('no frame')), VIDEO_FRAME_MS)
      video.onerror = () => reject(new Error('unreadable'))
      video.onloadeddata = () => { video.currentTime = Math.min(0.1, video.duration || 0.1) }
      video.onseeked = () => resolve()
      video.src = url
      video.load()
    })
    return video.videoWidth ? draw(video, video.videoWidth, video.videoHeight, THUMB_EDGE) : null
  } finally {
    video.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}

/**
 * A small picture of a picked file, or null when this device can't draw it (a
 * HEIC on Android or Windows, some videos). The caller shows a labeled tile then.
 */
export async function makeThumbnail(file: Blob, kind: MediaKind): Promise<string | null> {
  try {
    if (kind === 'video') return (await firstFrame(file))?.toDataURL('image/jpeg', 0.8) ?? null
    const image = await openPhoto(file)
    return draw(image, image.naturalWidth, image.naturalHeight, THUMB_EDGE)?.toDataURL('image/jpeg', 0.8) ?? null
  } catch {
    return null
  }
}

/**
 * A phone photo made small enough to send on a weak signal. Drawing it fresh
 * also turns an iPhone HEIC into a JPEG and drops the saved location. If this
 * browser can't open the photo, the original goes and the server converts it.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (file.type === 'image/jpeg' && file.size <= SMALL_PHOTO_BYTES) return file
  try {
    const image = await openPhoto(file)
    const canvas = draw(image, image.naturalWidth, image.naturalHeight, PHOTO_EDGE)
    if (!canvas) return file
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', PHOTO_QUALITY))
    return blob && (blob.size < file.size || !/^image\/(jpeg|png|webp)$/.test(file.type)) ? blob : file
  } catch {
    return file
  }
}

/** True where the share sheet takes files. On an iPhone that is the one way a web app can reach Photos. */
export function sharesFiles(file: File): boolean {
  return window.matchMedia('(pointer: coarse)').matches
    && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
}

/**
 * Saves a file to this device: the share sheet on a phone ("Save Image"), a
 * download elsewhere. 'again' means the phone wants a fresh tap, because
 * fetching the file took longer than the first tap was good for.
 */
export async function saveToDevice(file: File): Promise<'done' | 'again'> {
  if (sharesFiles(file)) {
    try {
      await navigator.share({ files: [file] })
      return 'done'
    } catch (error) {
      const name = (error as { name?: string } | null)?.name
      if (name === 'AbortError') return 'done'
      if (name === 'NotAllowedError') return 'again'
      throw error
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'done'
}

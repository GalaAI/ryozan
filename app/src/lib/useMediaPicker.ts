import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, conversations } from './api'
import { checkPickedFile, makeThumbnail, MAX_MEDIA_PER_MESSAGE, shrinkPhoto, type MediaKind, type UploadedMedia } from './courierMedia'

export interface PickedMedia {
  id: number
  file: File
  kind: MediaKind
  /** A small picture of it. Missing while it is drawn, null when this device can't draw it. */
  thumb?: string | null
  /** 0 to 1 while it uploads. */
  progress: number
  failed: boolean
  uploaded?: UploadedMedia
}

export class MediaUploadError extends Error {}

/**
 * The photos and videos picked for one reply. Nothing leaves the phone until
 * `upload`. A file that made it up is kept, so trying again only sends the rest.
 */
export function useMediaPicker(conversationId: string | null) {
  const [items, setItems] = useState<PickedMedia[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const itemsRef = useRef<PickedMedia[]>([])
  const nextIdRef = useRef(1)
  const abortRef = useRef<AbortController | null>(null)
  const drawingRef = useRef(Promise.resolve())

  const commit = useCallback((next: PickedMedia[]) => {
    itemsRef.current = next
    setItems(next)
  }, [])

  const patch = useCallback((id: number, change: Partial<PickedMedia>) => {
    commit(itemsRef.current.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }, [commit])

  const clear = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    commit([])
    setProblem(null)
  }, [commit])

  // Files belong to the thread they were picked in.
  useEffect(() => clear, [conversationId, clear])

  const add = useCallback((files: Iterable<File>) => {
    const next = [...itemsRef.current]
    let reason: string | null = null
    for (const file of files) {
      const checked = checkPickedFile(file)
      if ('problem' in checked) {
        reason = checked.problem
      } else if (next.length >= MAX_MEDIA_PER_MESSAGE) {
        reason = `You can send ${MAX_MEDIA_PER_MESSAGE} at a time. Send these first, then add more.`
      } else {
        next.push({ id: nextIdRef.current++, file, kind: checked.kind, progress: 0, failed: false })
      }
    }
    const added = next.slice(itemsRef.current.length)
    commit(next)
    setProblem(reason)
    // One at a time: ten full size photos open at once can crash a phone.
    for (const { id, file, kind } of added) {
      drawingRef.current = drawingRef.current.then(async () => {
        if (itemsRef.current.some((item) => item.id === id)) patch(id, { thumb: await makeThumbnail(file, kind) })
      })
    }
  }, [commit, patch])

  /** Take one out. During a send this also stops the send. */
  const remove = useCallback((id: number) => {
    abortRef.current?.abort()
    commit(itemsRef.current.filter((item) => item.id !== id))
    setProblem(null)
  }, [commit])

  const upload = useCallback(async (threadId: string): Promise<UploadedMedia[]> => {
    if (!itemsRef.current.length) return []
    const controller = new AbortController()
    abortRef.current = controller
    setProblem(null)
    commit(itemsRef.current.map((item) => ({ ...item, failed: false, progress: item.uploaded ? 1 : 0 })))
    let firstError: unknown
    // One at a time: a weak signal finishes some photos instead of none.
    for (const { id, file, kind, uploaded } of itemsRef.current) {
      if (uploaded) continue
      try {
        const body = kind === 'photo' ? await shrinkPhoto(file) : file
        if (controller.signal.aborted) break
        const saved = await conversations.uploadAttachment(threadId, body, file.name, {
          signal: controller.signal,
          onProgress: (progress) => patch(id, { progress }),
        })
        patch(id, { uploaded: saved, progress: 1 })
      } catch (error) {
        if (controller.signal.aborted) break
        firstError ??= error
        patch(id, { failed: true, progress: 0 })
      }
    }
    if (controller.signal.aborted) throw new MediaUploadError('Stopped. Nothing was sent.')
    abortRef.current = null
    const failed = itemsRef.current.filter((item) => item.failed).length
    if (failed) {
      const why = firstError instanceof ApiError && firstError.status >= 400 && firstError.status < 500 ? `${firstError.message} ` : ''
      throw new MediaUploadError(`${why}${failed === 1 ? 'One file' : `${failed} files`} did not upload, so nothing was sent. Tap Send to try again.`)
    }
    return itemsRef.current.flatMap((item) => (item.uploaded ? [item.uploaded] : []))
  }, [commit, patch])

  return { items, problem, add, remove, clear, upload }
}

export type MediaPicker = ReturnType<typeof useMediaPicker>

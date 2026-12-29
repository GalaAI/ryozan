import { useEffect, useRef, useState } from 'react'
import { MediaViewer as ViewerScreen } from '@ryozan/ui'
import { conversations, type ConversationMessage } from '../../lib/api'
import { fileKind, saveToDevice, sharesFiles, type MessageFile } from '../../lib/courierMedia'

type SaveState = 'idle' | 'working' | 'again' | 'failed'

/**
 * One message's photos and videos, full size, with a save button. Photos are
 * fetched for saving as soon as they open, because a phone only shows its share
 * sheet right after a tap. Videos can be large, so they wait for the tap.
 */
export function MediaViewer({ message, media, index, onIndex, onClose }: {
  message: ConversationMessage
  /** `place` is where the file sits in the message. */
  media: { file: MessageFile; place: number }[]
  index: number
  onIndex: (index: number) => void
  onClose: () => void
}) {
  const { file, place } = media[index]
  const isVideo = fileKind(file, message.message_type) === 'video'
  // The link is renewed while this is open. Keep the first one, so a video keeps playing.
  const [shown, setShown] = useState({ index, url: file.url })
  if (shown.index !== index) setShown({ index, url: file.url })
  const [save, setSave] = useState<SaveState>('idle')
  const [phone, setPhone] = useState(false)
  const fetchRef = useRef<{ index: number; ready: Promise<File> } | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const getFile = () => {
    if (fetchRef.current?.index !== index) {
      const controller = new AbortController()
      abortRef.current = controller
      const ready = conversations.messageFile(message.conversation_id, message.id, place, controller.signal)
      fetchRef.current = { index, ready }
      // A failed fetch is tried again on the next tap.
      ready.catch(() => { if (fetchRef.current?.ready === ready) fetchRef.current = null })
    }
    return fetchRef.current!.ready
  }

  const getFileRef = useRef(getFile)
  useEffect(() => { getFileRef.current = getFile })
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- each photo starts with its own save button
    setSave('idle')
    // Says "Save to Photos" only where that is what the button does.
    setPhone(sharesFiles(new File([''], 'a.jpg', { type: 'image/jpeg' })))
    if (!isVideo) void getFileRef.current().catch(() => undefined)
    return () => {
      abortRef.current?.abort()
      fetchRef.current = null
    }
  }, [index, isVideo, message.id])

  const onSave = async () => {
    setSave('working')
    try {
      setSave(await saveToDevice(await getFile()) === 'again' ? 'again' : 'idle')
    } catch {
      setSave('failed')
    }
  }

  return (
    <ViewerScreen
      kind={isVideo ? 'video' : 'photo'}
      src={shown.url}
      label={`${file.name} from ${message.sender_name || 'this conversation'}`}
      index={index}
      count={media.length}
      onIndex={onIndex}
      onClose={onClose}
      saveLabel={save === 'working' ? 'Getting it ready' : save === 'again' ? 'Ready. Tap to save' : phone ? 'Save to Photos' : 'Download'}
      saving={save === 'working'}
      onSave={() => void onSave()}
      failedHref={save === 'failed' ? file.url : undefined}
    />
  )
}

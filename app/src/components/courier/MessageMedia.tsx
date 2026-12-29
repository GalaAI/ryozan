import { useState } from 'react'
import { MediaGrid, MediaTile } from '@ryozan/ui'
import type { ConversationMessage } from '../../lib/api'
import { fileKind, messageFiles } from '../../lib/courierMedia'
import { MediaViewer } from './MediaViewer'

/** The photos and videos on a Courier message. A tap opens one full size, with a way to save it. */
export function MessageMedia({ message }: { message: ConversationMessage }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const files = messageFiles(message)
  if (!files.length) return null
  // Only photos and videos open full size. Each keeps its place in the message, which is how it is fetched to save.
  const media = files.map((file, place) => ({ file, place, kind: fileKind(file, message.message_type) })).filter((item) => item.kind !== 'file')
  const from = message.sender_name || 'this conversation'
  return (
    <MediaGrid count={files.length}>
      {files.map((file, index) => {
        const kind = fileKind(file, message.message_type)
        // The link is renewed every hour, so it can't be the key.
        const key = `${message.id}-${index}`
        return kind === 'file'
          ? <a key={key} href={file.url} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', overflowWrap: 'anywhere' }}>{file.name}</a>
          : <MediaTile key={key} kind={kind} src={file.url} label={`${file.name} from ${from}`} onOpen={() => setOpenIndex(media.findIndex((item) => item.place === index))} />
      })}
      {openIndex !== null && media[openIndex] ? (
        <MediaViewer message={message} media={media} index={openIndex} onIndex={setOpenIndex} onClose={() => setOpenIndex(null)} />
      ) : null}
    </MediaGrid>
  )
}

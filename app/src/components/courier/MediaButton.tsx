import { useRef } from 'react'
import { IconButton, MediaIcon } from '@ryozan/ui'
import { MEDIA_ACCEPT } from '../../lib/courierMedia'
import type { MediaPicker } from '../../lib/useMediaPicker'

/** The composer's photo button. On a phone it offers the photo library and the camera. */
export function MediaButton({ picker, disabled }: { picker: MediaPicker; disabled?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={MEDIA_ACCEPT}
        multiple
        hidden
        aria-label="Choose photos or videos"
        onChange={(event) => {
          picker.add(Array.from(event.target.files ?? []))
          // Lets the same photo be picked again after it was taken out.
          event.target.value = ''
        }}
      />
      <IconButton label="Add photos or videos" shape="pill" disabled={disabled} onClick={() => inputRef.current?.click()}>
        <MediaIcon name="camera" size={20} />
      </IconButton>
    </>
  )
}

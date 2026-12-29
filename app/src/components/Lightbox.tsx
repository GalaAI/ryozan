/**
 * Lightbox: Full-screen photo enlargement overlay.
 *
 * Usage:
 *   <Lightbox images={[...]} startIndex={0} onClose={() => setOpen(false)} />
 *
 * Features:
 *   - Keyboard nav (← → Esc)
 *   - Click outside to close
 *   - Prev / next arrows
 *   - Caption / counter
 *   - Renders via React portal above all other content
 */

import { useEffect, useCallback, useState } from 'react'
import { createPortal } from 'react-dom'

export interface LightboxImage {
  src: string
  alt: string
  referrerPolicy?: 'no-referrer'
}

interface LightboxProps {
  images: LightboxImage[]
  currentIndex: number
  onClose: () => void
  onNext: () => void
  onPrev: () => void
  /** Show a download button. Off by default so public galleries stay view-only. */
  downloadable?: boolean
}

function filenameFor(src: string, alt: string, type?: string) {
  let base = ''
  try {
    base = decodeURIComponent(new URL(src, window.location.href).pathname.split('/').pop() || '')
  } catch { /* data: or malformed URL */ }
  if (!base || !/\.[a-z0-9]{2,5}$/i.test(base)) {
    const ext = (type?.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/\+.*$/, '')
    base = `${(alt || 'image').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'image'}.${ext}`
  }
  return base
}

async function downloadImage(image: LightboxImage) {
  try {
    const res = await fetch(image.src, { mode: 'cors', referrerPolicy: image.referrerPolicy })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filenameFor(image.src, image.alt, blob.type)
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  } catch {
    // Cross-origin host without CORS: open the original so it can be saved from the browser.
    window.open(image.src, '_blank', 'noopener,noreferrer')
  }
}

export default function Lightbox({ images, currentIndex, onClose, onNext, onPrev, downloadable = false }: LightboxProps) {
  const image = images[currentIndex]
  const total = images.length
  const [downloading, setDownloading] = useState(false)

  const handleDownload = async (e: { stopPropagation(): void }) => {
    e.stopPropagation()
    if (downloading) return
    setDownloading(true)
    try { await downloadImage(image) } finally { setDownloading(false) }
  }

  const handleKey = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
    if (e.key === 'ArrowRight') onNext()
    if (e.key === 'ArrowLeft') onPrev()
  }, [onClose, onNext, onPrev])

  useEffect(() => {
    document.addEventListener('keydown', handleKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', handleKey)
      document.body.style.overflow = ''
    }
  }, [handleKey])

  return createPortal(
    <div className="lightbox-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="Photo viewer">
      {/* Close */}
      <button className="lightbox-close" onClick={onClose} aria-label="Close">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>

      {/* Download */}
      {downloadable && (
        <button
          className="lightbox-download"
          onClick={handleDownload}
          disabled={downloading}
          aria-label="Download image"
          title="Download"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v12" /><polyline points="7 10 12 15 17 10" /><path d="M5 21h14" />
          </svg>
        </button>
      )}

      {/* Prev */}
      {total > 1 && (
        <button className="lightbox-arrow lightbox-arrow--prev" onClick={e => { e.stopPropagation(); onPrev() }} aria-label="Previous photo">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
      )}

      {/* Image */}
      <div className="lightbox-img-wrap" onClick={e => e.stopPropagation()}>
        <img
          key={image.src}
          src={image.src}
          alt={image.alt}
          referrerPolicy={image.referrerPolicy}
          className="lightbox-img"
        />
        {total > 1 && (
          <p className="lightbox-counter">{currentIndex + 1} / {total}</p>
        )}
      </div>

      {/* Next */}
      {total > 1 && (
        <button className="lightbox-arrow lightbox-arrow--next" onClick={e => { e.stopPropagation(); onNext() }} aria-label="Next photo">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      )}
    </div>,
    document.body
  )
}

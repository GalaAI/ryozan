import { useEffect, useState } from 'react'
import { quotes, type Booking, type CollectorDepositOffer } from './api'

export function useCollectorHomeOffer(booking?: Booking) {
  const id = booking?.id
  const revision = booking?.updated_at
  const thread = booking?.status.toLowerCase() === 'quoted' ? booking.conversation_id : null
  const [result, setResult] = useState<{ id: string; thread: string; revision?: string; offer: CollectorDepositOffer }>()
  useEffect(() => {
    if (!id || !thread) return
    let current = true
    quotes.collectorDeposit(thread, id).then(
      offer => { if (current) setResult({ id, thread, revision, offer }) },
      () => {},
    )
    return () => { current = false }
  }, [id, revision, thread])
  return thread && result && result.id === id && result.thread === thread && result.revision === revision ? result.offer : undefined
}

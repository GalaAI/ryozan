/**
 * First screen of the iPhone app: which studio is this?
 *
 * One app serves every Ryozan studio, and each studio runs its own server. The
 * person types the shop code or address their studio gave them, sees the
 * studio's own name, and only then continues to sign in.
 */
import { useState, type FormEvent } from 'react'
import { Button, PageTitle, Panel, SectionLabel, TextField } from '@ryozan/ui'
import type { SavedStudio } from './bridge'
import { parseStudioAddress, studioHost } from './studio-address'

export type LookUpStudio = (origin: string) => Promise<SavedStudio>

interface StudioPickerProps {
  recentStudios: SavedStudio[]
  /** A studio from an opened link, waiting for the person's confirmation. */
  suggested?: SavedStudio | null
  lookUp: LookUpStudio
  onChoose: (studio: SavedStudio) => void
}

export default function StudioPicker({ recentStudios, suggested = null, lookUp, onChoose }: StudioPickerProps) {
  const [address, setAddress] = useState('')
  const [found, setFound] = useState<SavedStudio | null>(suggested)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const find = async (event: FormEvent) => {
    event.preventDefault()
    const origin = parseStudioAddress(address)
    if (!origin) {
      setError('That doesn’t look like a shop code or web address. Ask your studio for the one they use.')
      return
    }
    setBusy(true)
    setError('')
    try {
      setFound(await lookUp(origin))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We couldn’t reach that studio. Check the code and your connection.')
    } finally {
      setBusy(false)
    }
  }

  if (found) {
    return (
      <main className="native-screen">
        <div className="native-stack">
          <img className="native-mark" src="/assets/brand/ryozan-mark.svg" alt="" />
          <PageTitle meta={studioHost(found.origin)}>{found.name}</PageTitle>
          <p className="native-copy">Is this your studio? You’ll sign in with the account you have there.</p>
          <Button variant="primary" size="lg" fullWidth onClick={() => onChoose(found)}>Continue</Button>
          <Button variant="ghost" fullWidth onClick={() => setFound(null)}>Pick another studio</Button>
        </div>
      </main>
    )
  }

  return (
    <main className="native-screen">
      <div className="native-stack">
        <img className="native-mark" src="/assets/brand/ryozan-mark.svg" alt="" />
        <PageTitle>Find your studio</PageTitle>
        <form onSubmit={find}>
          <TextField
            label="Shop code or web address"
            hint="Your studio gives you this."
            value={address}
            onChange={(event) => { setAddress(event.target.value); setError('') }}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            enterKeyHint="go"
            aria-invalid={error ? true : undefined}
          />
          {error ? <p className="native-error" role="alert">{error}</p> : null}
          <Button type="submit" variant="primary" size="lg" fullWidth disabled={busy || !address.trim()}>
            {busy ? 'Looking…' : 'Find studio'}
          </Button>
        </form>
        {recentStudios.length > 0 ? (
          <Panel surface="flat" className="native-card">
            <SectionLabel>Recent studios</SectionLabel>
            {recentStudios.map((studio) => (
              <Button key={studio.origin} variant="outline" fullWidth onClick={() => onChoose(studio)}>{studio.name}</Button>
            ))}
          </Panel>
        ) : null}
      </div>
    </main>
  )
}

/**
 * App and privacy: what this phone does, what the AI helpers may read, how to
 * report something, and how to delete the account. Route /dashboard/app-settings.
 *
 * Web and iPhone share it. The phone-only parts show when the app's own shell
 * answers (src/native/bridge.ts).
 */
import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, Checkbox, Chip, ChipGroup, PageTitle, Panel, SectionLabel, TextArea, TextField } from '@ryozan/ui'
import PushOptIn from '../../components/PushOptIn'
import { useToast } from '../../components/Toast'
import { users, type AccountDeletionTerms, type ReportSubject } from '../../lib/api'
import { isNativeApp } from '../../lib/app-origin'
import { readAiConsent, saveAiConsent, subscribeAiConsent } from '../../native/ai-consent'
import { shell, type LockKind, type ShellState } from '../../native/bridge'
import { leaveStudio } from '../../native/SwitchStudio'
import { useAuthStore } from '../../stores/auth'
import '../../native/native.css'

const LOCK_NAMES: Record<LockKind, string> = {
  faceID: 'Face ID',
  touchID: 'Touch ID',
  passcode: 'your passcode',
  none: 'your passcode',
}

const REPORT_SUBJECTS: Array<{ id: ReportSubject; label: string }> = [
  { id: 'message', label: 'A message' },
  { id: 'person', label: 'A person' },
  { id: 'photo', label: 'A photo' },
  { id: 'ai_answer', label: 'An AI answer' },
  { id: 'other', label: 'Something else' },
]

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

function PhoneSection() {
  const toast = useToast()
  const [state, setState] = useState<ShellState | null>(null)
  useEffect(() => { void shell.state().then(setState).catch(() => undefined) }, [])
  if (!state) return null

  const setLock = async (enabled: boolean) => {
    try {
      const { lockEnabled } = await shell.setLock(enabled)
      setState({ ...state, lockEnabled })
    } catch (err) {
      toast.error(errorText(err, 'The lock didn’t change.'))
    }
  }

  return (
    <>
      <Panel className="native-card">
        <SectionLabel>This phone</SectionLabel>
        <Checkbox
          label={`Ask for ${LOCK_NAMES[state.lockKind]} to open the app`}
          hint={state.lockKind === 'none' ? 'Set a passcode in your iPhone’s Settings first.' : 'Keeps client details private if someone picks up your phone.'}
          checked={state.lockEnabled}
          disabled={state.lockKind === 'none'}
          onChange={(event) => void setLock(event.target.checked)}
        />
        {state.studio ? (
          <>
            <p className="native-copy">You’re using {state.studio.name}.</p>
            {import.meta.env.VITE_NATIVE_STUDIO_URL ? null : (
              <Button variant="outline" onClick={() => void leaveStudio()}>Sign out and change studio</Button>
            )}
          </>
        ) : null}
      </Panel>
      <PushOptIn />
    </>
  )
}

function AiSection() {
  const consent = useSyncExternalStore(subscribeAiConsent, readAiConsent)
  return (
    <Panel className="native-card">
      <SectionLabel>AI helpers</SectionLabel>
      <Checkbox
        label="Allow the AI helpers"
        hint="Sends what you write to them, photos you add, your name and the bookings they need to the AI company this studio uses."
        checked={consent === 'granted'}
        onChange={(event) => saveAiConsent(event.target.checked)}
      />
    </Panel>
  )
}

function ReportSection() {
  const toast = useToast()
  const [subject, setSubject] = useState<ReportSubject>('message')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)

  const send = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    try {
      await users.report({ subject, details: details.trim() })
      setDetails('')
      toast.success('Sent. The studio’s owners can see your report.')
    } catch (err) {
      toast.error(errorText(err, 'Your report didn’t send. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel className="native-card">
      <SectionLabel>Report a problem</SectionLabel>
      <p className="native-copy">Something rude, unsafe or wrong? It goes straight to the studio’s owners.</p>
      <form className="native-card-form" onSubmit={send}>
        <ChipGroup>
          {REPORT_SUBJECTS.map(({ id, label }) => (
            <Chip key={id} selected={subject === id} onClick={() => setSubject(id)}>{label}</Chip>
          ))}
        </ChipGroup>
        <TextArea label="What happened" value={details} maxLength={2000} rows={3} onChange={(event) => setDetails(event.target.value)} />
        <Button type="submit" variant="outline" disabled={busy || details.trim().length < 3}>{busy ? 'Sending…' : 'Send report'}</Button>
      </form>
    </Panel>
  )
}

function DeleteAccountSection() {
  const navigate = useNavigate()
  const toast = useToast()
  const logout = useAuthStore((s) => s.logout)
  const [terms, setTerms] = useState<AccountDeletionTerms | null>(null)
  const [password, setPassword] = useState('')
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const open = async () => {
    setBusy(true)
    setError('')
    try {
      setTerms(await users.deletionTerms())
    } catch (err) {
      setError(errorText(err, 'We couldn’t check your account. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await users.deleteAccount(password)
      logout()
      toast.success('Your account is deleted.')
      navigate('/portal', { replace: true })
    } catch (err) {
      setError(errorText(err, 'Your account wasn’t deleted. Try again.'))
      setBusy(false)
    }
  }

  return (
    <Panel className="native-card">
      <SectionLabel>Delete my account</SectionLabel>
      {!terms ? (
        <>
          <p className="native-copy">Removes your details from this studio for good.</p>
          <Button variant="danger" disabled={busy} onClick={() => void open()}>{busy ? 'Checking…' : 'Delete my account'}</Button>
        </>
      ) : terms.can_delete ? (
        <form className="native-card-form" onSubmit={remove}>
          <p className="native-copy">
            Your name, contact details, photos, saved connections and the messages you wrote are removed right away.
            Nobody can bring them back.
          </p>
          <p className="native-copy">The studio has to keep:</p>
          <ul className="native-list">{terms.kept_records.map((record) => <li key={record}>{record}</li>)}</ul>
          {terms.needs_password ? (
            <TextField label="Your password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          ) : null}
          <Checkbox label="I understand this can’t be undone" checked={sure} onChange={(event) => setSure(event.target.checked)} />
          <Button type="submit" variant="danger" disabled={busy || !sure || (terms.needs_password && !password)}>
            {busy ? 'Deleting…' : 'Delete for good'}
          </Button>
          <Button variant="ghost" onClick={() => setTerms(null)}>Keep my account</Button>
        </form>
      ) : (
        <p className="native-copy">{terms.blocked_reason}</p>
      )}
      {error ? <p className="native-error" role="alert">{error}</p> : null}
    </Panel>
  )
}

export default function AppSettingsPage() {
  const navigate = useNavigate()
  const native = isNativeApp()
  return (
    <div className="app-settings">
      <PageTitle action={<Button variant="ghost" size="sm" onClick={() => navigate('/dashboard')}>Done</Button>}>App and privacy</PageTitle>
      {native ? <><PhoneSection /><AiSection /></> : null}
      <ReportSection />
      <Panel className="native-card">
        <SectionLabel>Privacy</SectionLabel>
        <Link to="/privacy">Read the privacy policy</Link>
        <Link to="/terms">Read the terms</Link>
      </Panel>
      <DeleteAccountSection />
    </div>
  )
}

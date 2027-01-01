import { useEffect, useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { TeamRoleSelect } from '../components/RoleBadge'
import { Field } from '../components/ui'
import { useAuth, useMe } from '../lib/auth'
import { signInReturn, signInWithGoogle, supabase } from '../lib/supabase'
import type { TeamRole } from '../lib/types'
import { PublicShell } from './Home'

const GoogleMark = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
)

/** Registration and login are the same step: Google creates the account the first time. */
export function Join() {
  const { session } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(signInReturn.error)
  useEffect(() => {
    signInReturn.error = null
    // Going back from Google can restore this page exactly as it was left, with its button disabled.
    const back = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false) }
    window.addEventListener('pageshow', back)
    return () => window.removeEventListener('pageshow', back)
  }, [])
  if (session) return <Navigate to="/app" replace />
  const google = async () => {
    setBusy(true); setError(null)
    const text = await signInWithGoogle()
    if (text) { setError(text); setBusy(false) }
  }
  return (
    <PublicShell><main className="auth"><div className="card form">
      <h1>Join the workspace</h1>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <button type="button" className="btn primary big" disabled={busy} onClick={() => void google()}><GoogleMark />{busy ? 'Please wait…' : 'Continue with Google'}</button>
      <small>New and returning members use the same button. An admin approves new members before they can open the workspace.</small>
    </div></main></PublicShell>
  )
}

/** Shown after Google sign-in until the member has a team role. The database lets them set it only once. */
export function ChooseProfile() {
  const me = useMe()
  const { reload } = useAuth()
  const [name, setName] = useState(me.full_name)
  const [teamRole, setTeamRole] = useState<TeamRole | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const full_name = name.trim()
    if (!full_name) return setError('Enter your name.')
    setBusy(true); setError('')
    const { error } = await supabase.from('profiles').update({ full_name, team_role: teamRole }).eq('id', me.id)
    if (error) setError(error.message)
    else await reload()
    setBusy(false)
  }
  return (
    <PublicShell><main className="auth"><form className="card form" onSubmit={submit}>
      <h1>Set up your profile</h1>
      <Field label="Name"><input required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Team role"><TeamRoleSelect required none="Select your role" value={teamRole} onChange={setTeamRole} /></Field>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <button className="btn primary big" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button>
      <button type="button" className="link" onClick={() => void supabase.auth.signOut()}>Log out</button>
    </form></main></PublicShell>
  )
}

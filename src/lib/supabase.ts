import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configured = Boolean(url && key && !url.includes('YOUR-PROJECT'))

/** Why Supabase sent someone back without signing them in. Read before the client starts, because the address is cleaned afterwards. */
export const signInReturn = { error: readReturn() }
function readReturn() {
  if (!/^\/(app|join)\/?$/.test(location.pathname)) return null
  const q = new URLSearchParams(location.hash.slice(1)), s = new URLSearchParams(location.search)
  const get = (k: string) => q.get(k) ?? s.get(k)
  if (!get('error')) return null
  return get('error') === 'access_denied' && !get('error_code') ? 'Sign-in was cancelled.' : get('error_description') ?? 'Sign-in did not finish. Try again.'
}

export const supabase = createClient(configured ? url! : 'http://localhost', configured ? key! : 'unset')

/** Returns a message if Google sign-in could not start. Otherwise the browser leaves for Google and comes back to /app. */
export async function signInWithGoogle(): Promise<string | null> {
  const on = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key! } }).then((r) => r.json()).then((s) => Boolean(s.external?.google)).catch(() => null)
  if (on === null) return 'Could not reach the sign-in service. Check your connection and try again.'
  if (!on) return 'Google sign-in is not turned on yet. Ask an admin to finish the setup.'
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/app`, queryParams: { prompt: 'select_account' } } })
  return error?.message ?? null
}

/** A profile created by Google sign-in starts with Google's picture address. Every other picture is a file in storage. */
export const isRemotePicture = (path: string) => path.startsWith('https://')
export const avatarUrl = (path: string | null) =>
  path && isRemotePicture(path) ? path : path ? supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl : null

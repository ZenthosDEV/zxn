import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import type { Profile } from './types'

interface AuthState { session: Session | null; profile: Profile | null; loading: boolean; error: string | null; reload: () => Promise<void> }
const Ctx = createContext<AuthState>(null!)
export const useAuth = () => useContext(Ctx)
/** For screens inside the workspace, where the guard guarantees a profile. */
export const useMe = () => useContext(Ctx).profile!

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const uid = session?.user.id

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'INITIAL_SESSION' && !s) setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const reload = useCallback(async () => {
    if (!uid) return
    const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle()
    if (error) setError(error.message)
    else if (!data) setError('This account has no workspace profile. Ask an admin for help.')
    else { setProfile(data as Profile); setError(null) }
    setLoading(false)
  }, [uid])

  useEffect(() => {
    if (!uid) { setProfile(null); setError(null); return }
    setLoading(true)
    void reload()
    const ch = supabase.channel(`me-${uid}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${uid}` }, () => void reload())
      // Also catches an access change made before the channel opened or while it was disconnected.
      .subscribe((status) => { if (status === 'SUBSCRIBED') void reload() })
    const back = () => { if (document.visibilityState === 'visible') void reload() }
    document.addEventListener('visibilitychange', back); window.addEventListener('online', back)
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener('online', back); void supabase.removeChannel(ch) }
  }, [uid, reload])

  return <Ctx.Provider value={{ session, profile: profile?.id === uid ? profile : null, loading, error, reload }}>{children}</Ctx.Provider>
}

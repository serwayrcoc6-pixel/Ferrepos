import { useEffect, useState } from 'react'
import { getSupabase } from '../lib/supabase'

export function useCloudSession() {
  const supabase = getSupabase()
  const [email, setEmail] = useState<string | null>(null)
  const [ready, setReady] = useState(() => !supabase)

  useEffect(() => {
    if (!supabase) return
    let active = true
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setEmail(data.session?.user.email ?? (data.session ? 'sesión activa' : null))
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setEmail(session?.user.email ?? (session ? 'sesión activa' : null))
      setReady(true)
    })
    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [supabase])

  return { email, ready, connected: Boolean(email) }
}

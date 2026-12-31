import { getSupabase, isSupabaseConfigured } from './supabase'

export async function getCloudEmail(): Promise<string | null> {
  const supabase = getSupabase()
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session?.user.email ?? (data.session ? 'sesión activa' : null)
}

export async function hasCloudSession(): Promise<boolean> {
  const supabase = getSupabase()
  if (!supabase) return false
  const { data } = await supabase.auth.getSession()
  return Boolean(data.session)
}

export async function signInCloud(email: string, password: string): Promise<string> {
  if (!isSupabaseConfigured()) {
    throw new Error('Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para conectar la nube.')
  }
  const supabase = getSupabase()
  if (!supabase) throw new Error('Supabase no está configurado.')
  const trimmed = email.trim()
  if (!trimmed || !password) throw new Error('Escribe el correo electrónico y la contraseña.')
  const { data, error } = await supabase.auth.signInWithPassword({ email: trimmed, password })
  if (error) throw new Error(error.message || 'No se pudo conectar a la nube.')
  return data.user?.email || trimmed
}

export async function signOutCloud(): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) return
  const { error } = await supabase.auth.signOut()
  if (error) throw new Error(error.message || 'No se pudo desconectar la nube.')
}

export async function recoverCloudPassword(email: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para recuperar el acceso.')
  }
  const supabase = getSupabase()
  if (!supabase) throw new Error('Supabase no está configurado.')
  const trimmed = email.trim()
  if (!trimmed) throw new Error('Escribe el correo electrónico para recuperar el acceso.')
  const redirectTo = `${window.location.origin}${window.location.pathname}`
  const { error } = await supabase.auth.resetPasswordForEmail(trimmed, { redirectTo })
  if (error) throw new Error(error.message || 'No se pudo enviar el correo de recuperación.')
}

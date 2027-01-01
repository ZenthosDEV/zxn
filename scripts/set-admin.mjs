// Saves ADMIN_EMAIL from .env as the default admin. Run with: npm run set-admin
import { createClient } from '@supabase/supabase-js'

// Sets exitCode instead of calling process.exit(), which can crash Node on Windows while a request's handles are closing.
async function main() {
  const { VITE_SUPABASE_URL: url, SUPABASE_SECRET_KEY: key, ADMIN_EMAIL: email } = process.env
  if (!url || !key || !email) throw new Error('Set VITE_SUPABASE_URL, SUPABASE_SECRET_KEY and ADMIN_EMAIL in .env first.')

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await supabase.rpc('set_default_admin', { admin_email: email })
  // PGRST202: the API cannot see the function.
  if (error?.code === 'PGRST202') throw new Error('set_default_admin was not found. Run supabase/migrations/0010_google_only_default_admin.sql in the SQL Editor of this project, then try again.')
  if (error) throw new Error(error.message)
  console.log(data === 'promoted' ? `${email} is now an admin.` : `Saved. ${email} becomes admin on the first Google sign-in. If it already has an email/password account, sign in with Google once, then run this again.`)
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})

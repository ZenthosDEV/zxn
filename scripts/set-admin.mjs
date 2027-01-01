// Saves ADMIN_EMAIL from .env as the default admin. Run with: npm run set-admin
import { createClient } from '@supabase/supabase-js'

const { VITE_SUPABASE_URL: url, SUPABASE_SECRET_KEY: key, ADMIN_EMAIL: email } = process.env
if (!url || !key || !email) {
  console.error('Set VITE_SUPABASE_URL, SUPABASE_SECRET_KEY and ADMIN_EMAIL in .env first.')
  process.exit(1)
}

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const { data, error } = await supabase.rpc('set_default_admin', { admin_email: email })
if (error) {
  console.error(error.message)
  process.exit(1)
}
console.log(data === 'promoted' ? `${email} is now an admin.` : `Saved. ${email} becomes admin on the first Google sign-in. If it already has an email/password account, sign in with Google once, then run this again.`)

import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { Spinner } from './components/ui'
import { useAuth, useMe } from './lib/auth'
import { DataProvider } from './lib/data'
import { configured, supabase } from './lib/supabase'
import { ChooseProfile, Join } from './pages/Auth'
import { Home, PublicProjects, PublicShell } from './pages/Home'
import { ActivityPage } from './pages/app/Activity'
import { Admin } from './pages/app/Admin'
import { MyWork } from './pages/app/MyWork'
import { Overview } from './pages/app/Overview'
import { ProjectDetail, Projects } from './pages/app/Projects'
import { Reports } from './pages/app/Reports'
import { Requests } from './pages/app/Requests'
import { Stories } from './pages/app/Stories'
import { Team } from './pages/app/Team'

const Message = ({ title, children }: { title: string; children: ReactNode }) => (
  <PublicShell><main className="auth"><div className="card form"><h1>{title}</h1>{children}</div></main></PublicShell>
)

/** UI gate only. The database enforces the same rules through Row Level Security. */
function Workspace() {
  const { session, profile, loading, error } = useAuth()
  const logout = <button className="btn" onClick={() => void supabase.auth.signOut()}>Log out</button>
  if (!loading && !session) return <Navigate to="/join" replace />
  if (!profile) return error ? <Message title="Could not open your account"><p>{error}</p>{logout}</Message> : <Spinner />
  if (profile.status !== 'suspended' && !profile.team_role) return <ChooseProfile />
  if (profile.status === 'pending') return <Message title="Waiting for approval"><p>Your account is ready, {profile.full_name}. This page opens the workspace as soon as an admin approves you.</p>{logout}</Message>
  if (profile.status === 'suspended') return <Message title="No workspace access"><p>An admin has removed access for this account.</p>{logout}</Message>
  return <DataProvider key={profile.id}><Layout /></DataProvider>
}
const AdminOnly = ({ children }: { children: ReactNode }) => (useMe().role === 'admin' ? children : <Navigate to="/app" replace />)

export function App() {
  if (!configured) return <main className="auth"><div className="card form"><h1>Connect Supabase</h1><p>Copy <code>.env.example</code> to <code>.env</code>, add your project URL and publishable key, then restart the dev server. Full steps are in README.md.</p></div></main>
  return (
    <Routes>
      <Route path="/" element={<Home />} /><Route path="/projects" element={<PublicProjects />} />
      <Route path="/join" element={<Join />} />
      <Route path="/app" element={<Workspace />}>
        <Route index element={<Overview />} /><Route path="my-work" element={<MyWork />} />
        <Route path="projects" element={<Projects />} /><Route path="projects/:id" element={<ProjectDetail />} />
        <Route path="activity" element={<ActivityPage />} /><Route path="stories" element={<Stories />} /><Route path="team" element={<Team />} />
        <Route path="work-requests" element={<Requests kind="work" />} /><Route path="change-requests" element={<Requests kind="change" />} />
        <Route path="reports" element={<Reports />} /><Route path="admin/:tab?" element={<AdminOnly><Admin /></AdminOnly>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

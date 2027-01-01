import { Clapperboard, CodeXml, Gamepad2, Megaphone, Palette, Trees, type LucideIcon } from 'lucide-react'
import type { TeamRole } from '../lib/types'

/** Team roles describe what someone does. Workspace access (Admin or Member) is separate. Keys match the database check constraint. */
export const TEAM_ROLES: Record<TeamRole, { name: string; Icon: LucideIcon }> = {
  main_developer: { name: 'Main Developer', Icon: CodeXml },
  game_developer: { name: 'Game Developer', Icon: Gamepad2 },
  animator: { name: 'Animator', Icon: Clapperboard },
  environment_developer: { name: 'Environment Developer', Icon: Trees },
  marketing_manager: { name: 'Marketing Manager', Icon: Megaphone },
  graphic_designer: { name: 'Graphic Designer', Icon: Palette },
}
export const roleName = (r?: TeamRole | null) => (r ? TEAM_ROLES[r].name : '')

export function RoleBadge({ role }: { role?: TeamRole | null }) {
  if (!role) return null
  const { name, Icon } = TEAM_ROLES[role]
  return <span className={`role role-${role}`}><Icon size={12} strokeWidth={2.2} aria-hidden="true" />{name}</span>
}

export const TeamRoleSelect = ({ value, onChange, name, none = 'No team role', required }: { value: TeamRole | null; onChange: (r: TeamRole | null) => void; name?: string; none?: string; required?: boolean }) => (
  <select className={value ? `role-select role-${value}` : 'role-select'} value={value ?? ''} required={required} aria-label={name} onChange={(e) => onChange((e.target.value || null) as TeamRole | null)}>
    <option value="">{none}</option>
    {Object.entries(TEAM_ROLES).map(([k, r]) => <option key={k} value={k}>{r.name}</option>)}
  </select>
)

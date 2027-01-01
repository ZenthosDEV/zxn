export type TaskStatus = 'todo' | 'in_progress' | 'on_hold' | 'review' | 'blocked' | 'completed'
export type Priority = 'low' | 'normal' | 'high' | 'urgent'
export type ReviewStatus = 'pending' | 'approved' | 'changes_requested'
export type RequestStatus = 'open' | 'accepted' | 'in_progress' | 'completed' | 'declined'
export type RequestKind = 'work' | 'change'

export type TeamRole = 'main_developer' | 'game_developer' | 'animator' | 'environment_developer' | 'marketing_manager' | 'graphic_designer'

export interface Profile { id: string; full_name: string; title: string; team_role: TeamRole | null; avatar_path: string | null; role: 'admin' | 'member'; status: 'pending' | 'approved' | 'suspended'; created_at: string }
export interface Presence { user_id: string; last_seen: string }
export interface Project { id: string; name: string; code_name: string; description: string; status: 'active' | 'on_hold' | 'completed'; is_public: boolean; starts_at: string | null; due_date: string | null; created_at: string; completed_at: string | null; archived_at: string | null }
export interface ProjectMember { project_id: string; user_id: string }
export interface Task { id: string; num: number; project_id: string; title: string; description: string; assignee_id: string | null; status: TaskStatus; priority: Priority; due_date: string | null; created_at: string; started_at: string | null; completed_at: string | null }
export interface WorkUpdate { id: string; user_id: string; project_id: string; task_id: string | null; body: string; status: TaskStatus; screenshots: string[]; public_requested: boolean; is_public: boolean; public_hidden: boolean; review_status: ReviewStatus; review_note: string; created_at: string; edited_at: string | null }
export interface Story { id: string; project_id: string; chapter_title: string; version: string; content: string; status: 'draft' | 'published'; created_by: string | null; created_at: string; updated_at: string; published_at: string | null }
export interface WorkRequest { id: string; kind: RequestKind; change_type: 'modification' | 'improvement' | 'bug_fix' | null; project_id: string; title: string; description: string; assignee_id: string | null; priority: Priority; deadline: string | null; status: RequestStatus; related_task_id: string | null; task_id: string | null; created_by: string | null; created_at: string; completed_at: string | null }
export interface RequestResponse { id: string; request_id: string; user_id: string; body: string; created_at: string }
export interface Report { id: string; user_id: string; project_id: string; description: string; completed_work: string; pending_work: string; screenshots: string[]; review_status: ReviewStatus; review_note: string; submitted_at: string }
export interface ReportTask { report_id: string; task_id: string; completed: boolean }
export interface Activity { id: string; project_id: string; user_id: string | null; kind: 'project' | 'task' | 'update' | 'story' | 'request' | 'report'; update_id: string | null; task_id: string | null; summary: string; status: string; created_at: string }
/** One status change, written only by the database. Rows with neither id belong to the project itself. */
export interface StatusEvent { id: number; project_id: string; task_id: string | null; update_id: string | null; user_id: string | null; from_status: string | null; status: string; created_at: string }
export interface Notification { id: string; user_id: string; body: string; link: string; is_read: boolean; created_at: string }
export interface PublicUpdate { id: string; user_id: string; member_name: string; avatar_path: string | null; project_name: string; body: string; status: string; created_at: string }

export interface Tables {
  profiles: Profile[]; presence: Presence[]; projects: Project[]; project_members: ProjectMember[]; tasks: Task[]
  work_updates: WorkUpdate[]; story_entries: Story[]; requests: WorkRequest[]; request_responses: RequestResponse[]
  reports: Report[]; report_tasks: ReportTask[]; activity: Activity[]; notifications: Notification[]; status_events: StatusEvent[]
}

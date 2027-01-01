-- Project and work timelines. Every time below is set by the server.
-- Run once, after 0003_instant_updates.sql. Deletes nothing and keeps every existing value.
begin;

-- Members can now put work on hold.
alter table public.tasks drop constraint tasks_status_check,
  add constraint tasks_status_check check (status in ('todo','in_progress','on_hold','review','blocked','completed')),
  add column started_at timestamptz; -- first time work began; never changes afterwards
alter table public.work_updates drop constraint work_updates_status_check,
  add constraint work_updates_status_check check (status in ('in_progress','on_hold','review','blocked','completed'));
alter table public.projects add column starts_at timestamptz; -- chosen by an admin, separate from due_date
alter table public.activity add column task_id uuid references public.tasks(id) on delete set null;
create index on public.activity(task_id);

-- One row per status change of a project, a task or a work update. A project's own rows have neither id.
create table public.status_events (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  update_id uuid references public.work_updates(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  from_status text,
  status text not null,
  created_at timestamptz not null default now(),
  check (num_nonnulls(task_id, update_id) <= 1)
);
create index on public.status_events(project_id);
create index on public.status_events(task_id);
create index on public.status_events(update_id);
create index on public.status_events(user_id);

-- Everyone approved can read it. Only the triggers below can write it.
revoke all on public.status_events from anon, authenticated;
grant select on public.status_events to authenticated;
alter table public.status_events enable row level security;
create policy read on public.status_events for select to authenticated using ((select public.is_approved()));
alter publication supabase_realtime add table public.status_events;

-- Carry over history that was really recorded. Nothing is guessed: other older items start without history.
insert into public.status_events(project_id, user_id, from_status, status, created_at)
select project_id, user_id, lag(status) over (partition by project_id order by created_at), status, created_at
from public.activity where kind = 'project' order by created_at;
insert into public.status_events(project_id, update_id, user_id, status, created_at)
select project_id, id, user_id, status, created_at from public.work_updates where edited_at is null order by created_at;
update public.tasks t set started_at = u.first
from (select task_id, min(created_at) as first from public.work_updates where status <> 'completed' group by task_id) u
where u.task_id = t.id;

create function public.log_status() returns trigger language plpgsql security definer set search_path = '' as $$
declare was text;
begin
  if tg_op = 'UPDATE' then
    if new.status = old.status then return null; end if;
    was := old.status;
  end if;
  if tg_table_name = 'projects' then
    insert into public.status_events(project_id, user_id, from_status, status) values (new.id, auth.uid(), was, new.status);
  elsif tg_table_name = 'tasks' then
    insert into public.status_events(project_id, task_id, user_id, from_status, status) values (new.project_id, new.id, auth.uid(), was, new.status);
  else
    insert into public.status_events(project_id, update_id, user_id, from_status, status) values (new.project_id, new.id, auth.uid(), was, new.status);
  end if;
  return null;
end $$;
revoke execute on function public.log_status() from public, anon, authenticated;
-- Named to run before the "after_change" triggers, which can change a status again.
create trigger aa_track after insert or update on public.projects for each row execute function public.log_status();
create trigger aa_track after insert or update on public.tasks for each row execute function public.log_status();
create trigger aa_track after insert or update on public.work_updates for each row execute function public.log_status();

create or replace function public.before_project() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> 'completed' then new.completed_at := null;
  elsif tg_op = 'UPDATE' and old.status = 'completed' then new.completed_at := old.completed_at;
  else new.completed_at := now(); end if;
  if new.starts_at > new.completed_at then
    raise exception 'The start time is after the completion time. Change the start time first.';
  end if;
  return new;
end $$;

create or replace function public.before_task() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.project_id <> old.project_id then raise exception 'A task cannot move between projects'; end if;
    -- Direct edits by members may only touch status. Edits made by other triggers run at depth > 1.
    if pg_trigger_depth() = 1 and auth.uid() is not null and not public.is_admin()
       and (new.title, new.description, new.assignee_id, new.priority, new.due_date, new.created_by, new.created_at)
           is distinct from (old.title, old.description, old.assignee_id, old.priority, old.due_date, old.created_by, old.created_at) then
      raise exception 'Members can only update task status';
    end if;
  end if;
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and not exists (select 1 from public.profiles where id = new.assignee_id and status = 'approved') then
    raise exception 'Assignee must be an approved member';
  end if;
  if new.status = 'completed' then
    if tg_op = 'INSERT' or old.status <> 'completed' then new.completed_at := now(); else new.completed_at := old.completed_at; end if;
  else new.completed_at := null; end if;
  new.started_at := case when tg_op = 'UPDATE' then old.started_at end;
  if new.started_at is null and new.status in ('in_progress','review','blocked')
     and (tg_op = 'INSERT' or old.status in ('todo','on_hold','completed')) then
    new.started_at := now();
  end if;
  return new;
end $$;

-- Same as before, except that task activity now links to its task.
create or replace function public.after_task() returns trigger language plpgsql security definer set search_path = '' as $$
declare rs text;
begin
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    insert into public.project_members(project_id, user_id) values (new.project_id, new.assignee_id) on conflict do nothing;
    if pg_trigger_depth() = 1 then
      perform public.notify_user(new.assignee_id, 'Task assigned: ' || new.title, '/app/my-work');
    end if;
  end if;
  if tg_op = 'UPDATE' and new.status <> old.status then
    rs := case new.status when 'completed' then 'completed' when 'todo' then 'accepted' else 'in_progress' end;
    update public.requests set status = rs where task_id = new.id and status <> rs;
  end if;
  -- Changes caused by an update, report or request are already logged by their source.
  if pg_trigger_depth() = 1 then
    if tg_op = 'INSERT' then
      insert into public.activity(project_id, user_id, kind, task_id, summary, status)
      values (new.project_id, auth.uid(), 'task', new.id, 'Created task "' || new.title || '"', new.status);
    elsif new.status <> old.status then
      insert into public.activity(project_id, user_id, kind, task_id, summary, status)
      values (new.project_id, auth.uid(), 'task', new.id, 'Updated task "' || new.title || '"', new.status);
    end if;
  end if;
  return null;
end $$;

commit;

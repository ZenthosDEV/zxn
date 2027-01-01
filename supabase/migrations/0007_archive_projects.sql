-- Completed projects can be archived. Archiving hides a project from the lists and keeps every record.
-- Run once, after 0006_members_only_feed.sql. Changes no existing row.
-- Only admins can archive, restore or delete: the existing "admin_all" policy on projects already enforces it.
begin;

alter table public.projects add column archived_at timestamptz;

create or replace function public.before_project() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> 'completed' then new.completed_at := null;
  elsif tg_op = 'UPDATE' and old.status = 'completed' then new.completed_at := old.completed_at;
  else new.completed_at := now(); end if;
  if new.starts_at > new.completed_at then
    raise exception 'The start time is after the completion time. Change the start time first.';
  end if;

  if tg_op = 'INSERT' then new.archived_at := null;
  elsif old.archived_at is null and new.archived_at is not null then
    if new.status <> 'completed' then raise exception 'Only completed projects can be archived'; end if;
    new.archived_at := now(); -- the server sets the time
  elsif new.archived_at is not null then
    -- Reopening an archived project takes it out of the archive.
    new.archived_at := case when new.status = 'completed' then old.archived_at end;
  end if;
  return new;
end $$;

create function public.log_archive() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.activity(project_id, user_id, kind, summary, status)
  values (new.id, auth.uid(), 'project',
    case when new.archived_at is null then 'Restored project ' else 'Archived project ' end || new.name,
    case when new.archived_at is null then new.status else 'archived' end);
  return null;
end $$;
create trigger log_archive after update on public.projects for each row
  when ((old.archived_at is null) <> (new.archived_at is null)) execute function public.log_archive();

-- Everything else that belongs to a project is removed by its foreign keys. Notifications only hold a link.
create function public.after_project_delete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notifications where link = '/app/projects/' || old.id;
  return null;
end $$;
create trigger after_delete after delete on public.projects for each row execute function public.after_project_delete();
revoke execute on function public.log_archive(), public.after_project_delete() from public, anon, authenticated;

-- Archived projects also leave the public Projects page.
create or replace function public.public_projects() returns table (id uuid, name text, description text, status text, total_tasks bigint, completed_tasks bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.description, p.status, count(t.id), count(t.id) filter (where t.status = 'completed')
  from public.projects p left join public.tasks t on t.project_id = p.id
  where p.is_public and p.archived_at is null group by p.id order by p.created_at desc
$$;

commit;

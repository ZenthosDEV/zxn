-- ZXN Work Management: full schema, security and realtime setup.
-- Run once on a new Supabase project (SQL Editor -> paste -> Run). Requires Postgres 15+.
begin;

-- ───────────────────────── Tables ─────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 1 and 80),
  title text not null default '' check (char_length(title) <= 80),
  avatar_path text,
  role text not null default 'member' check (role in ('admin','member')),
  status text not null default 'pending' check (status in ('pending','approved','suspended')),
  created_at timestamptz not null default now()
);

create table public.presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  code_name text not null check (char_length(code_name) between 1 and 60),
  description text not null default '',
  status text not null default 'active' check (status in ('active','on_hold','completed')),
  is_public boolean not null default false,
  due_date date,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index on public.project_members(user_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  num bigint generated always as identity,
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '',
  assignee_id uuid references public.profiles(id) on delete set null,
  status text not null default 'todo' check (status in ('todo','in_progress','review','blocked','completed')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  due_date date,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (id, project_id)
);
create index on public.tasks(project_id);
create index on public.tasks(assignee_id);

create table public.work_updates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid,
  body text not null check (char_length(body) between 1 and 4000),
  status text not null check (status in ('in_progress','review','blocked','completed')),
  screenshots text[] not null default '{}' check (cardinality(screenshots) <= 6),
  public_requested boolean not null default false,
  is_public boolean not null default false,
  review_status text not null default 'pending' check (review_status in ('pending','approved','changes_requested')),
  review_note text not null default '',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (task_id, project_id) references public.tasks(id, project_id) on delete set null (task_id)
);
create index on public.work_updates(created_at desc);
create index on public.work_updates(project_id);

-- Sanitised copy of approved updates. This is the ONLY table anonymous visitors can read.
create table public.public_feed (
  id uuid primary key references public.work_updates(id) on delete cascade,
  member_name text not null,
  avatar_path text,
  project_name text not null,
  body text not null,
  status text not null,
  created_at timestamptz not null
);
create index on public.public_feed(created_at desc);

create table public.story_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  chapter_title text not null check (char_length(chapter_title) between 1 and 160),
  version text not null default '1.0' check (char_length(version) between 1 and 20),
  content text not null default '',
  status text not null default 'draft' check (status in ('draft','published')),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index on public.story_entries(project_id);

-- Work requests and change requests share one table, split by "kind".
create table public.requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('work','change')),
  change_type text check (change_type in ('modification','improvement','bug_fix')),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '',
  assignee_id uuid references public.profiles(id) on delete set null,
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  deadline date,
  status text not null default 'open' check (status in ('open','accepted','in_progress','completed','declined')),
  related_task_id uuid,
  task_id uuid unique references public.tasks(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check ((kind = 'change') = (change_type is not null)),
  foreign key (related_task_id, project_id) references public.tasks(id, project_id) on delete set null (related_task_id)
);
create index on public.requests(project_id);
create index on public.requests(assignee_id);

create table public.request_responses (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index on public.request_responses(request_id);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  description text not null check (char_length(description) between 1 and 8000),
  completed_work text not null default '',
  pending_work text not null default '',
  screenshots text[] not null default '{}' check (cardinality(screenshots) <= 6),
  review_status text not null default 'pending' check (review_status in ('pending','approved','changes_requested')),
  review_note text not null default '',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  submitted_at timestamptz not null default now(),
  unique (id, project_id)
);

-- Reports only LINK to tasks. Progress is always counted from tasks, so nothing is counted twice.
create table public.report_tasks (
  report_id uuid not null,
  task_id uuid not null,
  project_id uuid not null,
  completed boolean not null,
  primary key (report_id, task_id),
  foreign key (report_id, project_id) references public.reports(id, project_id) on delete cascade,
  foreign key (task_id, project_id) references public.tasks(id, project_id) on delete cascade
);

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  kind text not null,
  update_id uuid references public.work_updates(id) on delete cascade,
  summary text not null,
  status text not null,
  created_at timestamptz not null default now()
);
create index on public.activity(created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  link text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.notifications(user_id, created_at desc);

-- ───────────────────────── Permission helpers ─────────────────────────
create function public.is_approved() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and status = 'approved')
$$;
create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and status = 'approved' and role = 'admin')
$$;
create function public.in_project(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_members where project_id = p and user_id = (select auth.uid()))
$$;
create function public.owns_report(r uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reports where id = r and user_id = (select auth.uid()) and review_status = 'pending')
$$;

-- ───────────────────────── Trigger functions ─────────────────────────
create function public.notify_user(uid uuid, msg text, url text) returns void language sql security definer set search_path = '' as $$
  insert into public.notifications(user_id, body, link)
  select uid, msg, url where uid is not null and uid is distinct from auth.uid()
$$;

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare nm text;
begin
  nm := left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(new.email, 'Member'), '@', 1)), 80);
  insert into public.profiles(id, full_name, title)
  values (new.id, nm, left(coalesce(new.raw_user_meta_data->>'title', ''), 80));
  insert into public.notifications(user_id, body, link)
  select id, nm || ' asked to join the workspace', '/app/admin/members' from public.profiles where role = 'admin' and status = 'approved';
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create function public.guard_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_admin()
     and (new.role, new.status) is distinct from (old.role, old.status) then
    raise exception 'Only an admin can change role or status';
  end if;
  if new.id <> old.id or new.created_at <> old.created_at then raise exception 'Immutable field'; end if;
  if new.avatar_path is distinct from old.avatar_path and new.avatar_path is not null
     and split_part(new.avatar_path, '/', 1) <> new.id::text then
    raise exception 'Invalid avatar path';
  end if;
  if old.role = 'admin' and old.status = 'approved' and (new.role <> 'admin' or new.status <> 'approved') then
    -- Serialise demotions so two at once cannot remove every admin.
    perform pg_advisory_xact_lock(7210001);
    if not exists (select 1 from public.profiles where id <> old.id and role = 'admin' and status = 'approved') then
      raise exception 'The workspace needs at least one admin';
    end if;
  end if;
  return new;
end $$;
create trigger guard before update on public.profiles for each row execute function public.guard_profile();

create function public.after_profile_update() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.full_name <> old.full_name or new.avatar_path is distinct from old.avatar_path then
    update public.public_feed f set member_name = new.full_name, avatar_path = new.avatar_path
    from public.work_updates u where u.id = f.id and u.user_id = new.id;
  end if;
  if new.status = 'approved' and old.status <> 'approved' then
    perform public.notify_user(new.id, 'Your workspace access was approved', '/app');
  end if;
  return null;
end $$;
create trigger after_update after update on public.profiles for each row execute function public.after_profile_update();

create function public.project_public_name(p public.projects) returns text language sql immutable set search_path = '' as $$
  select case when p.is_public then p.name else 'Private project' end
$$;

create function public.before_project() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'completed' then new.completed_at := coalesce(new.completed_at, now());
  else new.completed_at := null; end if;
  return new;
end $$;
create trigger stamp before insert or update on public.projects for each row execute function public.before_project();

create function public.after_project() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activity(project_id, user_id, kind, summary, status)
    values (new.id, auth.uid(), 'project', 'Created project ' || new.name, new.status);
  else
    if new.status <> old.status then
      insert into public.activity(project_id, user_id, kind, summary, status)
      values (new.id, auth.uid(), 'project', 'Changed project status', new.status);
    end if;
    if (new.name, new.is_public) is distinct from (old.name, old.is_public) then
      update public.public_feed f set project_name = public.project_public_name(new)
      from public.work_updates u where u.id = f.id and u.project_id = new.id;
    end if;
  end if;
  return null;
end $$;
create trigger after_change after insert or update on public.projects for each row execute function public.after_project();

create function public.after_project_member() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_user(new.user_id, 'You were added to ' || (select name from public.projects where id = new.project_id), '/app/projects/' || new.project_id);
  else
    -- Leaving a project releases unfinished tasks. Finished ones keep their owner.
    update public.tasks set assignee_id = null
    where project_id = old.project_id and assignee_id = old.user_id and status <> 'completed';
  end if;
  return null;
end $$;
create trigger after_change after insert or delete on public.project_members for each row execute function public.after_project_member();

create function public.before_task() returns trigger language plpgsql security definer set search_path = '' as $$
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
  return new;
end $$;
create trigger guard before insert or update on public.tasks for each row execute function public.before_task();

create function public.after_task() returns trigger language plpgsql security definer set search_path = '' as $$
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
      insert into public.activity(project_id, user_id, kind, summary, status)
      values (new.project_id, auth.uid(), 'task', 'Created task "' || new.title || '"', new.status);
    elsif new.status <> old.status then
      insert into public.activity(project_id, user_id, kind, summary, status)
      values (new.project_id, auth.uid(), 'task', 'Updated task "' || new.title || '"', new.status);
    end if;
  end if;
  return null;
end $$;
create trigger after_change after insert or update on public.tasks for each row execute function public.after_task();

create function public.sync_public_feed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_public then
    insert into public.public_feed(id, member_name, avatar_path, project_name, body, status, created_at)
    select new.id, m.full_name, m.avatar_path, public.project_public_name(p), new.body, new.status, new.created_at
    from public.profiles m, public.projects p where m.id = new.user_id and p.id = new.project_id
    on conflict (id) do update set body = excluded.body, status = excluded.status;
  else
    delete from public.public_feed where id = new.id;
  end if;
  return null;
end $$;
create trigger sync_public after insert or update on public.work_updates for each row execute function public.sync_public_feed();

create function public.before_work_update() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now(); new.review_note := ''; new.reviewed_by := null; new.reviewed_at := null;
    if exists (select 1 from unnest(new.screenshots) s where split_part(s, '/', 1) <> new.user_id::text) then
      raise exception 'Invalid screenshot path';
    end if;
  else
    if (new.user_id, new.project_id, new.body, new.status, new.screenshots, new.created_at)
       is distinct from (old.user_id, old.project_id, old.body, old.status, old.screenshots, old.created_at) then
      raise exception 'Submitted work cannot be rewritten';
    end if;
    if new.review_status <> old.review_status then new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.work_updates for each row execute function public.before_work_update();

create function public.after_work_update() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activity(project_id, user_id, kind, update_id, summary, status)
    values (new.project_id, new.user_id, 'update', new.id, left(new.body, 200), new.status);
    update public.tasks set status = new.status
    where id = new.task_id and status <> new.status and (assignee_id = new.user_id or public.is_admin());
  elsif new.review_status <> old.review_status then
    if new.review_status = 'changes_requested' and new.status = 'completed' then
      update public.tasks set status = 'in_progress' where id = new.task_id and status = 'completed';
    end if;
    if new.review_status <> 'pending' then
      perform public.notify_user(new.user_id, case new.review_status when 'approved' then 'Your work update was approved' else 'Changes requested on your work update' end, '/app/my-work');
    end if;
  end if;
  return null;
end $$;
create trigger after_change after insert or update on public.work_updates for each row execute function public.after_work_update();

create function public.before_story() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if new.status = 'published' then new.published_at := coalesce(new.published_at, now()); end if;
  return new;
end $$;
create trigger stamp before insert or update on public.story_entries for each row execute function public.before_story();

create function public.after_story() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    insert into public.activity(project_id, user_id, kind, summary, status)
    values (new.project_id, auth.uid(), 'story', 'Published story entry "' || new.chapter_title || '" v' || new.version, 'published');
  end if;
  return null;
end $$;
create trigger after_change after insert or update on public.story_entries for each row execute function public.after_story();

create function public.before_request() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.project_id <> old.project_id or new.kind <> old.kind then raise exception 'Project and type are fixed'; end if;
    if pg_trigger_depth() = 1 and auth.uid() is not null and not public.is_admin() then
      if new.status <> old.status and old.assignee_id is distinct from auth.uid() then
        raise exception 'Only the assignee or an admin can change status';
      end if;
      if new.task_id is distinct from old.task_id or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
        raise exception 'Immutable field';
      end if;
      if (new.title, new.description, new.assignee_id, new.priority, new.deadline, new.change_type, new.related_task_id)
         is distinct from (old.title, old.description, old.assignee_id, old.priority, old.deadline, old.change_type, old.related_task_id)
         and not (old.created_by is not distinct from auth.uid() and old.status = 'open') then
        raise exception 'Only the creator can edit an open request';
      end if;
    end if;
    if new.status <> old.status and new.status in ('open','declined') and new.task_id is not null then
      raise exception 'Work on this request has already started';
    end if;
  end if;
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and not exists (select 1 from public.profiles where id = new.assignee_id and status = 'approved') then
    raise exception 'Assignee must be an approved member';
  end if;
  if new.status = 'completed' then
    if tg_op = 'INSERT' or old.status <> 'completed' then new.completed_at := now(); else new.completed_at := old.completed_at; end if;
  else new.completed_at := null; end if;
  return new;
end $$;
create trigger guard before insert or update on public.requests for each row execute function public.before_request();

-- An accepted request becomes exactly one task, so request work counts toward progress once.
create function public.after_request() returns trigger language plpgsql security definer set search_path = '' as $$
declare label text; page text; ts text; tid uuid;
begin
  label := case new.kind when 'work' then 'work request' else 'change request' end;
  page := case new.kind when 'work' then '/app/work-requests' else '/app/change-requests' end;
  ts := case new.status when 'accepted' then 'todo' else new.status end;
  if tg_op = 'INSERT' then
    insert into public.activity(project_id, user_id, kind, summary, status)
    values (new.project_id, auth.uid(), 'request', 'Created ' || label || ' "' || new.title || '"', new.status);
  end if;
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform public.notify_user(new.assignee_id, 'New ' || label || ': ' || new.title, page);
    update public.tasks set assignee_id = new.assignee_id where id = new.task_id and assignee_id is distinct from new.assignee_id;
  end if;
  if tg_op = 'UPDATE' and new.status <> old.status then
    if pg_trigger_depth() = 1 then
      insert into public.activity(project_id, user_id, kind, summary, status)
      values (new.project_id, auth.uid(), 'request', 'Updated ' || label || ' "' || new.title || '"', new.status);
    end if;
    perform public.notify_user(new.created_by, 'Request "' || new.title || '" is now ' || replace(new.status, '_', ' '), page);
    if new.status in ('accepted','in_progress','completed') then
      if new.task_id is null then
        insert into public.tasks(project_id, title, description, assignee_id, status, priority, due_date, created_by)
        values (new.project_id, new.title, new.description, new.assignee_id, ts, new.priority, new.deadline, new.created_by)
        returning id into tid;
        update public.requests set task_id = tid where id = new.id;
      else
        update public.tasks set status = ts where id = new.task_id
          and (case status when 'completed' then 'completed' when 'todo' then 'accepted' else 'in_progress' end) <> new.status;
      end if;
    end if;
  end if;
  return null;
end $$;
create trigger after_change after insert or update on public.requests for each row execute function public.after_request();

create function public.after_response() returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.requests;
begin
  select * into r from public.requests where id = new.request_id;
  perform public.notify_user(case when r.created_by = new.user_id then r.assignee_id else r.created_by end,
    'New response on "' || r.title || '"', case r.kind when 'work' then '/app/work-requests' else '/app/change-requests' end);
  return null;
end $$;
create trigger after_insert after insert on public.request_responses for each row execute function public.after_response();

create function public.before_report() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.submitted_at := now(); new.review_note := ''; new.reviewed_by := null; new.reviewed_at := null;
    if exists (select 1 from unnest(new.screenshots) s where split_part(s, '/', 1) <> new.user_id::text) then
      raise exception 'Invalid screenshot path';
    end if;
  else
    if (new.user_id, new.project_id, new.description, new.completed_work, new.pending_work, new.screenshots, new.submitted_at)
       is distinct from (old.user_id, old.project_id, old.description, old.completed_work, old.pending_work, old.screenshots, old.submitted_at) then
      raise exception 'Submitted reports cannot be rewritten';
    end if;
    if new.review_status <> old.review_status then new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.reports for each row execute function public.before_report();

create function public.after_report() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activity(project_id, user_id, kind, summary, status)
    values (new.project_id, new.user_id, 'report', 'Submitted a work report', 'submitted');
  elsif new.review_status <> old.review_status and new.review_status <> 'pending' then
    perform public.notify_user(new.user_id, case new.review_status when 'approved' then 'Your report was approved' else 'Changes requested on your report' end, '/app/reports');
  end if;
  return null;
end $$;
create trigger after_change after insert or update on public.reports for each row execute function public.after_report();

create function public.after_report_task() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.completed then
    update public.tasks t set status = 'completed' from public.reports r
    where r.id = new.report_id and t.id = new.task_id and t.assignee_id = r.user_id and t.status <> 'completed';
  end if;
  return null;
end $$;
create trigger after_insert after insert on public.report_tasks for each row execute function public.after_report_task();

-- ───────────────────────── RPCs ─────────────────────────
create function public.submit_report(p_project uuid, p_description text, p_completed text, p_pending text,
  p_screenshots text[], p_completed_tasks uuid[], p_pending_tasks uuid[])
returns uuid language plpgsql security invoker set search_path = '' as $$
declare rid uuid;
begin
  insert into public.reports(project_id, description, completed_work, pending_work, screenshots)
  values (p_project, p_description, p_completed, p_pending, p_screenshots) returning id into rid;
  insert into public.report_tasks(report_id, task_id, project_id, completed)
  select rid, t, p_project, true from unnest(p_completed_tasks) t
  union
  select rid, t, p_project, false from unnest(p_pending_tasks) t where t <> all(p_completed_tasks);
  return rid;
end $$;

create function public.heartbeat() returns void language sql security definer set search_path = '' as $$
  insert into public.presence(user_id) select auth.uid() where public.is_approved()
  on conflict (user_id) do update set last_seen = now()
$$;

create function public.member_emails() returns table (id uuid, email text) language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text from auth.users u where public.is_admin()
$$;

-- Public project list: no code names, members or task details.
create function public.public_projects() returns table (id uuid, name text, description text, status text, total_tasks bigint, completed_tasks bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.description, p.status, count(t.id), count(t.id) filter (where t.status = 'completed')
  from public.projects p left join public.tasks t on t.project_id = p.id
  where p.is_public group by p.id order by p.created_at desc
$$;

-- ───────────────────────── Grants ─────────────────────────
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.public_feed to anon;
grant execute on function public.is_approved(), public.is_admin(), public.in_project(uuid), public.owns_report(uuid),
  public.heartbeat(), public.member_emails(), public.submit_report(uuid, text, text, text, text[], uuid[], uuid[]) to authenticated;
grant execute on function public.public_projects() to anon, authenticated;

-- ───────────────────────── Row Level Security ─────────────────────────
alter table public.profiles enable row level security;
alter table public.presence enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.tasks enable row level security;
alter table public.work_updates enable row level security;
alter table public.public_feed enable row level security;
alter table public.story_entries enable row level security;
alter table public.requests enable row level security;
alter table public.request_responses enable row level security;
alter table public.reports enable row level security;
alter table public.report_tasks enable row level security;
alter table public.activity enable row level security;
alter table public.notifications enable row level security;

create policy read on public.profiles for select to authenticated using (id = (select auth.uid()) or (select public.is_approved()));
create policy edit_self on public.profiles for update to authenticated using (id = (select auth.uid()) and status <> 'suspended') with check (id = (select auth.uid()));
create policy edit_admin on public.profiles for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy read on public.presence for select to authenticated using ((select public.is_approved()));

create policy read on public.projects for select to authenticated using ((select public.is_approved()));
create policy admin_all on public.projects for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy read on public.project_members for select to authenticated using ((select public.is_approved()));
create policy admin_all on public.project_members for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy read on public.tasks for select to authenticated using ((select public.is_approved()));
create policy admin_all on public.tasks for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy assignee_update on public.tasks for update to authenticated
  using (assignee_id = (select auth.uid()) and (select public.is_approved())) with check (assignee_id = (select auth.uid()));

create policy read on public.work_updates for select to authenticated using ((select public.is_approved()));
create policy submit on public.work_updates for insert to authenticated with check (
  user_id = (select auth.uid()) and (select public.is_approved())
  and ((select public.is_admin()) or (public.in_project(project_id) and not is_public and review_status = 'pending')));
create policy review on public.work_updates for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy remove on public.work_updates for delete to authenticated using (
  (select public.is_admin()) or (user_id = (select auth.uid()) and (select public.is_approved()) and review_status = 'pending'));

create policy read on public.public_feed for select to anon, authenticated using (true);

create policy read on public.story_entries for select to authenticated using ((select public.is_approved()) and status = 'published');
create policy admin_all on public.story_entries for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy read on public.requests for select to authenticated using ((select public.is_approved()));
create policy create_request on public.requests for insert to authenticated with check (
  created_by = (select auth.uid()) and (select public.is_approved()) and status = 'open' and task_id is null);
create policy edit on public.requests for update to authenticated
  using ((select public.is_approved()) and ((select public.is_admin()) or assignee_id = (select auth.uid()) or created_by = (select auth.uid())))
  with check ((select public.is_approved()));
create policy remove on public.requests for delete to authenticated using (
  (select public.is_admin()) or ((select public.is_approved()) and created_by = (select auth.uid()) and status = 'open'));

create policy read on public.request_responses for select to authenticated using ((select public.is_approved()));
create policy respond on public.request_responses for insert to authenticated with check (user_id = (select auth.uid()) and (select public.is_approved()));
create policy remove on public.request_responses for delete to authenticated using ((select public.is_admin()));

create policy read on public.reports for select to authenticated using ((select public.is_approved()));
create policy submit on public.reports for insert to authenticated with check (
  user_id = (select auth.uid()) and (select public.is_approved()) and review_status = 'pending'
  and ((select public.is_admin()) or public.in_project(project_id)));
create policy review on public.reports for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy remove on public.reports for delete to authenticated using (
  (select public.is_admin()) or (user_id = (select auth.uid()) and (select public.is_approved()) and review_status = 'pending'));
create policy read on public.report_tasks for select to authenticated using ((select public.is_approved()));
create policy link on public.report_tasks for insert to authenticated with check ((select public.is_approved()) and public.owns_report(report_id));

create policy read on public.activity for select to authenticated using ((select public.is_approved()));

create policy own on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy mark on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy clear on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

-- ───────────────────────── Storage ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('screenshots', 'screenshots', false, 5242880, array['image/png','image/jpeg','image/webp','image/gif']),
  ('avatars', 'avatars', true, 2097152, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "zxn read screenshots" on storage.objects for select to authenticated
  using (bucket_id = 'screenshots' and (select public.is_approved()));
create policy "zxn upload own files" on storage.objects for insert to authenticated
  with check (bucket_id in ('screenshots','avatars') and split_part(name, '/', 1) = (select auth.uid())::text and (select public.is_approved()));
create policy "zxn see own files" on storage.objects for select to authenticated
  using (bucket_id in ('screenshots','avatars') and split_part(name, '/', 1) = (select auth.uid())::text);
create policy "zxn delete files" on storage.objects for delete to authenticated
  using (bucket_id in ('screenshots','avatars') and (split_part(name, '/', 1) = (select auth.uid())::text or (select public.is_admin())));

-- ───────────────────────── Realtime ─────────────────────────
alter publication supabase_realtime add table
  public.profiles, public.presence, public.projects, public.project_members, public.tasks, public.work_updates,
  public.public_feed, public.story_entries, public.requests, public.request_responses, public.reports,
  public.report_tasks, public.activity, public.notifications;

commit;

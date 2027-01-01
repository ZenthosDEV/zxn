-- Work updates publish at once, without admin approval, and their authors can edit them.
-- Run once, after 0002_team_roles.sql. Changes no existing update.
begin;

alter table public.work_updates
  add column edited_at timestamptz,
  -- True once an admin takes an update off the Home Page, so its author cannot put it back.
  add column public_hidden boolean not null default false;

create or replace function public.before_work_update() returns trigger language plpgsql security definer set search_path = '' as $$
declare edited boolean; uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    -- The server sets the submission time. The member's own choice decides whether the update is public.
    new.created_at := now(); new.edited_at := null; new.review_note := ''; new.reviewed_by := null; new.reviewed_at := null;
    new.is_public := new.public_requested; new.public_hidden := false;
    if exists (select 1 from unnest(new.screenshots) s where split_part(s, '/', 1) <> new.user_id::text) then
      raise exception 'Invalid screenshot path';
    end if;
    return new;
  end if;

  edited := (new.body, new.status) is distinct from (old.body, old.status);
  if (new.user_id, new.project_id, new.screenshots, new.created_at)
     is distinct from (old.user_id, old.project_id, old.screenshots, old.created_at) then
    raise exception 'The author, project, screenshots and submission time of an update are fixed';
  end if;
  if uid is not null and uid <> old.user_id and (edited or new.public_requested <> old.public_requested) then
    raise exception 'Only the author can edit an update';
  end if;
  if uid is not null and not public.is_admin()
     and (new.task_id, new.is_public, new.public_hidden, new.review_status, new.review_note, new.reviewed_by, new.reviewed_at)
         is distinct from (old.task_id, old.is_public, old.public_hidden, old.review_status, old.review_note, old.reviewed_by, old.reviewed_at) then
    raise exception 'Only an admin can review or moderate updates';
  end if;

  if new.is_public <> old.is_public then -- an admin published it or took it down
    new.public_hidden := not new.is_public;
    new.public_requested := new.public_requested or new.is_public;
  else
    new.public_hidden := old.public_hidden;
    if new.public_requested <> old.public_requested then new.is_public := new.public_requested and not old.public_hidden; end if;
  end if;

  if new.review_status <> old.review_status then new.reviewed_by := uid; new.reviewed_at := now(); end if;
  new.edited_at := old.edited_at;
  if edited then
    new.edited_at := now();
    new.review_status := 'pending'; -- an earlier review was about the earlier text
  end if;
  return new;
end $$;

create or replace function public.after_work_update() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activity(project_id, user_id, kind, update_id, summary, status)
    values (new.project_id, new.user_id, 'update', new.id, left(new.body, 200), new.status);
    update public.tasks set status = new.status
    where id = new.task_id and status <> new.status and (assignee_id = new.user_id or public.is_admin());
  elsif (new.body, new.status) is distinct from (old.body, old.status) then
    update public.activity set summary = left(new.body, 200), status = new.status where update_id = new.id;
    -- Only the newest update on a task may move it, so correcting an old one cannot undo later work.
    if new.status <> old.status and not exists (select 1 from public.work_updates where task_id = new.task_id and created_at > new.created_at) then
      update public.tasks set status = new.status
      where id = new.task_id and status <> new.status and (assignee_id = new.user_id or public.is_admin());
    end if;
    if old.review_status = 'changes_requested' then
      perform public.notify_user(new.reviewed_by, (select full_name from public.profiles where id = new.user_id) || ' revised a work update', '/app/admin/submissions');
    end if;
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

-- Row checks run after the trigger above, so is_public always equals the member's choice here.
alter policy submit on public.work_updates with check (
  user_id = (select auth.uid()) and is_public = public_requested and review_status = 'pending'
  and ((select public.is_admin()) or ((select public.is_approved()) and public.in_project(project_id))));
create policy edit_own on public.work_updates for update to authenticated
  using (user_id = (select auth.uid()) and (select public.is_approved())) with check (user_id = (select auth.uid()));

commit;

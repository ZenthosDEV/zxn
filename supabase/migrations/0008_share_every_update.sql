-- Every new work update is shared on the Home Page, whatever the app sends.
-- Run once, after 0007_archive_projects.sql. Changes no existing update.
begin;

create or replace function public.before_work_update() returns trigger language plpgsql security definer set search_path = '' as $$
declare edited boolean; uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    -- The server sets the submission time and shares every new update on the Home Page.
    new.created_at := now(); new.edited_at := null; new.review_note := ''; new.reviewed_by := null; new.reviewed_at := null;
    new.public_requested := true; new.is_public := true; new.public_hidden := false;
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

commit;

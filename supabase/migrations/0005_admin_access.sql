-- Closes two gaps in the access rules. Access is still decided only by profiles.role and profiles.status.
-- Run once, after 0004_timelines.sql. Changes no existing row.
begin;

create or replace function public.guard_profile() returns trigger language plpgsql security definer set search_path = '' as $$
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
  -- Making someone an admin also approves them if they were still waiting. Suspended people stay suspended.
  if new.role = 'admin' and old.role <> 'admin' and old.status = 'pending' and new.status = 'pending' then
    new.status := 'approved';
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

-- Deleting the last active admin, or their sign-in account, is refused as well.
create function public.guard_last_admin() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(7210001);
  if not exists (select 1 from public.profiles where id <> old.id and role = 'admin' and status = 'approved') then
    raise exception 'The workspace needs at least one admin';
  end if;
  return old;
end $$;
revoke execute on function public.guard_last_admin() from public, anon, authenticated;
create trigger guard_last_admin before delete on public.profiles for each row
  when (old.role = 'admin' and old.status = 'approved') execute function public.guard_last_admin();

-- Profiles are created by the signup trigger only, so the app never needs these. Row Level Security already refused them.
revoke insert, delete on public.profiles from authenticated;

commit;

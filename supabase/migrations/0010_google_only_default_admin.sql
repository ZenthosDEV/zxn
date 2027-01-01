-- Google is the only sign-in. Makes one configured Google address an admin, and lets members choose their own role once.
-- Run once, after 0009_google_sign_in.sql. Removes no data.
begin;

-- At most one row, written by set_default_admin. The app's roles cannot read or change it.
create table public.default_admin (
  only_row boolean primary key default true check (only_row),
  email text not null check (email = lower(email))
);
alter table public.default_admin enable row level security;
revoke all on public.default_admin from anon, authenticated;

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}');
  nm text; tr text := meta->>'team_role'; pic text := coalesce(meta->>'avatar_url', meta->>'picture');
  -- raw_app_meta_data is set by Supabase, not by the person signing in.
  boss boolean := coalesce(new.raw_app_meta_data->>'provider' = 'google', false)
    and exists (select 1 from public.default_admin where email = lower(new.email));
begin
  nm := left(coalesce(nullif(trim(meta->>'full_name'), ''), nullif(trim(meta->>'name'), ''), split_part(coalesce(new.email, 'Member'), '@', 1)), 80);
  if tr not in ('main_developer','game_developer','animator','environment_developer','marketing_manager','graphic_designer') then tr := null; end if;
  if length(pic) > 1000 or pic !~ '^https://lh[0-9]+\.googleusercontent\.com/[A-Za-z0-9_/=.-]+$' then pic := null; end if;
  insert into public.profiles(id, full_name, title, team_role, avatar_path, role, status)
  values (new.id, nm, left(coalesce(meta->>'title', ''), 80), tr, regexp_replace(pic, '=s[0-9]+-c$', '=s256-c'),
    case when boss then 'admin' else 'member' end, case when boss then 'approved' else 'pending' end)
  on conflict (id) do nothing;
  if not found or boss then return new; end if;
  insert into public.notifications(user_id, body, link)
  select id, nm || ' asked to join the workspace', '/app/admin/members' from public.profiles where role = 'admin' and status = 'approved';
  return new;
end $$;

-- Members may fill in an empty team role on their own profile. Changing it later still needs an admin.
create or replace function public.guard_team_role() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_admin() and not (new.id = auth.uid() and old.team_role is null) then
    raise exception 'Only an admin can change team roles';
  end if;
  return new;
end $$;

-- Called by scripts/set-admin.mjs with the secret key. Also promotes that person if they already signed in with Google.
create function public.set_default_admin(admin_email text) returns text language plpgsql security definer set search_path = '' as $$
declare target text := lower(trim(admin_email));
begin
  if coalesce(target, '') !~ '^[^@[:space:]]+@[^@[:space:]]+$' then raise exception 'A valid email address is required'; end if;
  insert into public.default_admin(email) values (target) on conflict (only_row) do update set email = excluded.email;
  update public.profiles p set role = 'admin', status = 'approved' from auth.users u
  where u.id = p.id and lower(u.email) = target and u.raw_app_meta_data->'providers' ? 'google';
  return case when found then 'promoted' else 'saved' end;
end $$;
revoke execute on function public.set_default_admin(text) from public, anon, authenticated;
grant execute on function public.set_default_admin(text) to service_role;

commit;

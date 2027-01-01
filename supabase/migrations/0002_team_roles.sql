-- Predefined team roles. They describe what someone does and grant no permissions:
-- workspace access is still decided only by profiles.role and profiles.status.
-- Run once, after 0001_init.sql. Adds to the schema; removes no data.
begin;

alter table public.profiles add column team_role text
  constraint profiles_team_role_check check (team_role in
    ('main_developer','game_developer','animator','environment_developer','marketing_manager','graphic_designer'));

-- Carry over old free-text titles that already name one of the roles. The old "title" column is kept but no longer edited.
update public.profiles set team_role = replace(lower(trim(title)), ' ', '_')
where replace(lower(trim(title)), ' ', '_') in
  ('main_developer','game_developer','animator','environment_developer','marketing_manager','graphic_designer');

-- People pick a role when they register, and an admin confirms or changes it. Unknown values are ignored.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare nm text; tr text := new.raw_user_meta_data->>'team_role';
begin
  nm := left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(new.email, 'Member'), '@', 1)), 80);
  if tr not in ('main_developer','game_developer','animator','environment_developer','marketing_manager','graphic_designer') then tr := null; end if;
  insert into public.profiles(id, full_name, title, team_role)
  values (new.id, nm, left(coalesce(new.raw_user_meta_data->>'title', ''), 80), tr);
  insert into public.notifications(user_id, body, link)
  select id, nm || ' asked to join the workspace', '/app/admin/members' from public.profiles where role = 'admin' and status = 'approved';
  return new;
end $$;

-- Separate from guard_profile so the access rules stay exactly as they were.
create function public.guard_team_role() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Only an admin can change team roles'; end if;
  return new;
end $$;
revoke execute on function public.guard_team_role() from public, anon, authenticated;
create trigger guard_team_role before update on public.profiles for each row
  when (new.team_role is distinct from old.team_role) execute function public.guard_team_role();

commit;

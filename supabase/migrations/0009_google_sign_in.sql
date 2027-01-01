-- Lets a first Google sign-in create the same kind of profile as an email sign-up: a Team Member waiting for approval.
-- Run once, after 0008_share_every_update.sql. Changes no existing row.
begin;

-- Runs only when a new sign-in account is created. Google sign-in with an address that already has an account
-- uses that account, so its profile, role and approval are never touched here.
-- Role and status always come from the column defaults, never from what the sign-in sends.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}');
  nm text; tr text := meta->>'team_role'; pic text := coalesce(meta->>'avatar_url', meta->>'picture');
begin
  nm := left(coalesce(nullif(trim(meta->>'full_name'), ''), nullif(trim(meta->>'name'), ''), split_part(coalesce(new.email, 'Member'), '@', 1)), 80);
  if tr not in ('main_developer','game_developer','animator','environment_developer','marketing_manager','graphic_designer') then tr := null; end if;
  -- Only pictures served by Google are kept. Later changes go through guard_profile, which accepts uploads only.
  if length(pic) > 1000 or pic !~ '^https://lh[0-9]+\.googleusercontent\.com/[A-Za-z0-9_/=.-]+$' then pic := null; end if;
  insert into public.profiles(id, full_name, title, team_role, avatar_path)
  values (new.id, nm, left(coalesce(meta->>'title', ''), 80), tr, regexp_replace(pic, '=s[0-9]+-c$', '=s256-c'))
  on conflict (id) do nothing;
  if not found then return new; end if;
  insert into public.notifications(user_id, body, link)
  select id, nm || ' asked to join the workspace', '/app/admin/members' from public.profiles where role = 'admin' and status = 'approved';
  return new;
end $$;

commit;

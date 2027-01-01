-- Live Team Updates become visible to approved members only, as one card per member.
-- Run once, after 0005_admin_access.sql. Changes no existing row.
begin;

revoke select on public.public_feed from anon;
revoke insert, update, delete on public.public_feed from authenticated; -- only the database's own trigger writes here
alter policy read on public.public_feed to authenticated using ((select public.is_approved()));

-- The latest shared update of each active member, newest first, six at most.
-- Runs with the caller's own rights, so Row Level Security still decides what is returned.
create function public.home_feed() returns table (
  id uuid, user_id uuid, member_name text, avatar_path text, project_name text, body text, status text, created_at timestamptz
) language sql stable security invoker set search_path = '' as $$
  select * from (
    select distinct on (u.user_id) f.id, u.user_id, f.member_name, f.avatar_path, f.project_name, f.body, f.status, f.created_at
    from public.public_feed f
    join public.work_updates u on u.id = f.id
    join public.profiles m on m.id = u.user_id and m.status = 'approved'
    order by u.user_id, f.created_at desc, f.id desc
  ) latest
  order by latest.created_at desc, latest.id desc
  limit 6
$$;
revoke execute on function public.home_feed() from public, anon;
grant execute on function public.home_feed() to authenticated;

commit;

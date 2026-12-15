-- The Family page: who is in the family, with their email addresses.
--
-- Email addresses live in Supabase's protected accounts table (auth.users),
-- which the app can't read. This function shows them to the OWNER only, and
-- only for their own family. Everyone else gets an empty list.
--
-- Backward-compatible: only adds functions; the live app doesn't use them.

create function public.family_people()
returns table (user_id uuid, email text, role text, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select fm.user_id, lower(u.email)::text, fm.role, fm.created_at
  from public.family_members fm
  join auth.users u on u.id = fm.user_id
  where private.is_owner(fm.family_id)
  order by fm.created_at
$$;
revoke all on function public.family_people() from public, anon;
grant execute on function public.family_people() to authenticated;

-- For the app's server only (its admin connection), never for app users:
-- the account behind an email address, so a cancelled invitation's unused
-- account can be deleted.
create function public.account_id_for_email(e text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users where lower(email) = lower(e) limit 1
$$;
revoke all on function public.account_id_for_email(text) from public, anon, authenticated;
grant execute on function public.account_id_for_email(text) to service_role;

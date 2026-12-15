-- Step 7: what the nightly job does inside the database.
--
--   * private.nightly_heartbeat(source): writes one heartbeat row (so a free
--     project never counts as idle) and keeps only the latest 30.
--   * private.delete_expired_invite_accounts(): deletes the login accounts
--     made for invitations that expired unused. The invitation itself stays,
--     so the owner can still tap "Send again" (which makes a fresh account).
--
-- Neither can be called by app users (signed in or not): only the database's
-- own admin login, which only the nightly job holds. Both return counts only.

create function private.nightly_heartbeat(source text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  insert into public.heartbeats (source) values (source);
  delete from public.heartbeats
  where id not in (select id from public.heartbeats order by ran_at desc, id desc limit 30);
  get diagnostics removed = row_count;
  return removed;
end
$$;

-- An account is deleted only if ALL of these hold:
--   * it has an invitation that expired without being used,
--   * it belongs to no family (so owners, editors and viewers are never touched),
--   * it has no other invitation that is still open.
create function private.delete_expired_invite_accounts() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  delete from auth.users u
  where exists (
      select 1 from public.invitations i
      where i.email = lower(u.email) and i.accepted_at is null and i.expires_at <= now())
    and not exists (
      select 1 from public.family_members fm where fm.user_id = u.id)
    and not exists (
      select 1 from public.invitations i
      where i.email = lower(u.email) and i.accepted_at is null and i.expires_at > now());
  get diagnostics removed = row_count;
  return removed;
end
$$;

revoke all on function private.nightly_heartbeat(text) from public, anon, authenticated, service_role;
revoke all on function private.delete_expired_invite_accounts() from public, anon, authenticated, service_role;

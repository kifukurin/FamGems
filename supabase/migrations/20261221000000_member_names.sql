-- Names for family members ("Grandma", "Dad"), shown next to reactions.
--
-- Rules, in plain words:
--   * Only the owner sets or changes names: on the Family page, or when
--     inviting someone (the name then comes with them when they join).
--   * Everyone in the family can see the names (that's what they're for).
--     Email addresses stay visible to the owner only, as before.
--   * Nobody outside the family can see any name.
--   * A name is optional, 1 to 40 characters, with no spaces at either end.
--
-- Backward-compatible: only adds two optional columns and keeps
-- accept_invitation() working the same way for the live app.

alter table public.family_members add column display_name text
  check (display_name is null or (display_name = btrim(display_name) and length(display_name) between 1 and 40));
alter table public.invitations add column display_name text
  check (display_name is null or (display_name = btrim(display_name) and length(display_name) between 1 and 40));

-- (Who may change names is the existing rule "owners change roles" on
-- family_members, which only lets the owner update member rows, and
-- "owners invite" on invitations.)

-- As before, plus: the name given on the invitation comes along.
create or replace function public.accept_invitation() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  my_email text;
  inv public.invitations;
begin
  if uid is null then
    raise exception 'Not signed in.' using errcode = '42501';
  end if;
  select lower(u.email) into my_email from auth.users u where u.id = uid;

  select * into inv from public.invitations i
  where i.email = my_email and i.accepted_at is null and i.expires_at > now()
  order by i.created_at desc limit 1
  for update;
  if not found then
    raise exception 'No valid invitation for this account.' using errcode = 'P0002';
  end if;

  insert into public.family_members (family_id, user_id, role, display_name)
  values (inv.family_id, uid, inv.role, inv.display_name)
  on conflict (family_id, user_id) do nothing;

  update public.invitations set accepted_at = now(), accepted_by = uid where id = inv.id;
  return inv.family_id;
end $$;
revoke all on function public.accept_invitation() from public, anon;
grant execute on function public.accept_invitation() to authenticated;

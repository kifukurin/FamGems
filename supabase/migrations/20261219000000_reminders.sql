-- Daily reminders: each owner or editor can ask for one email a day, at an
-- hour they choose (in the family's time zone), nudging them to post.
--
-- Privacy:
--   * Each person sees and changes only their OWN reminder setting.
--     Nobody else (not even the owner) can see whether or when someone
--     gets reminders.
--   * Only owners and editors (people who can post) can turn reminders on.
--   * "last_sent_on" is written only by the reminder sender, never the app.
--   * The sender (public.claim_due_reminders) can only be run with the
--     server's admin key, by the hourly schedule. It returns just the email
--     address and family name needed to send each reminder.

create table public.reminder_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  family_id uuid not null references public.families (id) on delete cascade,
  enabled boolean not null default true,
  hour smallint not null default 20 check (hour between 0 and 23),
  skip_if_posted boolean not null default true,
  last_sent_on date
);

alter table public.reminder_settings enable row level security;

revoke all on public.reminder_settings from anon, authenticated;
grant select, delete on public.reminder_settings to authenticated;
grant insert (user_id, family_id, enabled, hour, skip_if_posted) on public.reminder_settings to authenticated;
grant update (enabled, hour, skip_if_posted) on public.reminder_settings to authenticated;

create policy "reminders: see your own" on public.reminder_settings
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "reminders: owners and editors set their own" on public.reminder_settings
  for insert to authenticated
  with check (user_id = (select auth.uid())
    and private.family_role(family_id) in ('owner', 'editor'));

create policy "reminders: change your own" on public.reminder_settings
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and private.family_role(family_id) in ('owner', 'editor'));

create policy "reminders: remove your own" on public.reminder_settings
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Called once an hour by the reminder schedule. Finds everyone whose reminder
-- is due this hour (in time zone tz) and hasn't been sent today, marks it
-- sent, and returns who to email. Marking first means a repeated run never
-- sends twice. Skips anyone who is no longer an owner or editor, and (if
-- they asked) anyone who already posted a memory today.
create function public.claim_due_reminders(tz text)
returns table (email text, family_name text)
language plpgsql security definer set search_path = '' as $$
declare
  local_now timestamp := now() at time zone tz;
begin
  return query
  update public.reminder_settings r
  set last_sent_on = local_now::date
  from auth.users u, public.families f
  where u.id = r.user_id
    and f.id = r.family_id
    and r.enabled
    and r.hour = extract(hour from local_now)
    and (r.last_sent_on is null or r.last_sent_on < local_now::date)
    and exists (
      select 1 from public.family_members fm
      where fm.user_id = r.user_id and fm.family_id = r.family_id and fm.role in ('owner', 'editor'))
    and (not r.skip_if_posted or not exists (
      select 1 from public.memories m
      where m.author_id = r.user_id and m.family_id = r.family_id
        and (m.created_at at time zone tz)::date = local_now::date))
  returning u.email::text, f.name;
end
$$;

revoke all on function public.claim_due_reminders(text) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(text) to service_role;

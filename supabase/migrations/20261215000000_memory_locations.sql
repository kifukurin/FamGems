-- Where a memory happened (for a map later).
--
-- The place is read from the photo ON THE PHONE before the photo is cleaned;
-- the photo FILE itself never keeps its location. The place is kept here, in
-- its own table, so it can have stricter rules than the memory itself:
--   * Only the owner and editors can see places. Viewers never can, not even
--     for memories marked "family" (so a home address isn't shared with them).
--   * Only someone who can edit the memory can set, change or remove its place.
--
-- Backward-compatible: only adds a new table; the live app doesn't use it.

create table public.memory_locations (
  memory_id uuid primary key references public.memories (id) on delete cascade,
  family_id uuid not null references public.families (id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  created_at timestamptz not null default now()
);
create index memory_locations_family_idx on public.memory_locations (family_id);

-- A place takes its family from its memory, and can't be moved to another memory.
create function private.location_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.memory_id <> old.memory_id or new.family_id <> old.family_id) then
    raise exception 'A place can''t be moved to another memory.' using errcode = 'P0001';
  end if;
  new.family_id := (select family_id from public.memories where id = new.memory_id);
  return new;
end $$;
revoke all on function private.location_guard() from public, anon;
create trigger location_guard before insert or update on public.memory_locations
  for each row execute function private.location_guard();

alter table public.memory_locations enable row level security;
revoke all on public.memory_locations from anon;

create policy "owners and editors see places" on public.memory_locations
  for select to authenticated
  using (private.can_write(family_id) and private.can_see_memory(memory_id));
create policy "set the place of memories you can edit" on public.memory_locations
  for insert to authenticated
  with check (private.can_write(family_id) and private.can_edit_memory(memory_id));
create policy "change the place of memories you can edit" on public.memory_locations
  for update to authenticated
  using (private.can_write(family_id) and private.can_edit_memory(memory_id))
  with check (private.can_write(family_id) and private.can_edit_memory(memory_id));
create policy "remove the place of memories you can edit" on public.memory_locations
  for delete to authenticated
  using (private.can_write(family_id) and private.can_edit_memory(memory_id));

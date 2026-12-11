-- FamGems: tables and privacy rules (Row-Level Security).
--
-- Plain-language summary of the rules enforced here:
--   * Only members of a family can see anything in it. Strangers see nothing.
--   * Owners and editors see every memory; viewers only memories marked 'family'.
--   * Owner edits/deletes any memory; editors only their own; viewers nothing.
--   * Only the owner invites or removes members. The last owner can't be removed.
--   * Nobody can create a family from the app (only the one-time setup script).
--   * Photo files follow the rules of the memory they belong to.
--   * The heartbeats table is invisible to app users.
--
-- Tests for every rule: supabase/tests/database/privacy.test.sql

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------

create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 100),
  created_at timestamptz not null default now()
);

create table public.family_members (
  family_id uuid not null references public.families (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (family_id, user_id)
);
create index family_members_user_idx on public.family_members (user_id);

create table public.children (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  name text not null check (length(name) between 1 and 100),
  birthdate date not null,
  created_at timestamptz not null default now()
);
create index children_family_idx on public.children (family_id);

create table public.memories (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  memory_date date not null,
  note text check (length(note) <= 10000),
  visibility text not null default 'private' check (visibility in ('private', 'family')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memories_family_date_idx on public.memories (family_id, memory_date desc);

create table public.memory_children (
  memory_id uuid not null references public.memories (id) on delete cascade,
  child_id uuid not null references public.children (id) on delete cascade,
  primary key (memory_id, child_id)
);
create index memory_children_child_idx on public.memory_children (child_id);

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  memory_id uuid not null references public.memories (id) on delete cascade,
  family_id uuid not null references public.families (id) on delete cascade,
  -- Where the file lives in the private "photos" bucket:
  -- "<family_id>/<memory_id>/<file name>" (checked by a trigger below).
  storage_path text not null unique,
  width int check (width > 0),
  height int check (height > 0),
  bytes int check (bytes > 0),
  taken_at timestamptz,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index photos_memory_idx on public.photos (memory_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  email text not null check (email = lower(email) and position('@' in email) > 1),
  role text not null check (role in ('editor', 'viewer')),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null
);
create unique index invitations_one_open_per_email
  on public.invitations (family_id, email) where accepted_at is null;

-- Created now, used later ("share with Grandparents only"). Owner-only for now.
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  name text not null check (length(name) between 1 and 100),
  created_at timestamptz not null default now()
);
create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (group_id, user_id)
);
create table public.memory_shares (
  memory_id uuid not null references public.memories (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  primary key (memory_id, group_id)
);

-- Written by the nightly job so free projects don't pause. Invisible to the app.
create table public.heartbeats (
  id bigint generated always as identity primary key,
  source text not null check (length(source) <= 50),
  ran_at timestamptz not null default now()
);

-------------------------------------------------------------------------------
-- Helper functions (in a schema the app's API can't reach)
-------------------------------------------------------------------------------

create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- The signed-in person's role in a family, or null if they're not a member.
create function private.family_role(fid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select fm.role from public.family_members fm
  where fm.family_id = fid and fm.user_id = (select auth.uid())
$$;

create function private.is_member(fid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.family_role(fid) is not null
$$;

create function private.can_write(fid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.family_role(fid) in ('owner', 'editor'), false)
$$;

create function private.is_owner(fid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.family_role(fid) = 'owner', false)
$$;

-- Can the signed-in person see this memory?
create function private.can_see_memory(mid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memories m
    join public.family_members fm
      on fm.family_id = m.family_id and fm.user_id = (select auth.uid())
    where m.id = mid
      and (fm.role in ('owner', 'editor') or m.visibility = 'family')
  )
$$;

-- Can the signed-in person change this memory (and its photos/children)?
create function private.can_edit_memory(mid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memories m
    join public.family_members fm
      on fm.family_id = m.family_id and fm.user_id = (select auth.uid())
    where m.id = mid
      and (fm.role = 'owner' or (fm.role = 'editor' and m.author_id = (select auth.uid())))
  )
$$;

create function private.group_family(gid uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select g.family_id from public.groups g where g.id = gid
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-------------------------------------------------------------------------------
-- Integrity triggers
-------------------------------------------------------------------------------

-- The last owner of a family can't be removed or demoted.
create function private.keep_an_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     -- (skip when the whole family is being deleted)
     and exists (select 1 from public.families f where f.id = old.family_id)
     and not exists (
       select 1 from public.family_members fm
       where fm.family_id = old.family_id and fm.role = 'owner' and fm.user_id <> old.user_id
     ) then
    raise exception 'A family must keep at least one owner.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and (new.family_id <> old.family_id or new.user_id <> old.user_id) then
    raise exception 'Membership family and person can''t be changed.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger keep_an_owner before update or delete on public.family_members
  for each row execute function private.keep_an_owner();

-- When someone leaves a family, they leave its groups too.
create function private.leave_groups() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.group_members gm
  using public.groups g
  where gm.group_id = g.id and g.family_id = old.family_id and gm.user_id = old.user_id;
  return old;
end $$;
create trigger leave_groups after delete on public.family_members
  for each row execute function private.leave_groups();

-- A memory can't be moved to another family or given a different author.
create function private.memory_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.family_id <> old.family_id or new.author_id is distinct from old.author_id
     or new.created_at <> old.created_at then
    raise exception 'A memory''s family, author and creation time can''t be changed.' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger memory_guard before update on public.memories
  for each row execute function private.memory_guard();

-- A memory can only be tagged with children of the same family.
create function private.same_family_child() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select family_id from public.memories where id = new.memory_id)
     is distinct from (select family_id from public.children where id = new.child_id) then
    raise exception 'That child belongs to a different family.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger same_family_child before insert or update on public.memory_children
  for each row execute function private.same_family_child();

-- A photo takes its family from its memory, and its file must be stored
-- under "<family_id>/<memory_id>/". Its links can't be changed later.
create function private.photo_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.memory_id <> old.memory_id or new.storage_path <> old.storage_path
       or new.family_id <> old.family_id then
      raise exception 'A photo''s memory and file can''t be changed.' using errcode = 'P0001';
    end if;
    return new;
  end if;
  new.family_id := (select family_id from public.memories where id = new.memory_id);
  if new.storage_path not like new.family_id::text || '/' || new.memory_id::text || '/%'
     or new.storage_path like '%..%' then
    raise exception 'Photo file path must be <family>/<memory>/<file>.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger photo_guard before insert or update on public.photos
  for each row execute function private.photo_guard();

-------------------------------------------------------------------------------
-- Who can do what (Row-Level Security)
-------------------------------------------------------------------------------

alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.children enable row level security;
alter table public.memories enable row level security;
alter table public.memory_children enable row level security;
alter table public.photos enable row level security;
alter table public.invitations enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.memory_shares enable row level security;
alter table public.heartbeats enable row level security;

-- Not signed in = no access to anything. Signed-in people get table access,
-- and the policies below decide which rows. Heartbeats: no app access at all.
revoke all on all tables in schema public from anon;
revoke all on public.heartbeats from authenticated;
alter default privileges in schema public revoke all on tables from anon;

-- families: members can see; owners can rename; nobody creates or deletes from the app.
create policy "members see their family" on public.families
  for select to authenticated using (private.is_member(id));
create policy "owners rename their family" on public.families
  for update to authenticated using (private.is_owner(id)) with check (private.is_owner(id));

-- family_members: members see who's in the family; only owners change roles or remove.
-- No insert policy: people join only through accept_invitation() or the setup script.
create policy "members see the member list" on public.family_members
  for select to authenticated using (private.is_member(family_id));
create policy "owners change roles" on public.family_members
  for update to authenticated using (private.is_owner(family_id)) with check (private.is_owner(family_id));
create policy "owners remove members" on public.family_members
  for delete to authenticated using (private.is_owner(family_id));

-- children: members see; owners and editors manage.
create policy "members see children" on public.children
  for select to authenticated using (private.is_member(family_id));
create policy "writers add children" on public.children
  for insert to authenticated with check (private.can_write(family_id));
create policy "writers edit children" on public.children
  for update to authenticated using (private.can_write(family_id)) with check (private.can_write(family_id));
create policy "writers remove children" on public.children
  for delete to authenticated using (private.can_write(family_id));

-- memories
create policy "see memories" on public.memories
  for select to authenticated
  using (private.can_write(family_id) or (visibility = 'family' and private.is_member(family_id)));
create policy "writers post as themselves" on public.memories
  for insert to authenticated
  with check (private.can_write(family_id) and author_id = (select auth.uid()));
create policy "owner edits any, editor edits own" on public.memories
  for update to authenticated
  using (private.is_owner(family_id)
         or (private.family_role(family_id) = 'editor' and author_id = (select auth.uid())))
  with check (private.is_owner(family_id)
         or (private.family_role(family_id) = 'editor' and author_id = (select auth.uid())));
create policy "owner deletes any, editor deletes own" on public.memories
  for delete to authenticated
  using (private.is_owner(family_id)
         or (private.family_role(family_id) = 'editor' and author_id = (select auth.uid())));

-- memory_children and photos follow their memory.
create policy "see tags of visible memories" on public.memory_children
  for select to authenticated using (private.can_see_memory(memory_id));
create policy "tag memories you can edit" on public.memory_children
  for insert to authenticated with check (private.can_edit_memory(memory_id));
create policy "untag memories you can edit" on public.memory_children
  for delete to authenticated using (private.can_edit_memory(memory_id));

create policy "see photos of visible memories" on public.photos
  for select to authenticated using (private.can_see_memory(memory_id));
create policy "add photos to memories you can edit" on public.photos
  for insert to authenticated with check (private.can_edit_memory(memory_id));
create policy "edit photos of memories you can edit" on public.photos
  for update to authenticated
  using (private.can_edit_memory(memory_id)) with check (private.can_edit_memory(memory_id));
create policy "remove photos of memories you can edit" on public.photos
  for delete to authenticated using (private.can_edit_memory(memory_id));

-- invitations: owner only.
create policy "owners see invitations" on public.invitations
  for select to authenticated using (private.is_owner(family_id));
create policy "owners invite" on public.invitations
  for insert to authenticated
  with check (private.is_owner(family_id) and invited_by = (select auth.uid()));
create policy "owners cancel invitations" on public.invitations
  for delete to authenticated using (private.is_owner(family_id));

-- groups (not used by the app yet): owner only.
create policy "owners manage groups" on public.groups
  for all to authenticated using (private.is_owner(family_id)) with check (private.is_owner(family_id));
create policy "owners manage group members" on public.group_members
  for all to authenticated
  using (private.is_owner(private.group_family(group_id)))
  with check (private.is_owner(private.group_family(group_id)));
create policy "owners manage memory shares" on public.memory_shares
  for all to authenticated
  using (private.is_owner(private.group_family(group_id)))
  with check (private.is_owner(private.group_family(group_id))
              and (select family_id from public.memories where id = memory_id) = private.group_family(group_id));

-- heartbeats: no policies on purpose = no app access.

-------------------------------------------------------------------------------
-- Joining a family: the only way in, apart from the one-time setup.
-------------------------------------------------------------------------------

-- Called by a signed-in person. Uses an open, unexpired invitation sent to
-- their own email address, makes them a member, and marks it used.
create function public.accept_invitation() returns uuid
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

  insert into public.family_members (family_id, user_id, role)
  values (inv.family_id, uid, inv.role)
  on conflict (family_id, user_id) do nothing;

  update public.invitations set accepted_at = now(), accepted_by = uid where id = inv.id;
  return inv.family_id;
end $$;
revoke all on function public.accept_invitation() from public, anon;
grant execute on function public.accept_invitation() to authenticated;

-- One-time setup: creates THE family and its first owner. Refuses if any
-- family exists. Only callable with the admin (service role) key, by the
-- setup job the owner runs themselves.
create function private.setup_family(owner_id uuid, family_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare fid uuid;
begin
  if exists (select 1 from public.families) then
    raise exception 'A family already exists; setup only runs once.' using errcode = 'P0001';
  end if;
  insert into public.families (name) values (family_name) returning id into fid;
  insert into public.family_members (family_id, user_id, role) values (fid, owner_id, 'owner');
  return fid;
end $$;
revoke all on function private.setup_family(uuid, text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.setup_family(uuid, text) to service_role;

-------------------------------------------------------------------------------
-- Photo files: a private bucket whose rules follow the photos table.
-------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 10485760, array['image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- You can open a file only if you can see its photo row (whose own rules
-- follow the memory). Upload/delete only for memories you can edit; the
-- photo row must exist first. No update policy: files can't be overwritten.
create policy "photos: open if memory visible" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos'
         and exists (select 1 from public.photos p where p.storage_path = objects.name));
create policy "photos: upload if memory editable" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos'
              and exists (select 1 from public.photos p
                          where p.storage_path = objects.name and private.can_edit_memory(p.memory_id)));
create policy "photos: delete if memory editable" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos'
         and exists (select 1 from public.photos p
                     where p.storage_path = objects.name and private.can_edit_memory(p.memory_id)));

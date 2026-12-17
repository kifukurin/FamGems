-- Reactions: family members tap a ❤️ (or one of a few others) on a memory.
--
-- Rules, in plain words:
--   * You can react only to memories you can see. So viewers (e.g.
--     grandparents) can react to "Family" memories, never to Private ones,
--     and strangers or removed members can't react at all.
--   * Everyone who can see a memory can see its reactions.
--   * You can only add or take back your OWN reactions. Nobody can react
--     on someone else's behalf or remove someone else's reaction.
--   * Reactions can't be edited, only added or taken back.
--   * When someone is removed from the family, their reactions go too.
--   * Deleting a memory deletes its reactions.
--
-- Backward-compatible: only adds a new table; the live app doesn't use it.

create table public.memory_reactions (
  memory_id uuid not null references public.memories (id) on delete cascade,
  -- Always the person signed in (filled in by the database, can't be chosen).
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  emoji text not null check (emoji in ('❤️', '😍', '😂', '🥹', '👏')),
  created_at timestamptz not null default now(),
  primary key (memory_id, user_id, emoji)
);
create index memory_reactions_user_idx on public.memory_reactions (user_id);

alter table public.memory_reactions enable row level security;
revoke all on public.memory_reactions from anon, authenticated;
grant select, delete on public.memory_reactions to authenticated;
-- Only the memory and the emoji can be sent; user_id is always auth.uid().
grant insert (memory_id, emoji) on public.memory_reactions to authenticated;

create policy "see reactions on memories you can see" on public.memory_reactions
  for select to authenticated using (private.can_see_memory(memory_id));
create policy "react to memories you can see, as yourself" on public.memory_reactions
  for insert to authenticated
  with check (user_id = (select auth.uid()) and private.can_see_memory(memory_id));
create policy "take back your own reactions" on public.memory_reactions
  for delete to authenticated using (user_id = (select auth.uid()));

-- When someone leaves (or is removed from) a family, their reactions there go.
create function private.leave_reactions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.memory_reactions r
  using public.memories m
  where r.memory_id = m.id and m.family_id = old.family_id and r.user_id = old.user_id;
  return old;
end $$;
revoke all on function private.leave_reactions() from public, anon, authenticated;
create trigger leave_reactions after delete on public.family_members
  for each row execute function private.leave_reactions();

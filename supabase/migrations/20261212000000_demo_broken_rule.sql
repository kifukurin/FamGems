-- DEMONSTRATION ONLY: a deliberately bad change that lets viewers see
-- private memories. The privacy tests must catch it and block the merge.
drop policy "see memories" on public.memories;
create policy "see memories" on public.memories for select to authenticated
  using (private.is_member(family_id));

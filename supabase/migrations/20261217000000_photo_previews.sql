-- Small preview pictures (about 480 px) for the timeline, made on the phone
-- the same way as the photo itself (location and hidden details removed).
--
-- Each photo may have one preview file, stored next to it under
-- "<family_id>/<memory_id>/". It follows exactly the same rules as the
-- photo: you can open it only if you can see the memory, and only people
-- who may edit the memory can upload or delete it.
--
-- Backward-compatible: the column is optional. Photos posted before this
-- (and by the app version live while this runs) simply have no preview,
-- and the timeline shows the full photo instead.

alter table public.photos add column thumb_path text unique;

create or replace function private.photo_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.memory_id <> old.memory_id or new.storage_path <> old.storage_path
       or new.family_id <> old.family_id
       or new.thumb_path is distinct from old.thumb_path then
      raise exception 'A photo''s memory and files can''t be changed.' using errcode = 'P0001';
    end if;
    return new;
  end if;
  new.family_id := (select family_id from public.memories where id = new.memory_id);
  if new.storage_path not like new.family_id::text || '/' || new.memory_id::text || '/%'
     or new.storage_path like '%..%' then
    raise exception 'Photo file path must be <family>/<memory>/<file>.' using errcode = 'P0001';
  end if;
  if new.thumb_path is not null
     and (new.thumb_path not like new.family_id::text || '/' || new.memory_id::text || '/%'
          or new.thumb_path like '%..%'
          or new.thumb_path = new.storage_path) then
    raise exception 'Preview file path must be <family>/<memory>/<file>.' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Same rules as the photo files (see the init migration), for previews.
create policy "previews: open if memory visible" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos'
         and exists (select 1 from public.photos p where p.thumb_path = objects.name));
create policy "previews: upload if memory editable" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos'
              and exists (select 1 from public.photos p
                          where p.thumb_path = objects.name and private.can_edit_memory(p.memory_id)));
create policy "previews: delete if memory editable" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos'
         and exists (select 1 from public.photos p
                     where p.thumb_path = objects.name and private.can_edit_memory(p.memory_id)));

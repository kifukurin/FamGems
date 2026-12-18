-- Videos and voice notes on memories.
--
-- They are rows in the photos table, marked with a "kind", so they follow
-- exactly the same privacy rules as photos, with nothing new to get wrong:
--   * you can see one only if you can see its memory (viewers: Family
--     memories only); only people who may edit the memory can add or
--     remove one.
--
-- Where the files live:
--   * photo  "<family>/<memory>/<name>.jpg"   in the private "photos" bucket
--   * voice  "<family>/<memory>/<name>.m4a"   (or .webm) in the same bucket,
--            under the same file rules (a file can only be opened, uploaded
--            or deleted as its row allows)
--   * video  "<family>/<memory>/<name>.mp4"   (or .mov) in a separate private
--            Cloudflare R2 bucket. The app's server hands out a 10-minute
--            link only after looking the row up as the signed-in person, so
--            these same rules decide who may watch. Its small preview picture
--            (thumb_path) stays in the "photos" bucket, like a photo's.
--
-- Limits, enforced here as well as in the app: videos up to about 1 minute
-- and at most 3 per memory; voice notes up to about 2 minutes, one per
-- memory, with no preview picture.
--
-- Backward-compatible: the new columns are optional ("photo" and no length
-- by default), so the live app keeps posting photos exactly as before.

alter table public.photos
  add column kind text not null default 'photo' check (kind in ('photo', 'video', 'voice')),
  add column duration_ms int;

alter table public.photos add constraint photos_kind_fits check (
  (kind = 'photo' and duration_ms is null and storage_path like '%.jpg')
  or (kind = 'video' and duration_ms is not null and duration_ms between 1 and 61000
      and (storage_path like '%.mp4' or storage_path like '%.mov'))
  or (kind = 'voice' and duration_ms is not null and duration_ms between 1 and 121000 and thumb_path is null
      and (storage_path like '%.m4a' or storage_path like '%.webm')));

create unique index photos_one_voice_note on public.photos (memory_id) where kind = 'voice';

-- As before, plus: a row's kind and length can't change later, and a
-- memory can't hold more than 3 videos.
create or replace function private.photo_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.memory_id <> old.memory_id or new.storage_path <> old.storage_path
       or new.family_id <> old.family_id
       or new.thumb_path is distinct from old.thumb_path
       or new.kind <> old.kind or new.duration_ms is distinct from old.duration_ms then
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
  if new.kind = 'video'
     and (select count(*) from public.photos where memory_id = new.memory_id and kind = 'video') >= 3 then
    raise exception 'Up to 3 videos per memory.' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Voice notes recorded on iPhones are audio/mp4; other browsers record webm.
update storage.buckets
  set allowed_mime_types = array['image/jpeg', 'audio/mp4', 'audio/webm']
  where id = 'photos';

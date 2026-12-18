-- Privacy tests: pretend people try to see and change things they should
-- and shouldn't. Runs inside a transaction that is rolled back, so nothing
-- is kept. Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-------------------------------------------------------------------------------
-- Pretend people and data (created as the database admin)
-------------------------------------------------------------------------------
-- Fixed ids make the tests readable:
--   o = owner, e = editor, v = viewer, r = viewer who gets removed,
--   s = stranger (signed in, no family), x = owner of ANOTHER family,
--   i = invited (valid invite), l = late (expired invite), u = used invite
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@example.test'),
  ('00000000-0000-0000-0000-00000000000e', 'editor@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'viewer@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'removed@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'stranger@example.test'),
  ('00000000-0000-0000-0000-0000000000f0', 'other-owner@example.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'invited@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'late@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'used@example.test');

-- Family F (ours) via the one-time setup; family G (someone else's) directly.
select is(
  private.setup_family('00000000-0000-0000-0000-00000000000a', 'Test family') is not null,
  true, 'setup creates the first family and its owner');
select throws_ok(
  $$ select private.setup_family('00000000-0000-0000-0000-00000000000d', 'Second') $$,
  'P0001', null, 'setup refuses to run a second time');

create temp table t as select
  (select id from public.families limit 1) as f,
  '10000000-0000-0000-0000-000000000000'::uuid as g;
grant select on t to authenticated, anon;

insert into public.families (id, name) values ((select g from t), 'Other family');
insert into public.family_members (family_id, user_id, role) values
  ((select f from t), '00000000-0000-0000-0000-00000000000e', 'editor'),
  ((select f from t), '00000000-0000-0000-0000-00000000000b', 'viewer'),
  ((select f from t), '00000000-0000-0000-0000-00000000000c', 'viewer'),
  ((select g from t), '00000000-0000-0000-0000-0000000000f0', 'owner');

insert into public.children (id, family_id, name, birthdate) values
  ('20000000-0000-0000-0000-000000000001', (select f from t), 'Child F', '2025-01-01'),
  ('20000000-0000-0000-0000-000000000002', (select g from t), 'Child G', '2025-01-01');

insert into public.memories (id, family_id, author_id, memory_date, note, visibility) values
  ('30000000-0000-0000-0000-00000000000a', (select f from t), '00000000-0000-0000-0000-00000000000a', '2026-01-01', 'private by owner', 'private'),
  ('30000000-0000-0000-0000-00000000000b', (select f from t), '00000000-0000-0000-0000-00000000000a', '2026-01-02', 'family by owner', 'family'),
  ('30000000-0000-0000-0000-00000000000c', (select f from t), '00000000-0000-0000-0000-00000000000e', '2026-01-03', 'family by editor', 'family'),
  ('30000000-0000-0000-0000-00000000000d', (select g from t), '00000000-0000-0000-0000-0000000000f0', '2026-01-04', 'other family', 'family');

insert into public.photos (id, memory_id, storage_path) values
  ('40000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a',
   (select f from t) || '/30000000-0000-0000-0000-00000000000a/p1.jpg'),
  ('40000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-00000000000b',
   (select f from t) || '/30000000-0000-0000-0000-00000000000b/p2.jpg');
insert into storage.objects (bucket_id, name) values
  ('photos', (select f from t) || '/30000000-0000-0000-0000-00000000000a/p1.jpg'),
  ('photos', (select f from t) || '/30000000-0000-0000-0000-00000000000b/p2.jpg');

-- Places (where a memory happened) for all four memories.
insert into public.memory_locations (memory_id, latitude, longitude) values
  ('30000000-0000-0000-0000-00000000000a', 1.30, 103.80),
  ('30000000-0000-0000-0000-00000000000b', 1.31, 103.81),
  ('30000000-0000-0000-0000-00000000000c', 1.32, 103.82),
  ('30000000-0000-0000-0000-00000000000d', 1.33, 103.83);

insert into public.invitations (family_id, email, role, expires_at, accepted_at) values
  ((select f from t), 'invited@example.test', 'viewer', now() + interval '7 days', null),
  ((select f from t), 'late@example.test', 'viewer', now() - interval '1 day', null),
  ((select f from t), 'used@example.test', 'viewer', now() + interval '7 days', now());

-- Switch to "signed in as <id>" or "not signed in".
-- Runs a change and returns how many rows it touched (0 = blocked by the rules).
create function pg_temp.changed(q text) returns int language plpgsql as $f$
declare n int;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
end $f$;

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', true);
  select set_config('role', 'anon', true);
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('role', 'postgres', true);
$$;

-------------------------------------------------------------------------------
-- Every table is protected
-------------------------------------------------------------------------------
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'every table in the app has privacy rules switched on');
select is(
  (select public from storage.buckets where id = 'photos'),
  false, 'the photos bucket is private');

-------------------------------------------------------------------------------
-- Not signed in: nothing
-------------------------------------------------------------------------------
select pg_temp.as_anon();
select throws_ok($$ select count(*) from public.memories $$, '42501', null, 'anon: cannot read memories');
select throws_ok($$ select count(*) from public.families $$, '42501', null, 'anon: cannot read families');
select throws_ok($$ select count(*) from public.photos $$, '42501', null, 'anon: cannot read photos');
select is((select count(*)::int from storage.objects where bucket_id = 'photos'), 0, 'anon: sees no photo files');
select throws_ok($$ select public.accept_invitation() $$, '42501', null, 'anon: cannot accept invitations');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- Stranger (signed in, not in any family): nothing, and can't get in
-------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select is((select count(*)::int from public.families), 0, 'stranger: sees no families');
select is((select count(*)::int from public.family_members), 0, 'stranger: sees no members');
select is((select count(*)::int from public.children), 0, 'stranger: sees no children');
select is((select count(*)::int from public.memories), 0, 'stranger: sees no memories');
select is((select count(*)::int from public.photos), 0, 'stranger: sees no photos');
select is((select count(*)::int from storage.objects where bucket_id = 'photos'), 0, 'stranger: sees no photo files');
select is((select count(*)::int from public.invitations), 0, 'stranger: sees no invitations');
select throws_ok($$ insert into public.families (name) values ('Mine') $$, '42501', null,
  'stranger: cannot create a family');
select throws_ok(
  $$ insert into public.family_members (family_id, user_id, role)
     values ((select f from t), '00000000-0000-0000-0000-00000000000d', 'owner') $$,
  '42501', null, 'stranger: cannot add themselves to a family');
select throws_ok($$ select public.accept_invitation() $$, 'P0002', null,
  'stranger: has no invitation to accept');
select throws_ok($$ select private.setup_family('00000000-0000-0000-0000-00000000000d', 'x') $$,
  '42501', null, 'stranger: cannot run the one-time setup');
select throws_ok($$ select count(*) from public.heartbeats $$, '42501', null,
  'signed-in people cannot read heartbeats');
select throws_ok($$ insert into public.heartbeats (source) values ('x') $$, '42501', null,
  'signed-in people cannot write heartbeats');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- Owner: sees everything in their family, nothing in others
-------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.memories), 3, 'owner: sees all 3 of their family''s memories');
select is((select count(*)::int from public.memories where family_id = (select g from t)), 0,
  'owner: sees nothing from another family');
select is((select count(*)::int from public.photos), 2, 'owner: sees both photos');
select is((select count(*)::int from storage.objects where bucket_id = 'photos'), 2, 'owner: can open both photo files');
select is((select count(*)::int from public.invitations), 3, 'owner: sees invitations');
select is(
  pg_temp.changed($q$ update public.memories set note = 'owner edit' where id = '30000000-0000-0000-0000-00000000000c' $q$), 1, 'owner: can edit the editor''s memory');
select throws_ok(
  $$ insert into public.memories (family_id, author_id, memory_date) values
     ((select g from t), '00000000-0000-0000-0000-00000000000a', '2026-02-01') $$,
  '42501', null, 'owner: cannot post into another family');
select throws_ok(
  $$ update public.memories set family_id = (select g from t) where id = '30000000-0000-0000-0000-00000000000b' $$,
  null, null, 'owner: cannot move a memory to another family');
select throws_ok(
  $$ insert into public.memory_children (memory_id, child_id) values
     ('30000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-000000000002') $$,
  'P0001', null, 'owner: cannot tag a child from another family');
select throws_ok(
  $$ insert into public.invitations (family_id, email, role, invited_by) values
     ((select f from t), 'someone@example.test', 'owner', '00000000-0000-0000-0000-00000000000a') $$,
  '23514', null, 'owner: cannot invite someone as a second owner');
select lives_ok(
  $$ insert into public.invitations (family_id, email, role, invited_by) values
     ((select f from t), 'grandma@example.test', 'viewer', '00000000-0000-0000-0000-00000000000a') $$,
  'owner: can invite a viewer');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path) values
     ('30000000-0000-0000-0000-00000000000b', 'somewhere/else.jpg') $$,
  'P0001', null, 'owner: photo files must live under their family and memory');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- Editor: sees all, posts as themselves, changes only their own
-------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select is((select count(*)::int from public.memories), 3, 'editor: sees all 3 memories, including private');
select lives_ok(
  $$ insert into public.memories (family_id, author_id, memory_date, note) values
     ((select f from t), '00000000-0000-0000-0000-00000000000e', '2026-02-01', 'editor post') $$,
  'editor: can post a memory as themselves');
select lives_ok(
  $$ insert into public.children (family_id, name, birthdate) values ((select f from t), 'Editor added', '2026-01-01') $$,
  'editor: can add a child');
select throws_ok(
  $$ insert into public.children (family_id, name, birthdate) values ((select g from t), 'x', '2026-01-01') $$,
  '42501', null, 'editor: cannot add a child to another family');
select is((select visibility from public.memories where note = 'editor post'), 'private',
  'new memories are private unless Family is chosen');
select throws_ok(
  $$ insert into public.memories (family_id, author_id, memory_date) values
     ((select f from t), '00000000-0000-0000-0000-00000000000a', '2026-02-01') $$,
  '42501', null, 'editor: cannot post pretending to be someone else');
select is(
  pg_temp.changed($q$ update public.memories set note = 'hacked' where id = '30000000-0000-0000-0000-00000000000b' $q$), 0, 'editor: cannot edit the owner''s memory');
select is(
  pg_temp.changed($q$ delete from public.memories where id = '30000000-0000-0000-0000-00000000000b' $q$), 0, 'editor: cannot delete the owner''s memory');
select is(
  pg_temp.changed($q$ update public.memories set note = 'my edit' where id = '30000000-0000-0000-0000-00000000000c' $q$), 1, 'editor: can edit their own memory');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path) values
     ('30000000-0000-0000-0000-00000000000b',
      (select f from t) || '/30000000-0000-0000-0000-00000000000b/x.jpg') $$,
  '42501', null, 'editor: cannot add photos to the owner''s memory');
select is((select count(*)::int from public.invitations), 0, 'editor: cannot see invitations');
select throws_ok(
  $$ insert into public.invitations (family_id, email, role, invited_by) values
     ((select f from t), 'x@example.test', 'viewer', '00000000-0000-0000-0000-00000000000e') $$,
  '42501', null, 'editor: cannot invite');
select is(
  pg_temp.changed($q$ delete from public.family_members where user_id = '00000000-0000-0000-0000-00000000000b' $q$), 0, 'editor: cannot remove members');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- Viewer: sees only "family" memories and their photos; changes nothing
-------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select results_eq(
  $$ select id from public.memories where family_id = (select f from t) order by memory_date $$,
  $$ values ('30000000-0000-0000-0000-00000000000b'::uuid), ('30000000-0000-0000-0000-00000000000c'::uuid) $$,
  'viewer: sees only the two family memories, not the private one');
select results_eq(
  $$ select id from public.photos $$,
  $$ values ('40000000-0000-0000-0000-00000000000b'::uuid) $$,
  'viewer: sees only the photo of the family memory');
select results_eq(
  $$ select name from storage.objects where bucket_id = 'photos' $$,
  $$ select (select f from t) || '/30000000-0000-0000-0000-00000000000b/p2.jpg' $$,
  'viewer: can open only the family memory''s photo file');
select is((select count(*)::int from public.memories where family_id = (select g from t)), 0,
  'viewer: sees nothing from another family');
select is((select count(*)::int from public.children), 2, 'viewer: sees only their own family''s 2 children (none from the other family)');
select throws_ok(
  $$ insert into public.children (family_id, name, birthdate) values ((select f from t), 'x', '2026-01-01') $$,
  '42501', null, 'viewer: cannot add a child');
select is(
  pg_temp.changed($q$ update public.children set name = 'x' where family_id = (select f from t) $q$), 0, 'viewer: cannot rename a child');
select is(
  pg_temp.changed($q$ delete from public.children where family_id = (select f from t) $q$), 0, 'viewer: cannot remove a child');
select throws_ok(
  $$ insert into public.memories (family_id, author_id, memory_date) values
     ((select f from t), '00000000-0000-0000-0000-00000000000b', '2026-02-01') $$,
  '42501', null, 'viewer: cannot post');
select is(
  pg_temp.changed($q$ update public.memories set note = 'x' where id = '30000000-0000-0000-0000-00000000000b' $q$), 0, 'viewer: cannot edit');
select is(
  pg_temp.changed($q$ delete from public.memories where id = '30000000-0000-0000-0000-00000000000b' $q$), 0, 'viewer: cannot delete');
-- Supabase blocks raw deletes unless this flag is on (its photo service turns it on);
-- turn it on here so the privacy rules alone decide.
select set_config('storage.allow_delete_query', 'true', true);
select is(
  pg_temp.changed($q$ delete from storage.objects where bucket_id = 'photos' $q$), 0, 'viewer: cannot delete photo files');
select set_config('storage.allow_delete_query', 'false', true);
select is(
  pg_temp.changed($q$ update public.family_members set role = 'owner'
              where user_id = '00000000-0000-0000-0000-00000000000b' $q$), 0, 'viewer: cannot promote themselves');
select throws_ok(
  $$ insert into public.invitations (family_id, email, role, invited_by) values
     ((select f from t), 'x@example.test', 'viewer', '00000000-0000-0000-0000-00000000000b') $$,
  '42501', null, 'viewer: cannot invite');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- Places: only the owner and editors see where memories happened
-------------------------------------------------------------------------------
select is(
  (select family_id from public.memory_locations where memory_id = '30000000-0000-0000-0000-00000000000d'),
  (select g from t), 'a place takes its family from its memory');

select pg_temp.as_anon();
select throws_ok($$ select count(*) from public.memory_locations $$, '42501', null, 'anon: cannot read places');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select is((select count(*)::int from public.memory_locations), 0, 'stranger: sees no places');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.memories where visibility = 'family'), 2, 'viewer: does see the family memories');
select is((select count(*)::int from public.memory_locations), 0, 'viewer: sees no places, not even of family memories');
select throws_ok(
  $$ insert into public.memory_locations (memory_id, latitude, longitude)
     values ('30000000-0000-0000-0000-00000000000b', 0, 0) $$,
  '42501', null, 'viewer: cannot add a place');
select is(pg_temp.changed($q$ update public.memory_locations set latitude = 0 $q$), 0, 'viewer: cannot change places');
select is(pg_temp.changed($q$ delete from public.memory_locations $q$), 0, 'viewer: cannot remove places');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select is((select count(*)::int from public.memory_locations), 3, 'editor: sees the places of all our family''s memories');
select is(
  pg_temp.changed($q$ update public.memory_locations set latitude = 0
                      where memory_id = '30000000-0000-0000-0000-00000000000b' $q$),
  0, 'editor: cannot change the place of the owner''s memory');
select is(
  pg_temp.changed($q$ delete from public.memory_locations
                      where memory_id = '30000000-0000-0000-0000-00000000000b' $q$),
  0, 'editor: cannot remove the place of the owner''s memory');
select is(
  pg_temp.changed($q$ delete from public.memory_locations
                      where memory_id = '30000000-0000-0000-0000-00000000000c' $q$),
  1, 'editor: can remove the place of their own memory');
select is(
  pg_temp.changed($q$ insert into public.memory_locations (memory_id, latitude, longitude)
                      values ('30000000-0000-0000-0000-00000000000c', 1.4, 103.9) $q$),
  1, 'editor: can set the place of their own memory');
select throws_ok(
  $$ insert into public.memory_locations (memory_id, latitude, longitude)
     values ('30000000-0000-0000-0000-00000000000d', 0, 0) $$,
  '42501', null, 'editor: cannot add a place to another family''s memory');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.memory_locations), 3, 'owner: sees our family''s places, not other families''');
select is(
  pg_temp.changed($q$ update public.memory_locations set latitude = 1.5
                      where memory_id = '30000000-0000-0000-0000-00000000000c' $q$),
  1, 'owner: can change the place of an editor''s memory');
select throws_ok(
  $$ update public.memory_locations set latitude = 91 where memory_id = '30000000-0000-0000-0000-00000000000c' $$,
  '23514', null, 'a place must be a real spot on Earth');
select throws_ok(
  $$ update public.memory_locations set memory_id = '30000000-0000-0000-0000-00000000000b'
     where memory_id = '30000000-0000-0000-0000-00000000000c' $$,
  'P0001', null, 'a place cannot be moved to another memory');
insert into public.memories (id, family_id, author_id, memory_date, visibility) values
  ('30000000-0000-0000-0000-0000000000ee', (select f from t), '00000000-0000-0000-0000-00000000000a', '2026-02-01', 'private');
insert into public.memory_locations (memory_id, latitude, longitude) values ('30000000-0000-0000-0000-0000000000ee', 1, 103);
select is(
  pg_temp.changed($q$ delete from public.memories where id = '30000000-0000-0000-0000-0000000000ee' $q$),
  1, 'owner: deletes a memory');
select is(
  (select count(*)::int from public.memory_locations where memory_id = '30000000-0000-0000-0000-0000000000ee'),
  0, 'deleting a memory deletes its place too');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- The Family page list: only the owner sees members' email addresses
-------------------------------------------------------------------------------
select pg_temp.as_anon();
select throws_ok($$ select * from public.family_people() $$, '42501', null, 'anon: cannot list family members');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.family_people()), 4, 'owner: sees all 4 members of their family');
select is(
  (select email from public.family_people() where user_id = '00000000-0000-0000-0000-00000000000e'),
  'editor@example.test', 'owner: sees members'' email addresses');
select is(
  (select count(*)::int from public.family_people() where user_id = '00000000-0000-0000-0000-0000000000f0'),
  0, 'owner: does not see another family''s members');
select throws_ok($$ select public.account_id_for_email('editor@example.test') $$, '42501', null,
  'owner: cannot look up accounts by email (server only)');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select is((select count(*)::int from public.family_people()), 0, 'editor: gets no email list');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.family_people()), 0, 'viewer: gets no email list');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select is((select count(*)::int from public.family_people()), 0, 'stranger: gets no email list');
select throws_ok($$ select public.account_id_for_email('owner@example.test') $$, '42501', null,
  'stranger: cannot look up accounts by email');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- Preview pictures: exactly the same rules as the photo files
-------------------------------------------------------------------------------
-- Two previews that exist (private memory a, family memory b), and one
-- photo on memory b whose preview hasn't been uploaded yet.
insert into public.photos (id, memory_id, storage_path, thumb_path) values
  ('40000000-0000-0000-0000-0000000000a2', '30000000-0000-0000-0000-00000000000a',
   (select f from t) || '/30000000-0000-0000-0000-00000000000a/p3.jpg',
   (select f from t) || '/30000000-0000-0000-0000-00000000000a/p3-thumb.jpg'),
  ('40000000-0000-0000-0000-0000000000b2', '30000000-0000-0000-0000-00000000000b',
   (select f from t) || '/30000000-0000-0000-0000-00000000000b/p4.jpg',
   (select f from t) || '/30000000-0000-0000-0000-00000000000b/p4-thumb.jpg'),
  ('40000000-0000-0000-0000-0000000000b3', '30000000-0000-0000-0000-00000000000b',
   (select f from t) || '/30000000-0000-0000-0000-00000000000b/p5.jpg',
   (select f from t) || '/30000000-0000-0000-0000-00000000000b/p5-thumb.jpg');
insert into storage.objects (bucket_id, name) values
  ('photos', (select f from t) || '/30000000-0000-0000-0000-00000000000a/p3-thumb.jpg'),
  ('photos', (select f from t) || '/30000000-0000-0000-0000-00000000000b/p4-thumb.jpg');
create temp view previews with (security_invoker = true) as
  select name from storage.objects where bucket_id = 'photos' and name like '%-thumb.jpg';
grant select on previews to authenticated, anon;

select pg_temp.as_anon();
select is((select count(*)::int from previews), 0, 'anon: sees no previews');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select is((select count(*)::int from previews), 0, 'stranger: sees no previews');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from previews), 2, 'owner: can open both previews');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select is((select count(*)::int from previews), 2, 'editor: can open both previews');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select results_eq(
  $$ select name from previews $$,
  $$ select (select f from t) || '/30000000-0000-0000-0000-00000000000b/p4-thumb.jpg' $$,
  'viewer: opens only the preview of the Family memory, never the Private one');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values
     ('photos', (select f from t) || '/30000000-0000-0000-0000-00000000000b/p5-thumb.jpg') $$,
  '42501', null, 'viewer: cannot upload a preview');
select set_config('storage.allow_delete_query', 'true', true);
select is(pg_temp.changed($q$ delete from storage.objects where name like '%-thumb.jpg' $q$), 0,
  'viewer: cannot delete previews');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values
     ('photos', (select f from t) || '/30000000-0000-0000-0000-00000000000b/p5-thumb.jpg') $$,
  '42501', null, 'editor: cannot upload a preview to the owner''s memory');
select is(pg_temp.changed($q$ delete from storage.objects where name like '%-thumb.jpg' $q$), 0,
  'editor: cannot delete the owner''s previews');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values
     ('photos', (select f from t) || '/30000000-0000-0000-0000-00000000000b/surprise-thumb.jpg') $$,
  '42501', null, 'owner: cannot upload a file no photo names');
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values
     ('photos', (select f from t) || '/30000000-0000-0000-0000-00000000000b/p5-thumb.jpg') $$,
  'owner: can upload the preview of their photo');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, thumb_path) values
     ('30000000-0000-0000-0000-00000000000b',
      (select f from t) || '/30000000-0000-0000-0000-00000000000b/p6.jpg',
      (select f from t) || '/30000000-0000-0000-0000-00000000000a/p6-thumb.jpg') $$,
  'P0001', null, 'a preview must sit in its own memory''s folder');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, thumb_path) values
     ('30000000-0000-0000-0000-00000000000b',
      (select f from t) || '/30000000-0000-0000-0000-00000000000b/p7.jpg',
      (select f from t) || '/30000000-0000-0000-0000-00000000000b/../x-thumb.jpg') $$,
  'P0001', null, 'a preview path cannot climb out of its folder');
select throws_ok(
  $$ update public.photos set thumb_path = (select f from t) || '/30000000-0000-0000-0000-00000000000b/other.jpg'
     where id = '40000000-0000-0000-0000-0000000000b2' $$,
  'P0001', null, 'a preview cannot be swapped later');
select is(pg_temp.changed($q$ delete from storage.objects where name like '%-thumb.jpg' $q$), 3,
  'owner: can delete previews');
select set_config('storage.allow_delete_query', 'false', true);
select pg_temp.as_admin();
delete from public.photos where id in ('40000000-0000-0000-0000-0000000000a2',
  '40000000-0000-0000-0000-0000000000b2', '40000000-0000-0000-0000-0000000000b3');

-------------------------------------------------------------------------------
-- Videos and voice notes: rows in the photos table, under the same rules
-------------------------------------------------------------------------------
select pg_temp.as_admin();
select ok((select 'audio/mp4' = any(allowed_mime_types) and 'image/jpeg' = any(allowed_mime_types)
           from storage.buckets where id = 'photos'), 'the photos bucket takes photos and voice notes');
select ok((select public = false from storage.buckets where id = 'photos'), 'the photos bucket is still private');

-- The owner adds a video and a voice note to the Private memory (a) and the
-- Family memory (b).
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok(
  $$ insert into public.photos (id, memory_id, storage_path, thumb_path, kind, duration_ms) values
     ('40000000-0000-0000-0000-0000000000c1', '30000000-0000-0000-0000-00000000000a',
      (select f from t) || '/30000000-0000-0000-0000-00000000000a/v1.mp4',
      (select f from t) || '/30000000-0000-0000-0000-00000000000a/v1-preview.jpg', 'video', 30000),
     ('40000000-0000-0000-0000-0000000000c2', '30000000-0000-0000-0000-00000000000a',
      (select f from t) || '/30000000-0000-0000-0000-00000000000a/n1.m4a', null, 'voice', 60000),
     ('40000000-0000-0000-0000-0000000000c3', '30000000-0000-0000-0000-00000000000b',
      (select f from t) || '/30000000-0000-0000-0000-00000000000b/v2.mov', null, 'video', 59000),
     ('40000000-0000-0000-0000-0000000000c4', '30000000-0000-0000-0000-00000000000b',
      (select f from t) || '/30000000-0000-0000-0000-00000000000b/n2.webm', null, 'voice', 1000) $$,
  'owner: can add videos and voice notes');
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values
     ('photos', (select f from t) || '/30000000-0000-0000-0000-00000000000a/n1.m4a'),
     ('photos', (select f from t) || '/30000000-0000-0000-0000-00000000000b/n2.webm') $$,
  'owner: can upload the voice note files');
create temp view media with (security_invoker = true) as
  select id::text from public.photos where kind <> 'photo';
create temp view voice_files with (security_invoker = true) as
  select name from storage.objects where bucket_id = 'photos' and (name like '%.m4a' or name like '%.webm');
grant select on media, voice_files to authenticated, anon;

select is((select count(*)::int from media), 4, 'owner: sees all videos and voice notes');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select is((select count(*)::int from media), 4, 'editor: sees all videos and voice notes');
select is((select count(*)::int from voice_files), 2, 'editor: can open both voice note files');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, kind, duration_ms) values
     ('30000000-0000-0000-0000-00000000000b', (select f from t) || '/30000000-0000-0000-0000-00000000000b/v9.mp4', 'video', 1000) $$,
  '42501', null, 'editor: cannot add a video to the owner''s memory');
select is(pg_temp.changed($q$ delete from public.photos where kind <> 'photo' $q$), 0,
  'editor: cannot remove the owner''s videos or voice notes');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select results_eq($$ select id from media order by id $$,
  $$ values ('40000000-0000-0000-0000-0000000000c3'), ('40000000-0000-0000-0000-0000000000c4') $$,
  'viewer: sees only the video and voice note of the Family memory');
select results_eq($$ select name from voice_files $$,
  $$ select (select f from t) || '/30000000-0000-0000-0000-00000000000b/n2.webm' $$,
  'viewer: can open only the Family memory''s voice note file');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, kind, duration_ms) values
     ('30000000-0000-0000-0000-00000000000b', (select f from t) || '/30000000-0000-0000-0000-00000000000b/n9.m4a', 'voice', 1000) $$,
  '42501', null, 'viewer: cannot add a voice note');
select set_config('storage.allow_delete_query', 'true', true);
select is(pg_temp.changed($q$ delete from storage.objects where name like '%.webm' or name like '%.m4a' $q$), 0,
  'viewer: cannot delete voice note files');
select set_config('storage.allow_delete_query', 'false', true);
select is(pg_temp.changed($q$ delete from public.photos where kind <> 'photo' $q$), 0,
  'viewer: cannot remove videos or voice notes');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f0');
select is((select count(*)::int from media), 0, 'another family: sees none of our videos or voice notes');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select is((select count(*)::int from media), 0, 'stranger: sees no videos or voice notes');
select is((select count(*)::int from voice_files), 0, 'stranger: can open no voice note files');
select pg_temp.as_anon();
select is((select count(*)::int from voice_files), 0, 'signed out: can open no voice note files');

-- Limits.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, kind, duration_ms) values
     ('30000000-0000-0000-0000-00000000000b', (select f from t) || '/30000000-0000-0000-0000-00000000000b/n3.m4a', 'voice', 1000) $$,
  '23505', null, 'only one voice note per memory');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, kind, duration_ms) values
     ('30000000-0000-0000-0000-00000000000c', (select f from t) || '/30000000-0000-0000-0000-00000000000c/long.mp4', 'video', 61001) $$,
  '23514', null, 'videos are at most about a minute');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, kind, duration_ms) values
     ('30000000-0000-0000-0000-00000000000c', (select f from t) || '/30000000-0000-0000-0000-00000000000c/long.m4a', 'voice', 121001) $$,
  '23514', null, 'voice notes are at most about two minutes');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, kind) values
     ('30000000-0000-0000-0000-00000000000c', (select f from t) || '/30000000-0000-0000-0000-00000000000c/nolength.mp4', 'video') $$,
  '23514', null, 'a video needs its length');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, kind, duration_ms) values
     ('30000000-0000-0000-0000-00000000000c', (select f from t) || '/30000000-0000-0000-0000-00000000000c/x.jpg', 'video', 1000) $$,
  '23514', null, 'a video file must be .mp4 or .mov');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, kind, duration_ms, thumb_path) values
     ('30000000-0000-0000-0000-00000000000c', (select f from t) || '/30000000-0000-0000-0000-00000000000c/x.m4a', 'voice', 1000,
      (select f from t) || '/30000000-0000-0000-0000-00000000000c/x-preview.jpg') $$,
  '23514', null, 'a voice note has no preview picture');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, duration_ms) values
     ('30000000-0000-0000-0000-00000000000c', (select f from t) || '/30000000-0000-0000-0000-00000000000c/x.jpg', 1000) $$,
  '23514', null, 'a photo has no length');
select lives_ok(
  $$ insert into public.photos (memory_id, storage_path, kind, duration_ms) values
     ('30000000-0000-0000-0000-00000000000b', (select f from t) || '/30000000-0000-0000-0000-00000000000b/v3.mp4', 'video', 1000),
     ('30000000-0000-0000-0000-00000000000b', (select f from t) || '/30000000-0000-0000-0000-00000000000b/v4.mp4', 'video', 1000) $$,
  'a memory can have 3 videos');
select throws_ok(
  $$ insert into public.photos (memory_id, storage_path, kind, duration_ms) values
     ('30000000-0000-0000-0000-00000000000b', (select f from t) || '/30000000-0000-0000-0000-00000000000b/v5.mp4', 'video', 1000) $$,
  'P0001', null, '...but not a 4th');
select throws_ok(
  $$ update public.photos set kind = 'photo', duration_ms = null where id = '40000000-0000-0000-0000-0000000000c3' $$,
  'P0001', null, 'a video cannot be turned into something else later');
select throws_ok(
  $$ update public.photos set duration_ms = 2000 where id = '40000000-0000-0000-0000-0000000000c4' $$,
  'P0001', null, 'a voice note''s length cannot be changed later');
select set_config('storage.allow_delete_query', 'true', true);
select is(pg_temp.changed($q$ delete from storage.objects where name like '%.webm' or name like '%.m4a' $q$), 2,
  'owner: can delete voice note files');
select set_config('storage.allow_delete_query', 'false', true);
select is(pg_temp.changed($q$ delete from public.photos where kind <> 'photo' $q$), 6,
  'owner: can remove videos and voice notes');
select pg_temp.as_admin();


-------------------------------------------------------------------------------
-- Changing access: only the owner switches people between viewer and editor,
-- and the new access applies straight away
-------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select is(
  pg_temp.changed($q$ update public.family_members set role = 'editor'
              where user_id = '00000000-0000-0000-0000-00000000000b' $q$), 0, 'editor: cannot change someone''s access');
select is(
  pg_temp.changed($q$ update public.family_members set role = 'viewer'
              where user_id = '00000000-0000-0000-0000-00000000000a' $q$), 0, 'editor: cannot demote the owner');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is(
  pg_temp.changed($q$ update public.family_members set role = 'editor'
              where user_id = '00000000-0000-0000-0000-00000000000b' $q$), 0, 'viewer: cannot make themselves an editor');
select is((select count(*)::int from public.memories where id = '30000000-0000-0000-0000-00000000000a'), 0,
  'viewer: cannot see the private memory before the change');
select is((select count(*)::int from public.memory_locations), 0, 'viewer: sees no places before the change');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is(
  pg_temp.changed($q$ update public.family_members set role = 'editor'
              where user_id = '00000000-0000-0000-0000-00000000000b' $q$), 1, 'owner: can make a viewer an editor');
select is(
  pg_temp.changed($q$ update public.family_members set role = 'viewer'
              where user_id = '00000000-0000-0000-0000-0000000000f0' $q$), 0, 'owner: cannot change access in another family');
select throws_ok(
  $$ update public.family_members set role = 'boss' where user_id = '00000000-0000-0000-0000-00000000000b' $$,
  '23514', null, 'roles are only owner, editor or viewer');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.memories where id = '30000000-0000-0000-0000-00000000000a'), 1,
  'made editor: sees the private memory straight away');
select ok((select count(*)::int from public.memory_locations) > 0, 'made editor: sees places straight away');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is(
  pg_temp.changed($q$ update public.family_members set role = 'viewer'
              where user_id = '00000000-0000-0000-0000-00000000000b' $q$), 1, 'owner: can make an editor a viewer');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.memories where id = '30000000-0000-0000-0000-00000000000a'), 0,
  'made viewer again: the private memory is hidden straight away');
select is((select count(*)::int from public.memory_locations), 0, 'made viewer again: places are hidden straight away');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- Removing a member: access ends immediately
-------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.memories), 2, 'before removal: member sees family memories');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is(
  pg_temp.changed($q$ delete from public.family_members where user_id = '00000000-0000-0000-0000-00000000000c' $q$), 1, 'owner: can remove a member');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.memories), 0, 'after removal: sees no memories');
select is((select count(*)::int from public.families), 0, 'after removal: sees no family');
select is((select count(*)::int from storage.objects where bucket_id = 'photos'), 0, 'after removal: can open no photo files');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- The last owner can't be removed or demoted
-------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok(
  $$ delete from public.family_members where user_id = '00000000-0000-0000-0000-00000000000a' $$,
  'P0001', null, 'the last owner cannot be removed');
select throws_ok(
  $$ update public.family_members set role = 'viewer' where user_id = '00000000-0000-0000-0000-00000000000a' $$,
  'P0001', null, 'the last owner cannot be demoted');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- Invitations: valid once, only for the invited email, and they expire
-------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from public.memories), 0, 'invited person: sees nothing before accepting');
select is(public.accept_invitation(), (select f from t), 'invited person: accepting joins the right family');
select is((select count(*)::int from public.memories), 2, 'invited person: now sees the family memories (as a viewer)');
select throws_ok($$ select public.accept_invitation() $$, 'P0002', null, 'an invitation works only once');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$ select public.accept_invitation() $$, 'P0002', null, 'an expired invitation does not work');
select is((select count(*)::int from public.memories), 0, 'expired invitation: still sees nothing');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select throws_ok($$ select public.accept_invitation() $$, 'P0002', null, 'an already-used invitation does not work');
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- Nightly job: only the database admin can run it. It deletes the accounts
-- behind invitations that expired unused, and nobody else's.
-------------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'Mixed@Example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'two-families@example.test');
insert into public.invitations (family_id, email, role, expires_at, accepted_at) values
  ((select f from t), 'mixed@example.test', 'viewer', now() - interval '2 days', null),
  ((select f from t), 'two-families@example.test', 'viewer', now() - interval '2 days', null),
  ((select g from t), 'two-families@example.test', 'viewer', now() + interval '3 days', null),
  ((select f from t), 'editor@example.test', 'editor', now() - interval '2 days', null);

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$ select private.delete_expired_invite_accounts() $$, '42501', null,
  'nightly: the owner cannot run the account clean-up');
select throws_ok($$ select private.nightly_heartbeat('x') $$, '42501', null,
  'nightly: the owner cannot write a heartbeat');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$ select private.delete_expired_invite_accounts() $$, '42501', null,
  'nightly: a viewer cannot run the account clean-up');
select pg_temp.as_anon();
select throws_ok($$ select private.delete_expired_invite_accounts() $$, '42501', null,
  'nightly: signed-out visitors cannot run the account clean-up');
select pg_temp.as_admin();
set local role service_role;
select throws_ok($$ select private.delete_expired_invite_accounts() $$, '42501', null,
  'nightly: the app server''s key cannot run the account clean-up');
select throws_ok($$ select private.nightly_heartbeat('x') $$, '42501', null,
  'nightly: the app server''s key cannot write a heartbeat');
reset role;
select pg_temp.as_admin();

select is(private.delete_expired_invite_accounts(), 2,
  'nightly: deletes exactly the two accounts whose invitation expired unused');
select is((select count(*)::int from auth.users where id = '00000000-0000-0000-0000-0000000000a2'), 0,
  'nightly: the expired-invite account is gone');
select is((select count(*)::int from auth.users where id = '00000000-0000-0000-0000-0000000000b1'), 0,
  'nightly: matches the invitation whatever the email''s capital letters');
select is((select count(*)::int from auth.users where id = '00000000-0000-0000-0000-0000000000b2'), 1,
  'nightly: keeps an account that still has an open invitation elsewhere');
select is((select count(*)::int from auth.users where id = '00000000-0000-0000-0000-00000000000e'), 1,
  'nightly: never deletes a family member, even with an old expired invitation');
select is((select count(*)::int from auth.users where id in (
    '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d',
    '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000f0')), 4,
  'nightly: keeps the owner, the other family''s owner, and accounts without an expired invitation');
select is((select count(*)::int from public.invitations where email = 'late@example.test'), 1,
  'nightly: the expired invitation stays, so the owner can still send it again');
select is(private.delete_expired_invite_accounts(), 0, 'nightly: a second run deletes nothing');

delete from public.heartbeats;
select is((select sum(private.nightly_heartbeat('nightly-' || n))::int from generate_series(1, 35) n), 5,
  'nightly: heartbeats beyond the latest 30 are removed');
select is((select count(*)::int from public.heartbeats), 30, 'nightly: exactly 30 heartbeats are kept');
select is((select count(*)::int from public.heartbeats where source = 'nightly-35'), 1,
  'nightly: the newest heartbeat is kept');

-------------------------------------------------------------------------------
-- Daily reminders: each person sees and sets only their own; only owners and
-- editors; only the hourly sender (admin key) can read who is due.
-------------------------------------------------------------------------------
create temp table rh as select extract(hour from now() at time zone 'UTC')::smallint as h;
grant select on rh to authenticated, anon, service_role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select throws_ok(
  $$ insert into public.reminder_settings (user_id, family_id, hour) values
     ('00000000-0000-0000-0000-00000000000e', (select g from t), 9) $$,
  '42501', null, 'reminders: an editor cannot set one up in another family');
select throws_ok(
  $$ insert into public.reminder_settings (user_id, family_id, hour) values
     ('00000000-0000-0000-0000-00000000000b', (select f from t), 9) $$,
  '42501', null, 'reminders: an editor cannot set one up for someone else');
select lives_ok(
  $$ insert into public.reminder_settings (user_id, family_id, hour, skip_if_posted) values
     ('00000000-0000-0000-0000-00000000000e', (select f from t), (select h from rh), true) $$,
  'reminders: an editor can set up their own');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok(
  $$ insert into public.reminder_settings (user_id, family_id, hour, skip_if_posted) values
     ('00000000-0000-0000-0000-00000000000a', (select f from t), (select h from rh), false) $$,
  'reminders: the owner can set up their own');
select is((select count(*)::int from public.reminder_settings), 1, 'reminders: the owner sees only their own');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok(
  $$ insert into public.reminder_settings (user_id, family_id, hour) values
     ('00000000-0000-0000-0000-00000000000b', (select f from t), 9) $$,
  '42501', null, 'reminders: a viewer cannot turn them on (they cannot post)');
select is((select count(*)::int from public.reminder_settings), 0, 'reminders: a viewer sees nobody''s');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select throws_ok(
  $$ insert into public.reminder_settings (user_id, family_id, hour) values
     ('00000000-0000-0000-0000-00000000000d', (select f from t), 9) $$,
  '42501', null, 'reminders: a stranger cannot set one up in our family');
select is((select count(*)::int from public.reminder_settings), 0, 'reminders: a stranger sees nobody''s');
select pg_temp.as_anon();
select throws_ok($$ select count(*) from public.reminder_settings $$, '42501', null,
  'reminders: signed-out visitors see nothing');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select is((select count(*)::int from public.reminder_settings), 1, 'reminders: the editor sees only their own');
select is(
  pg_temp.changed($q$ update public.reminder_settings set enabled = false
                    where user_id = '00000000-0000-0000-0000-00000000000a' $q$),
  0, 'reminders: an editor cannot change the owner''s');
select is(
  pg_temp.changed($q$ delete from public.reminder_settings
                    where user_id = '00000000-0000-0000-0000-00000000000a' $q$),
  0, 'reminders: an editor cannot remove the owner''s');
select throws_ok(
  $$ update public.reminder_settings set last_sent_on = '2999-01-01'
     where user_id = '00000000-0000-0000-0000-00000000000e' $$,
  '42501', null, 'reminders: nobody can fake "already sent"');
select throws_ok(
  $$ update public.reminder_settings set user_id = '00000000-0000-0000-0000-00000000000a'
     where user_id = '00000000-0000-0000-0000-00000000000e' $$,
  '42501', null, 'reminders: nobody can move their setting to someone else');
select is(
  pg_temp.changed($q$ update public.reminder_settings set hour = (select h from rh)
                    where user_id = '00000000-0000-0000-0000-00000000000e' $q$),
  1, 'reminders: an editor can change their own');
select throws_ok($$ select * from public.claim_due_reminders('UTC') $$, '42501', null,
  'reminders: a signed-in person cannot read who is due');
select pg_temp.as_anon();
select throws_ok($$ select * from public.claim_due_reminders('UTC') $$, '42501', null,
  'reminders: signed-out visitors cannot read who is due');
select pg_temp.as_admin();

-- A viewer's old setting (e.g. from when they were an editor) is ignored.
insert into public.reminder_settings (user_id, family_id, hour)
values ('00000000-0000-0000-0000-00000000000b', (select f from t), (select h from rh));

set local role service_role;
select is((select array_agg(email order by email) from public.claim_due_reminders('UTC')),
  array['owner@example.test'],
  'reminders: due now = the owner only (the editor already posted today; the viewer can''t post)');
select is((select count(*)::int from public.claim_due_reminders('UTC')), 0,
  'reminders: a second run the same day sends nothing');
reset role;
select pg_temp.as_admin();
update public.reminder_settings set last_sent_on = null, skip_if_posted = false;
update public.reminder_settings set hour = ((select h from rh) + 1) % 24
  where user_id = '00000000-0000-0000-0000-00000000000a';
set local role service_role;
select is((select array_agg(email order by email) from public.claim_due_reminders('UTC')),
  array['editor@example.test'],
  'reminders: only people whose hour it is (and "skip if posted" switched off works)');
reset role;
select pg_temp.as_admin();
update public.reminder_settings set last_sent_on = null, enabled = false;
set local role service_role;
select is((select count(*)::int from public.claim_due_reminders('UTC')), 0,
  'reminders: switched-off reminders are never sent');
reset role;
select pg_temp.as_admin();

-------------------------------------------------------------------------------
-- Reactions: only on memories you can see, only as yourself
-------------------------------------------------------------------------------
-- Memories: a = private by owner, b = family by owner, c = family by editor,
-- d = another family's. The stranger (d...0d) joins as a viewer for a moment.
insert into public.family_members (family_id, user_id, role)
values ((select f from t), '00000000-0000-0000-0000-00000000000d', 'viewer');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is(
  pg_temp.changed($q$ insert into public.memory_reactions (memory_id, emoji)
                    values ('30000000-0000-0000-0000-00000000000a', '❤️') $q$),
  1, 'reactions: the owner can react to a private memory');
select is(
  pg_temp.changed($q$ insert into public.memory_reactions (memory_id, emoji)
                    values ('30000000-0000-0000-0000-00000000000b', '😂') $q$),
  1, 'reactions: the owner can react to a family memory');
select throws_ok(
  $$ insert into public.memory_reactions (memory_id, user_id, emoji)
     values ('30000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', '👏') $$,
  '42501', null, 'reactions: nobody can react on someone else''s behalf');
select throws_ok(
  $$ insert into public.memory_reactions (memory_id, emoji)
     values ('30000000-0000-0000-0000-00000000000b', '💩') $$,
  '23514', null, 'reactions: only the five reactions are allowed');
select throws_ok(
  $$ insert into public.memory_reactions (memory_id, emoji)
     values ('30000000-0000-0000-0000-00000000000b', '😂') $$,
  '23505', null, 'reactions: the same reaction twice is refused');
select throws_ok(
  $$ insert into public.memory_reactions (memory_id, emoji)
     values ('30000000-0000-0000-0000-00000000000d', '❤️') $$,
  '42501', null, 'reactions: cannot react to another family''s memory');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is(
  pg_temp.changed($q$ insert into public.memory_reactions (memory_id, emoji)
                    values ('30000000-0000-0000-0000-00000000000b', '❤️') $q$),
  1, 'reactions: a viewer can react to a family memory');
select throws_ok(
  $$ insert into public.memory_reactions (memory_id, emoji)
     values ('30000000-0000-0000-0000-00000000000a', '❤️') $$,
  '42501', null, 'reactions: a viewer cannot react to a private memory');
select is((select count(*)::int from public.memory_reactions), 2,
  'reactions: a viewer sees reactions on family memories only (not the private one''s)');
select is(
  pg_temp.changed($q$ delete from public.memory_reactions
                    where user_id = '00000000-0000-0000-0000-00000000000a' $q$),
  0, 'reactions: cannot take back someone else''s reaction');
select throws_ok(
  $$ update public.memory_reactions set emoji = '👏'
     where user_id = '00000000-0000-0000-0000-00000000000b' $$,
  '42501', null, 'reactions: cannot be edited');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select is((select count(*)::int from public.memory_reactions), 3,
  'reactions: an editor sees all reactions in the family');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f0');
select is((select count(*)::int from public.memory_reactions), 0,
  'reactions: another family sees none of ours');
select pg_temp.as_anon();
select throws_ok($$ select count(*) from public.memory_reactions $$, '42501', null,
  'reactions: signed-out visitors see nothing');
select throws_ok(
  $$ insert into public.memory_reactions (memory_id, emoji)
     values ('30000000-0000-0000-0000-00000000000b', '❤️') $$,
  '42501', null, 'reactions: signed-out visitors cannot react');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select is(
  pg_temp.changed($q$ insert into public.memory_reactions (memory_id, emoji)
                    values ('30000000-0000-0000-0000-00000000000c', '🥹') $q$),
  1, 'reactions: a new member can react');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is(
  pg_temp.changed($q$ delete from public.family_members
                    where user_id = '00000000-0000-0000-0000-00000000000d' $q$),
  1, 'reactions: the owner removes that member');
select pg_temp.as_admin();
select is((select count(*)::int from public.memory_reactions
           where user_id = '00000000-0000-0000-0000-00000000000d'), 0,
  'reactions: a removed member''s reactions are gone');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select throws_ok(
  $$ insert into public.memory_reactions (memory_id, emoji)
     values ('30000000-0000-0000-0000-00000000000c', '❤️') $$,
  '42501', null, 'reactions: a removed member cannot react');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is(
  pg_temp.changed($q$ delete from public.memory_reactions
                    where memory_id = '30000000-0000-0000-0000-00000000000b' and emoji = '❤️' $q$),
  1, 'reactions: you can take back your own reaction');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is(
  pg_temp.changed($q$ delete from public.memories where id = '30000000-0000-0000-0000-00000000000b' $q$),
  1, 'reactions: deleting a memory...');
select pg_temp.as_admin();
select is((select count(*)::int from public.memory_reactions
           where memory_id = '30000000-0000-0000-0000-00000000000b'), 0,
  '...deletes its reactions too');

-------------------------------------------------------------------------------
-- Names: only the owner sets them; only the family sees them
-------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is(
  pg_temp.changed($q$ update public.family_members set display_name = 'Dad'
                    where user_id = '00000000-0000-0000-0000-00000000000e' $q$),
  1, 'names: the owner can name a member');
select throws_ok(
  $$ update public.family_members set display_name = repeat('x', 41)
     where user_id = '00000000-0000-0000-0000-00000000000e' $$,
  '23514', null, 'names: at most 40 characters');
select throws_ok(
  $$ update public.family_members set display_name = ' Dad'
     where user_id = '00000000-0000-0000-0000-00000000000e' $$,
  '23514', null, 'names: no spaces at either end');
select throws_ok(
  $$ update public.family_members set display_name = ''
     where user_id = '00000000-0000-0000-0000-00000000000e' $$,
  '23514', null, 'names: not empty (no name is "no name", not "")');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is(
  (select display_name from public.family_members where user_id = '00000000-0000-0000-0000-00000000000e'),
  'Dad', 'names: a viewer sees family members'' names');
select is(
  pg_temp.changed($q$ update public.family_members set display_name = 'Me'
                    where user_id = '00000000-0000-0000-0000-00000000000b' $q$),
  0, 'names: a viewer cannot name themselves');
select is(
  pg_temp.changed($q$ update public.family_members set display_name = 'Bob'
                    where user_id = '00000000-0000-0000-0000-00000000000e' $q$),
  0, 'names: a viewer cannot rename someone else');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select is(
  pg_temp.changed($q$ update public.family_members set display_name = 'Boss'
                    where user_id = '00000000-0000-0000-0000-00000000000e' $q$),
  0, 'names: an editor cannot rename themselves');
select is(
  pg_temp.changed($q$ update public.invitations set display_name = 'Boss' $q$),
  0, 'names: an editor cannot change names on invitations');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f0');
select is(
  (select count(*)::int from public.family_members where display_name = 'Dad'),
  0, 'names: another family sees none of our names');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select is((select count(*)::int from public.family_members), 0,
  'names: a signed-in stranger (or removed member) sees no names');
select pg_temp.as_anon();
select throws_ok($$ select display_name from public.family_members $$, '42501', null,
  'names: signed-out visitors see nothing');

-- A name given on the invitation comes along when they join.
select pg_temp.as_admin();
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a4', 'named@example.test');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select is(
  pg_temp.changed($q$ insert into public.invitations (family_id, email, role, invited_by, display_name)
                    values ((select f from t), 'named@example.test', 'viewer',
                            '00000000-0000-0000-0000-00000000000a', 'Grandma') $q$),
  1, 'names: the owner can invite someone with a name');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select is(public.accept_invitation(), (select f from t), 'names: the named person joins');
select is(
  (select display_name from public.family_members where user_id = '00000000-0000-0000-0000-0000000000a4'),
  'Grandma', 'names: ...and arrives with the name from the invitation');
select is(
  (select role from public.family_members where user_id = '00000000-0000-0000-0000-0000000000a4'),
  'viewer', 'names: ...and the invited role');
select pg_temp.as_admin();

select * from finish();
rollback;

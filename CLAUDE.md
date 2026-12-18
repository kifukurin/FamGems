# Family memories app: rules for anyone changing this code
This repository is PUBLIC. Never add names, emails, the family name,
children's names, the domain, photos, or any keys. Those live only in
Vercel/GitHub secrets or the database. Jobs log counts, never contents.
Commits must use a no-reply author email.

## Privacy rules (never weaken these)
- Invite-only. Public sign-up stays OFF. No code may create a family
  except the one-time setup script.
- Only family members see anything. Viewers see only memories marked
  "family"; owners and editors see all.
- Owner edits/deletes anything; editors only their own memories; viewers nothing.
- Only the owner invites or removes members. The last owner can't be removed.
- Login is by 6-digit email code only. No sign-in links in any email.
- Photo files follow their memory's rules. Signed links expire in 10 min.
- Photo FILES are stripped of location/EXIF on the device before upload.
  So are their small timeline previews (photos.thumb_path), which follow
  exactly the same privacy rules as the photo itself.
- Videos and voice notes are rows in the photos table (kind = video/voice)
  and follow exactly the same privacy rules. Video FILES are cleaned of
  location/metadata on the device before upload (lib/video.ts) and live in
  a private R2 bucket; the server signs a 10-minute link only after looking
  the row up as the signed-in person. Voice notes are recorded in the app.
- A memory's place (read from its photo on the device) is stored only in
  memory_locations: owners and editors can see it, viewers never can, and
  it can be removed. (Owner's decision, Step 4.)

## The real family project ("memories-family")
- ONLY three things may touch it: the GitHub database releases (behind
  the owner's Approve), the nightly job (.github/workflows/nightly.yml,
  main branch only, using the "nightly" GitHub environment the owner set
  up), and the one-time setup script, which the owner runs themselves.
- Never connect to it, query it, or run scripts or tests against it
  from anywhere else, including a developer's or AI assistant's session.
  Development and tests use "memories-test" or a local database.

## How to change things
- Privacy is enforced in the database (Row-Level Security), not just the UI.
- Never put "use cache" on anything that reads personal data or the login;
  one person's data must never be served to another.
- Every database change is a migration file in supabase/migrations/,
  with privacy tests added or updated in the same change.
- Migrations must be backward-compatible: the currently live app must
  keep working after the migration runs. Add first; remove or rename
  only in a later change, once no live code uses the old thing.
- GitHub Actions connects to Supabase via the session pooler (IPv4).
- All checks must pass before merging; never disable or skip tests.
- The full plan is in docs/PLAN.md.

@AGENTS.md

# Plan: family memories app, version 1

## Context
You want a private place for your children's photos and daily notes that you control and can share with family, along the lines of Tinybeans. You're new to coding, so each decision comes with a plain-language reason.

**Version 1 does these things:**
- invite-only login with a 6-digit email code,
- post a photo with a note, and edit or delete it,
- share with family, and remove a family member,
- browse a timeline,
- remove location data from photos,
- send emails from your own address, and
- back up every night, with an alert if a backup fails.

Everything else is listed under **Later** at the end.

**Region:** everything that stores your data is in or near **Singapore** (details below).

---

## The building blocks, and why each one

| Piece | What it is | Why this one |
|---|---|---|
| **Next.js 16** | The framework the app's screens and logic are written in. | Widely used, so help is easy to find. One codebase serves phones and computers. |
| **Installable web app** | A website you add to your home screen that opens like an app. | No App Store. Family just open a link. |
| **Supabase**, two projects | **"memories-test"** holds fake data. **"memories-family"** holds your real data. Both in **Singapore** (`ap-southeast-1`). | Privacy rules live inside the database itself. Keeping test and real data in separate projects means experiments can never touch real photos. The free plan allows exactly 2 projects. |
| **Vercel** | Puts the app online. Server code runs in **Singapore** (`sin1`). | Free. Every change gets a password-protected preview address wired to the *test* project. Only the real address uses the *family* project. |
| **GitHub, public repository** | Stores the code and runs the automatic tests. | You chose public, which is free and includes every protection, including an "Approve" button. The trade-off: **anyone can read the code and the job logs**, so the strict "nothing personal" rule below applies. |
| **Resend** | Sends login and invite emails from your own domain. | Supabase's built-in email reaches only a few addresses per hour. **Resend's free plan allows 100 emails a day and 3,000 a month** (see note below). |
| **Cloudflare R2** | Backup storage, location set to **Asia-Pacific**. | Free up to 10 GB, and nothing to pay when you download a restore. |
| **Healthchecks.io** | A free "dead man's switch". It emails you if the nightly job doesn't report in. | Catches a backup that fails and one that never runs. It receives only an "I'm done" ping, never your data. |

**Notes on region:**
- Resend doesn't send from Singapore. I'll pick its closest region, Tokyo.
- GitHub's job computers run in the US. During the nightly backup, your data passes *through* them, encrypted, on its way to R2, but is never stored there.

**Resend's 100-a-day cap:** each login code and each invitation is one email. A family logging in now and then won't come close, since logins last weeks on each phone. If the cap were ever hit, login codes would stop arriving until the next day. Alerts go through Healthchecks.io, so they don't count. If the family grows, Resend's paid plan is about $20/month.

---

## "Nothing personal in the repository" rule (because it's public)
- No names, emails, family name, children's names, domain name or photos in code, commits, settings files or docs.
- Those values live in **secret settings** only: Vercel environment variables, GitHub secrets, or the database itself.
- Your **personal words list** (your surname, the children's names, your email, your domain) is saved as a GitHub secret. Two things follow:
  - An automatic check rejects any change containing one of those words, or anything that looks like a key or password (using a scanner called gitleaks).
  - GitHub automatically blanks out secret values in job logs, so if a log ever printed one of those words, it would show `***`.
- Jobs print only counts ("42 photos backed up"), never file names or contents.
- Code suggestions from strangers (pull requests from forks) never get access to any secrets, by GitHub's design. I'll also avoid the one GitHub setting that would weaken this.
- Vercel preview addresses are protected with Vercel login, and they only ever contain fake test data.

---

## Who can get in: invite-only
- **Public sign-up is off** in both Supabase projects. An unknown email typed on the login screen gets no code, and every email sees the same message: "If you've been invited, a code is on its way."
- **Nobody can create a family from the app.** Your family and your owner account are created once by the **setup script, which you run yourself**:
  1. Save your email and family name as two GitHub secrets.
  2. Tap **"Run workflow"** on the "One-time family setup" job.
  3. Tap **Approve**.

  You don't need a terminal, and your details never appear in the logs. The script refuses to run if a family already exists.
- **Only the owner can invite.** Each invitation:
  - is tied to one email address,
  - can be used once, and
  - expires after 7 days. The nightly job deletes the account behind an unused, expired invite.

### What the invitation email contains (checked)
- **Supabase's built-in invite email contains a sign-in *link*, not a code.** Its templates build a link from the invite's token. That breaks our code-only login, so **we won't use Supabase's invite email at all.**
- Instead, when you invite someone, the app quietly creates their account (Supabase sends nothing) and then sends **our own invitation email** through Resend. It says, in plain words: *"[You] invited you to the family album. Open [app address], enter this email address, and we'll send you a 6-digit code."* It contains **no sign-in link**, only the app's address.
- The login email template is rewritten to show **only the 6-digit code**, with no link. As a backstop, the unused invite template is also rewritten to show no link, in case anything ever triggers it.
- **Phone check (Step 5):** you'll receive both the real invitation email and the code email on your phone, and see for yourself that neither contains a sign-in link.

## The privacy rules, in plain words
1. Only members of your family can see anything. Logged-in strangers see nothing.
2. Owners and editors see every memory. Viewers see only memories marked **Family**, never **Private**.
3. **Who can change what:**
   - The owner can edit or delete any memory.
   - An editor can edit or delete only memories they posted.
   - Viewers can't change anything.
4. **Removing a member:**
   - Only the owner can remove someone.
   - Access ends immediately, because the rules check membership on every request.
   - Photo links expire after 10 minutes.
   - Memories an editor posted stay with the family.
   - The last owner can't be removed.
5. Photo files follow the same rules as the memories they belong to.
6. Deleting a memory removes its photos straight away. Backup copies are kept for 30 days, so mistakes can be undone, then purged.

## What we store (database tables)

| Table | What it holds |
|---|---|
| families | your family |
| family_members | who belongs, and their role: owner, editor or viewer |
| children | name and birthdate, for age labels |
| memories | date, note, author, and Private or Family |
| photos | the files and their dates |
| memory_children | which children are in which memory |
| invitations | email, expiry, whether used |
| groups, group_members, memory_shares | created now but hidden, so "Grandparents only" sharing can come later |
| heartbeats | one small row written each night, to keep the project awake (see Step 7). App users can't see it. |

---

## Safety nets: how a broken change is stopped
**App changes have two locks:**
1. **GitHub branch protection** (free on public repositories). A change only reaches the main version after all tests pass. It's set to "no bypassing", so **even you, as the repository's owner, can't push past a failing test by accident.**
2. **Vercel Deployment Checks.** Even a change on main isn't made live at your real address until GitHub's checks are green. The last good version stays live.

**Database changes are protected like this:**
- Every database change is a written file (a "migration"). Nobody edits the family database by clicking around in the dashboard.
- Each change goes through three stages, in order:
  1. A throwaway database inside GitHub, where all the privacy tests run.
  2. The **test** project.
  3. The **family** project. This happens only if stages 1 and 2 passed **and you tap Approve**. GitHub emails you, and you can approve from your phone.
- A fresh backup is taken right before stage 3.
- **Every migration must be backward-compatible.** The version of the app that's live now must keep working after the database change. So we add new things first, and only remove or rename old things in a *later* change, once no live code uses them. This means:
  - the order of "database first, app second" can never break the live site;
  - rolling the app back is always safe.
- The database release is one of the Deployment Checks, so the new app only goes live after its database change has succeeded.

**How GitHub connects to Supabase:** through Supabase's **session pooler** connection string (the "Session pooler" option in Supabase's Connect dialog).
- **Why:** GitHub's job computers only speak the older internet addressing (IPv4). Supabase's "direct" connection now only speaks the newer kind (IPv6), so from GitHub it would fail.
- The session pooler speaks IPv4 and supports full database exports and migrations. The cheaper "transaction" pooler doesn't support those properly.
- The string looks like `postgresql://postgres.<project-id>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`. It is stored only as a GitHub secret.

**Demonstration (Step 3):** I deliberately break a privacy test and push it. You'll get screenshots of GitHub refusing the merge and Vercel refusing to make it live, with the real site unchanged. Then I undo it.

## Where the secret keys live

| Key | Stored in | What it can do |
|---|---|---|
| Supabase public key (each project) | Vercel | Nothing on its own; the privacy rules still apply. |
| Supabase admin key, family project | Vercel, server side only | Create invited accounts and remove members. Never sent to phones. |
| Session-pooler connection strings, plus storage keys | GitHub secrets. Family-project ones sit in the **"production" area**, which only main-branch jobs you approve can use. Test-project ones sit in a "test" area. | Back up, apply approved database changes, and write the nightly heartbeat. |
| Cloudflare R2 key | GitHub secrets, "production" area | Read and write **only the backup bucket**. The bucket is **private**: public access off, no public address, no custom domain. |
| Resend key | Supabase email settings, plus Vercel for invitation emails | Send email from your domain. |
| Healthchecks.io ping address | GitHub secrets | Report "job finished". Harmless if leaked. |
| Your email, family name, personal words list | GitHub secrets | Used by the setup script and the personal-info check. |

Keys are entered by you through each service's own settings pages, never pasted into chat. **I never receive the family project's keys.** `docs/KEYS.md` explains how to replace any key if it leaks. That document lists names only, never values.

---

## Steps
Each step ends with a **phone check**.

### Step 0: Accounts (about 30 minutes, I'll guide you)
- **Free accounts:** GitHub, Vercel, Supabase (2 projects in Singapore), Resend, Cloudflare, Healthchecks.io.
- **A domain name:** about $10–15/year.

### Step 1: Blank app live, plan and rules saved, photo sizes measured
- Create the Next.js 16 project and the public GitHub repository, connect Vercel (Singapore), and turn on the personal-info check from day one.
- Save this plan as `docs/PLAN.md`, and write `CLAUDE.md` (draft below).
- **Measure photo sizes:**
  - Use 20 of your typical phone photos, or public sample photos.
  - Measure them only in this temporary work environment. They're never added to the repository, and they're deleted afterwards.
  - Report before and after sizes at about 2,500 px on the long side, and redo the storage estimate. The current guess is about 300–500 KB per photo, which means the free 1 GB lasts about 6–8 years at one photo a day.
- **Phone check:** add the app to your home screen and see the welcome screen. Read the photo-size table.

### Step 2: Invite-only login with a 6-digit code
- Turn on code login in both projects:
  - public sign-up off,
  - Resend connected,
  - codes expire in 10 minutes,
  - a limit on how many codes can be requested.
- Rewrite the login and invite email templates so they contain no sign-in links.
- **You run the one-time setup job** on the family project.
- **Phone check:** log in from the home-screen app with a code from your own address. Try an uninvited email: no code arrives.

### Step 3: Tables, privacy rules and tests first, then the safety nets
- Create the tables and rules, and **write the privacy tests immediately.**
- **The pretend people in the tests:** owner, editor, viewer, a removed member, a logged-in stranger, and a person holding an expired or already-used invite.
- **What the tests check:**
  - Each person sees exactly what they should.
  - Strangers can't sign up, create a family, or add themselves to one.
  - Viewers can't invite anyone or edit anything.
  - Editors can't change other people's memories.
  - A removed member loses access immediately.
  - The last owner can't be removed.
  - Photo files obey the same rules.
  - App users can't read the heartbeat table.
- **Turn on the safety nets:** branch protection (no bypassing), Vercel Deployment Checks, and the production area with your Approve button. Add a check that flags database changes which remove or rename things, so they get a second look for backward-compatibility.
- Run the failing-test demonstration.
- Add your children and their birthdates.
- **Phone check:** see your child's name in the app, look at the screenshots of the blocked release, and see the green ✓ on GitHub.

### Step 4: Post, edit and delete memories, with location removed
- Pick photo(s), write a note, choose the date (it's filled in from the photo), tick which children are in it, and choose Private or Family. You can edit any of these later, and delete with an "Are you sure?" confirmation.
- **How location is removed:** the phone reads the photo's date, then redraws the photo as a fresh image. GPS and other hidden details don't survive the redraw, so they never leave your phone. A test also checks uploaded files for any leftover location data.
- **Phone check:** post a real photo, edit it, and delete a test post. Download a photo back and look at its info in your Photos app: no location.
- **Decided during Step 4 (owner's choice):** the place a photo was taken is now kept, for a future map. It is read on the phone before the photo is cleaned, so the photo files still carry no location. It is saved separately on the memory, at full precision, with a "Remove location" button. **Only the owner and editors can see it; viewers never can**, even for Family memories. This is enforced by the database rules, with privacy tests.

### Step 5: Family sharing and removing members
- The Family page: invite someone as a viewer or editor, see who's pending and who has joined, and remove people.
- **Phone check:**
  1. Invite a second email address you own.
  2. **Open the real invitation email and code email on your phone. Neither has a sign-in link.**
  3. Log in as that person in a private browser tab. You see your Family memory but not a Private one.
  4. Remove them and refresh: they see nothing.

### Step 6: Timeline
- Newest first, grouped by month, each memory with an age label ("3 months, 2 weeks"). Tap one to open it. Filter by child.
- **Phone check:** scroll back through your posts and open one.
- **Decided during Step 6:**
  - **Small preview pictures.** The phone makes a ~480 px preview of each photo, cleaned of location and hidden details exactly like the photo itself, so the timeline doesn't download full-size photos. Previews follow the same privacy rules as the photo (`photos.thumb_path`). Photos posted before this have no preview; the timeline shows the photo itself for those.
  - Older memories load as you scroll (20 at a time). The children's list moved to its own "Children" page; the timeline has a filter button per child.

### Step 7: Nightly job: backups, heartbeat, alerts
Every night, in this order:
1. Copy new photos and a full database export from the family project to the private R2 bucket. The export goes through the session pooler. Deleted items are purged after 30 days.
2. **Write a small heartbeat row to *both* Supabase projects.** Supabase pauses free projects after about a week without activity, and the test project especially could otherwise fall asleep. Only the last 30 heartbeat rows are kept.
3. Delete the accounts behind expired, unused invites.
4. Ping Healthchecks.io: "done".

**Alerts:** if any part fails, or the job doesn't run at all, Healthchecks.io emails you within a day. GitHub also emails you about failed runs.

**Drills:**
- A practice **restore** into the test project.
- A deliberate failure: I break a backup key on purpose so you receive the alert.

**Phone check:** see today's backup folder in Cloudflare, the heartbeat rows in both projects, and the alert email.

**Decided during Step 7:**
- **The nightly job runs unattended** from its own GitHub environment, `nightly`, which only the main branch may use (an Approve every night isn't practical). Database releases still need your Approve.
- **Backup layout in R2:** `photos/` (a copy of every photo file), `deleted/<date>/` (photo files deleted in the app, kept 30 days), `daily/<date>/` (nightly database exports, kept 30 days), `pre-release/` (exports taken before each release, kept 90 days). Only new photos are copied each night, to stay within Supabase's free download allowance.
- **Safety stop:** if more than a fifth of the backed-up photos (and more than 10) seem deleted in one night, the job changes nothing and alerts you.
- **Expired invitations:** the nightly job deletes the login accounts behind invitations that expired unused; the invitation itself stays listed so you can still tap "Send again".
- **Restore drill:** restores the newest backup into a throwaway database inside the GitHub job, never into the test project (that would put real family data there). It checks the numbers match the live database, the privacy rules came back, and every photo file is in the backup. It runs every Sunday, and on request.
- **Failure drill:** started by hand ("practice-failure"), it fails on purpose without breaking any key.

---

## Draft `CLAUDE.md` (written in Step 1)
```
# Family memories app: rules for anyone changing this code
This repository is PUBLIC. Never add names, emails, the family name,
children's names, the domain, photos, or any keys. Those live only in
Vercel/GitHub secrets or the database. Jobs log counts, never contents.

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
- A memory's place (read from its photo on the device) is stored only in
  memory_locations: owners and editors can see it, viewers never can, and
  it can be removed. (Owner's decision, Step 4.)

## The real family project ("memories-family")
- ONLY two things may touch it: the approved GitHub release pipeline
  (database releases and the nightly job, behind the owner's Approve),
  and the one-time setup script, which the owner runs themselves.
- Never connect to it, query it, or run scripts or tests against it
  from anywhere else, including a developer's or AI assistant's session.
  Development and tests use "memories-test" or a local database.

## How to change things
- Privacy is enforced in the database (Row-Level Security), not just the UI.
- Every database change is a migration file in supabase/migrations/,
  with privacy tests added or updated in the same change.
- Migrations must be backward-compatible: the currently live app must
  keep working after the migration runs. Add first; remove or rename
  only in a later change, once no live code uses the old thing.
- GitHub Actions connects to Supabase via the session pooler (IPv4).
- All checks must pass before merging; never disable or skip tests.
```

---

## Where I still disagree or would adjust (your call)
1. **Daily reminders aren't in version 1, though they were one of your main goals.** I'd make them the first thing after version 1. Note that they'd count against Resend's 100-a-day cap, which is fine for a few people.
2. **Sharing is only Private or Family in version 1.** The group tables and their tests are built now, so groups come cheaply later.
3. **Photos are stored resized, not as full originals.** The Step 1 measurements will confirm this before we commit to it.
4. **No offline mode in version 1.** It's better added together with phone notifications.
5. **A public repository is a sound choice, but it needs ongoing care.** The personal-info check and secret masking catch most mistakes, but not everything. For example, a commit message mentioning a child's name stays visible in the history forever, even after it's fixed. If that ever worries you, switching to private + GitHub Pro ($4/month) later is easy. On Pro, the Approve button becomes "only you can start the release job".

## After version 1

### Daily reminders (built)
- Owners and editors (the people who can post) can turn on one reminder email a day, on the new **Reminders** page. They choose the hour (in the family's time zone, Singapore) and whether to skip days they've already posted. Off unless switched on.
- Each person sees and changes only their own setting; nobody else, not even the owner, can see it. Viewers can't turn reminders on. Enforced by the database, with privacy tests.
- Vercel's free **Schedules** calls the app once an hour (within about 15 minutes of the hour). The call must carry a secret password (`CRON_SECRET`), so nobody else can trigger emails. A reminder is marked sent before the email goes out, so a repeated call never sends twice.
- The email has no sign-in link, only the app's address. Each reminder counts toward Resend's 100 emails a day.

### "On this day" (built)
- At the top of the home screen: memories from today's date in earlier years ("1 year ago", "3 years ago"), with the children's ages then. Memories from 29 February appear on 28 February in other years.
- Follows the usual rules: viewers only ever see Family memories there. Hidden while the timeline is filtered to one child.

### Reactions (built)
- Everyone in the family, viewers included, can tap ❤️ 😍 😂 🥹 👏 on any memory they can see (on the memory's page); the timeline shows the counts.
- Rules (enforced by the database, with privacy tests): only on memories you can see; only as yourself; you can take back only your own; reactions can't be edited; a removed member's reactions go with them; deleting a memory deletes its reactions.
- Each memory's page says who reacted ("❤️ You, Dad, Grandma"); timeline cards show counts only.

### Member names (built)
- The owner gives each member an optional name ("Grandma", up to 40 characters) on the Family page, or when inviting (the name comes with them when they join). No separate "your name" page: only the owner sets names (owner's choice, to avoid bloat).
- Everyone in the family sees the names; nobody outside it does. Email addresses stay visible to the owner only. Unnamed people show as "Someone". Enforced by the database, with privacy tests.

### Bottom bar and look (built)
- A bar along the bottom: **Home**, a round **+** to post (owners and editors only) and **More** (Children, Reminders, Family and Background, each shown only to those who can use it, and Sign out). Hidden while writing or editing a memory.
- A softer look: rounder corners, and a faint print of hearts, stars and dots (`public/print.svg`).
- **Background** (under More): Peach (default), Bubblegum, Mint or Lavender. Each person's choice is kept on their own device, not in the database, so it needs no privacy rules.
- Later: swap the print for proper artwork (e.g. a freely licensed emoji set such as ponies, baby dinosaurs and paw prints, or a bought pattern pack). Hand-drawn-in-code animals were tried and rejected.

### Search and month slider (built)
- **Search** (🔍 at the top of the home screen): finds memories whose note has every word typed, in any case ("beach sand"). It searches through the same database rules as the timeline, so it can only find memories that person could already see: viewers never find Private ones. Nothing is stored about what was searched. No database change.
- **Month slider** down the right-hand edge of the timeline (once there are 3 or more months): drag it and a bubble shows the month and how many memories it has; let go to jump there. A month already loaded is scrolled to; otherwise the timeline restarts from that month ("From March 2024 back · Back to newest") and keeps loading older ones as you scroll. It moves only by month, evenly spaced, newest at the top. It fetches only the dates of the memories (a few bytes each), not the memories themselves.

### Videos and voice notes (built)
- **Posting:** "Add photos or videos" opens the phone's usual picker (photos and videos together); "🎙 Record a voice note" records in the app (tap Stop, or it stops at 2:00), with a player to check it before posting.
- **Limits:** up to 10 photos and videos per memory, of which up to 3 videos of up to 1 minute each; one voice note of up to 2 minutes. A longer video is refused with its length and how to trim it in Photos. Enforced by the database too.
- **Privacy:** videos and voice notes are rows in the photos table, so they follow exactly the same rules (viewers: Family memories only; editors: only their own memories). Privacy tests cover both.
- **Location:** the phone reads a video's date and place (saved separately, owners and editors only, as for photos), then wipes the boxes inside the file that hold the location and camera details, without re-encoding, and checks nothing is left. A small preview picture is drawn from one frame. Voice notes are recorded in the app and carry no location.
- **Storage:** voice notes (about 0.5 MB a minute) sit in the Supabase photos bucket. Videos sit in a separate private Cloudflare R2 bucket (free up to 10 GB, then about $0.015 per GB a month, nothing to pay for watching). Phones upload straight to it with a 10-minute link that only accepts that exact file; watching uses 10-minute links too, refreshed automatically if one runs out mid-way. Videos are switched off until the bucket's settings are in Vercel.
- **Backups:** the nightly job copies new videos to `videos/` in the backup bucket and keeps deleted ones 30 days; the restore drill checks every video is backed up.

## Later (not in version 1)
A map of memories, and browsing by place · group sharing · comments · monthly recaps (paused: email on the 1st with counts and note snippets, no photos; anyone can switch it on, viewers included, and each person hears only about memories they can see) · export/download everything · age slider and "then vs. now" · time capsules · offline mode and phone notifications.

**For future consideration: opening the app to other families.** Today it is built for one family. Letting others sign up would need, at least:
- Rethinking the invite-only rules: today "no code may create a family except the one-time setup script" and public sign-up is off (see CLAUDE.md). A sign-up flow that creates a family per new owner, with its own privacy tests (one family must never see another's: the database already checks this on every table).
- Abuse protection (bot sign-ups, spam invitations) and email limits: Resend's free plan is 100 emails a day across everyone.
- Costs: Supabase and Vercel free plans won't cover many families' photos; Supabase Pro is about $25/month, plus storage. Probably a paid plan for families.
- Legal basics: a privacy policy and terms, data deletion on request, and care with children's data (e.g. COPPA in the US, GDPR in Europe, PDPA in Singapore).
- Support, backups and restores per family, and a way for a family to export or delete everything.

## How everything is checked
- **Privacy tests** on every change. They cover invite-only, all the roles, member removal, photo files and the heartbeat table.
- **The personal-info and secret scan** on every change.
- **Small logic tests:** age labels and the date read from photos.
- **The no-location test** on uploaded photos.
- **The flag for database changes** that remove or rename things.
- **A phone-sized robot test** (Playwright) against the *test* project: code login → post, edit and delete → invite a viewer → the viewer sees only Family → remove the viewer, who then sees nothing. Screenshots are sent to you.
- **Demonstrations:** a failing test blocking a release, a backup restore, and a backup-failure alert.
- **Your phone check** at the end of every step, including the real invitation email.

## What I checked, and what still needs confirming
- **GitHub plans (from GitHub's docs):**
  - On the free plan, private repositories get no branch protection or rulesets.
  - Production areas and their secrets need Pro for private repositories.
  - The required-reviewer Approve button is public-only even on Pro.

  Hence the public repository.
- **Supabase invites (from Supabase's docs):** the invite email builds a sign-in link from the invite's token. Hence our own invitation email.
- **Not yet confirmed:** I couldn't open the docs sites themselves from this environment, only search summaries of them. In Step 0 we'll confirm these on the live dashboards:
  - the exact session-pooler address,
  - Resend's current limits and its Tokyo region,
  - the R2 location setting.

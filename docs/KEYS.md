# Where the secret keys live

Names only. Values are never written in this repository.
This page is filled in as each key is created (Steps 0–7 of docs/PLAN.md).

| Name | Where it is stored | What it's for | How to replace it |
|---|---|---|---|
| `PERSONAL_WORDS` | GitHub → Settings → Secrets and variables → Actions | Personal words the `personal-info` check blocks (one per line) | Edit the secret; no other change needed |
| `NEXT_PUBLIC_APP_NAME` | Vercel → Project → Settings → Environment Variables | The name shown on the home screen (not secret, but personal) | Edit it and redeploy |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Vercel (per environment); GitHub environments `test` and `production` | App connection; release checks that public sign-up is off | Supabase → Project Settings → API Keys; update both places |

## Vercel server settings (Project → Settings → Environment Variables, tick "Sensitive")

Used only on Vercel's server, never sent to phones.

| Name | Environments | What it's for | How to replace it |
|---|---|---|---|
| `SUPABASE_SECRET_KEY` | Production: the **family** project's key. Preview + Development: the **test** project's key. | Family page: creates an invited person's account (Supabase sends nothing), deletes accounts no family uses any more | Supabase → Project Settings → API Keys → create a new secret key, update it in Vercel, redeploy, then delete the old key |
| `RESEND_API_KEY` | Production, Preview | Sends invitation emails from our domain | Resend → API Keys → create a key with "Sending access" for our domain only; update Vercel; delete the old key |
| `EMAIL_FROM` | Production, Preview | The sender, e.g. `AppName <hello@our-domain>` (not secret, but personal) | Edit it |
| `CRON_SECRET` | Production | The password Vercel's hourly schedule sends to `/api/reminders`, so nobody else can trigger reminder emails. A random string of 32+ characters. | Generate a new random string, update it in Vercel, redeploy |
| `VIDEO_BUCKET_URL` | Production | The private video bucket's S3 address, `https://<account id>.r2.cloudflarestorage.com/<bucket>` (Cloudflare → R2 → the bucket → Settings → S3 API). Without it, videos are switched off. | Only changes if the bucket is replaced |
| `VIDEO_ACCESS_KEY_ID`, `VIDEO_SECRET_ACCESS_KEY` | Production | A Cloudflare R2 token with "Object Read & Write" on the **video bucket only**. The server uses it to hand out 10-minute upload and watch links, and to delete videos. Never sent to phones. | Cloudflare → R2 → Manage API tokens → create a new one for the video bucket, update Vercel (and the `nightly` environment), redeploy, then delete the old token |

## GitHub environments (Settings → Environments)
Each environment has its own copy of these names. `test` holds the test
project's values; `production` holds the family project's and needs the
owner's Approve. Only `main` may use either.

| Name | Environments | What it's for | How to replace it |
|---|---|---|---|
| `DB_URL` | test, production | Session-pooler connection string (includes the database password). Used to back up and apply database changes. | Supabase → Project Settings → Database → Reset password, then copy the Session pooler string from Connect |
| `SUPABASE_URL` | test, production | Project address | Supabase → Connect |
| `SUPABASE_PUBLISHABLE_KEY` | test, production | Checks public sign-up is off | Supabase → Project Settings → API Keys |
| `SUPABASE_SECRET_KEY` | production | One-time setup only: creates the owner's account | Supabase → API Keys → create a new secret key, update it here, delete the old one |
| `OWNER_EMAIL`, `FAMILY_NAME` | production | One-time setup only | Edit the secret |
| `R2_ACCOUNT_ID`, `R2_BUCKET` | production | Where backups go | Cloudflare → R2 |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | production | Write backups to the private bucket only | Cloudflare → R2 → Manage API tokens → roll the token |

## The nightly job's settings (GitHub → Settings → Environments → `nightly`)
A separate environment so the nightly job can run unattended. It needs no
Approve, so it is locked instead: **Deployment branches: `main` only**.
Values are copies of the family project's ones above.

| Name | What it's for | How to replace it |
|---|---|---|
| `DB_URL` | Heartbeat, invitation clean-up, database backup | As `DB_URL` above (update `production` too) |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Download photo files to back them up | As above (update `production` and Vercel too) |
| `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Write, list and tidy the private backup bucket | As above (update `production` too) |
| `HEALTHCHECK_URL` | The Healthchecks.io ping address ("done" / "failed") | Healthchecks.io → the check → copy its ping URL. Harmless if leaked. |
| `VIDEO_BUCKET_URL`, `VIDEO_ACCESS_KEY_ID`, `VIDEO_SECRET_ACCESS_KEY` | Copy new videos into the backup bucket (`videos/`), and keep deleted ones aside 30 days. Optional until videos are switched on. | The same values as in Vercel |


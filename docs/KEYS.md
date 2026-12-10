# Where the secret keys live

Names only. Values are never written in this repository.
This page is filled in as each key is created (Steps 0–7 of docs/PLAN.md).

| Name | Where it is stored | What it's for | How to replace it |
|---|---|---|---|
| `PERSONAL_WORDS` | GitHub → Settings → Secrets and variables → Actions | Personal words the `personal-info` check blocks (one per line) | Edit the secret; no other change needed |
| `NEXT_PUBLIC_APP_NAME` | Vercel → Project → Settings → Environment Variables | The name shown on the home screen (not secret, but personal) | Edit it and redeploy |

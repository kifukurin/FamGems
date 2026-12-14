#!/usr/bin/env bash
# Fails unless public sign-up is OFF in the Supabase project.
# Needs: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY
set -euo pipefail
v=$(curl -sS --fail "$SUPABASE_URL/auth/v1/settings" -H "apikey: $SUPABASE_PUBLISHABLE_KEY" | jq -r '.disable_signup')
if [ "$v" = "true" ]; then echo "Public sign-up is off."; else echo "Public sign-up is ON. Turn it off in Supabase before releasing."; exit 1; fi

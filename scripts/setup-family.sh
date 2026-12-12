#!/usr/bin/env bash
# One-time family setup: creates the owner's account and the family.
#
# Run ONLY through the "One-time family setup" GitHub workflow, which the
# owner starts and approves themselves. It refuses to run if a family exists.
# It never prints the email or family name (they come from secrets).
#
# Needs: DB_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, OWNER_EMAIL, FAMILY_NAME
set -euo pipefail

for v in DB_URL SUPABASE_URL SUPABASE_SECRET_KEY OWNER_EMAIL FAMILY_NAME; do
  if [ -z "${!v:-}" ]; then echo "Missing setting: $v"; exit 1; fi
done

email=$(printf '%s' "$OWNER_EMAIL" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')
sql() { psql "$DB_URL" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }

# 1. Refuse if a family already exists.
if [ "$(sql -c 'select count(*) from public.families')" != "0" ]; then
  echo "A family already exists. Nothing was changed."
  exit 1
fi

# 2. Create the owner's login account. No email is sent; the owner later
#    signs in with a 6-digit code.
body=$(jq -n --arg e "$email" '{email: $e, email_confirm: true}')
code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$SUPABASE_URL/auth/v1/admin/users" \
  -H "apikey: $SUPABASE_SECRET_KEY" -H "Content-Type: application/json" --data-binary "$body")
case "$code" in
  200|201) echo "Owner account created." ;;
  422) echo "Owner account already existed; using it." ;;
  *) echo "Creating the owner account failed (HTTP $code)."; exit 1 ;;
esac

# 3. Create the family with the owner as its first member.
#    Values are passed as psql variables, so they are never part of the command text.
result=$(sql -v email="$email" -v family="$FAMILY_NAME" <<'SQL'
select private.setup_family(
  (select id from auth.users where lower(email) = :'email'),
  :'family');
select count(*) from public.family_members where role = 'owner';
SQL
)
echo "Family created with $(printf '%s' "$result" | tail -n 1) owner(s)."

#!/usr/bin/env bash
# Exports the whole database (roles, structure, data) and saves it, packed,
# to the private R2 bucket at the key given, e.g.
#   scripts/backup-database.sh daily/2026-12-15/database.tar.gz
#
# Needs: DB_URL, R2_BUCKET, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and
# R2_ACCOUNT_ID (or R2_ENDPOINT, for local testing). Prints sizes only.
set -euo pipefail
key="$1"
for v in DB_URL R2_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; do
  [ -n "${!v:-}" ] || { echo "Missing backup setting: $v"; exit 1; }
done
endpoint="${R2_ENDPOINT:-https://${R2_ACCOUNT_ID:?Missing backup setting: R2_ACCOUNT_ID}.r2.cloudflarestorage.com}"
export AWS_DEFAULT_REGION="${R2_REGION:-auto}"
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/db"
npx supabase db dump --remote="$DB_URL" --role-only -f "$work/db/roles.sql"
npx supabase db dump --remote="$DB_URL" -f "$work/db/schema.sql"
npx supabase db dump --remote="$DB_URL" --data-only --use-copy -f "$work/db/data.sql"
# A dump that's nearly empty means something went wrong: don't save it as a backup.
[ "$(stat -c %s "$work/db/data.sql")" -gt 1000 ] || { echo "The data export is unexpectedly empty; not saving it."; exit 1; }
tar czf "$work/backup.tar.gz" -C "$work/db" .
aws s3 cp "$work/backup.tar.gz" "s3://$R2_BUCKET/$key" --endpoint-url "$endpoint" --only-show-errors
echo "Database backup saved: $key ($(stat -c %s "$work/backup.tar.gz") bytes)"

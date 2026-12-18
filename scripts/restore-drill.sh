#!/usr/bin/env bash
# Restore drill: proves last night's backup can actually be brought back.
#
#   1. Downloads the newest nightly database export from the private R2 bucket.
#   2. Restores it into a brand-new, empty database that exists only inside
#      this job (never into the test or family project), then throws it away.
#   3. Checks the restored database: the tables are there, the privacy rules
#      are switched on, and the numbers match the live database.
#   4. Checks every photo file the restored database expects is in the backup.
#
# Prints counts only. Needs the same settings as the nightly job.
set -euo pipefail
for v in DB_URL R2_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; do
  [ -n "${!v:-}" ] || { echo "Missing setting: $v"; exit 1; }
done
endpoint="${R2_ENDPOINT:-https://${R2_ACCOUNT_ID:?Missing setting: R2_ACCOUNT_ID}.r2.cloudflarestorage.com}"
export AWS_DEFAULT_REGION="${R2_REGION:-auto}"
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
s3() { aws "$@" --endpoint-url "$endpoint"; }
here=$(cd "$(dirname "$0")/.." && pwd)

work=$(mktemp -d)
drill="$work/project"
cleanup() {
  npx supabase stop --no-backup --workdir "$drill" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

# 1. The newest nightly export.
key=$(s3 s3api list-objects-v2 --bucket "$R2_BUCKET" --prefix daily/ \
  --query 'reverse(sort_by(Contents[?ends_with(Key, `database.tar.gz`)], &Key))[0].Key' --output text)
[ -n "$key" ] && [ "$key" != "None" ] || { echo "No nightly backup found."; exit 1; }
echo "Restoring: $key"
s3 s3 cp "s3://$R2_BUCKET/$key" "$work/backup.tar.gz" --only-show-errors
mkdir "$work/db" && tar xzf "$work/backup.tar.gz" -C "$work/db"

# 2. A fresh, empty project (no migrations) on its own ports, used only here.
mkdir -p "$drill/supabase"
sed -e 's/"project_id": *"[^"]*"/"project_id": "restore-drill"/' -e 's/543\([0-9][0-9]\)/553\1/g' \
  "$here/supabase/config.jsonc" > "$drill/supabase/config.jsonc"
npx supabase start --workdir "$drill" \
  -x studio,imgproxy,edge-runtime,logflare,vector,mailpit,realtime,postgres-meta,supavisor >/dev/null
fresh="postgresql://postgres:postgres@127.0.0.1:55322/postgres"
# Restoring needs full rights; fine here, as this database is thrown away.
admin="postgresql://supabase_admin:postgres@127.0.0.1:55322/postgres"
psql "$admin" -Xq -v ON_ERROR_STOP=1 --single-transaction \
  -f "$work/db/roles.sql" -f "$work/db/schema.sql" \
  -c 'set session_replication_role = replica' -f "$work/db/data.sql" >/dev/null
echo "Restored into a throwaway database."

# 3. Compare the numbers.
counts="select
  (select count(*) from public.families),
  (select count(*) from public.family_members),
  (select count(*) from public.children),
  (select count(*) from public.memories),
  (select count(*) from public.photos),
  (select count(*) from storage.objects where bucket_id = 'photos')"
IFS='|' read -r f1 m1 c1 me1 p1 o1 < <(psql "$fresh" -XAtq -c "$counts")
IFS='|' read -r f2 m2 c2 me2 p2 o2 < <(psql "$DB_URL" -XAtq -c "$counts")
printf '%-16s %9s %6s\n' "" restored live
printf '%-16s %9s %6s\n' families "$f1" "$f2" members "$m1" "$m2" children "$c1" "$c2" \
  memories "$me1" "$me2" photos "$p1" "$p2" "photo files" "$o1" "$o2"
fail=0
[ "$f1" -ge 1 ] && [ "$m1" -ge 1 ] || { echo "FAIL: the restored database has no family."; fail=1; }
[ "$me2" -eq 0 ] || [ "$me1" -gt 0 ] || { echo "FAIL: no memories were restored."; fail=1; }
# Allow for what was posted or deleted since last night, but not a big gap.
for pair in "$me1 $me2" "$p1 $p2"; do
  set -- $pair
  [ $(( ($1 - $2) * ($1 - $2) )) -le $(( ($2 / 5 + 10) * ($2 / 5 + 10) )) ] || {
    echo "FAIL: restored and live numbers differ too much."; fail=1; }
done
unprotected=$(psql "$fresh" -XAtq -c "select count(*) from pg_tables where schemaname = 'public' and not rowsecurity")
policies=$(psql "$fresh" -XAtq -c "select count(*) from pg_policies where schemaname in ('public', 'storage')")
echo "Tables without privacy rules: $unprotected. Privacy rules restored: $policies."
[ "$unprotected" -eq 0 ] && [ "$policies" -gt 0 ] || { echo "FAIL: privacy rules did not come back."; fail=1; }

# 4. Every photo file the restored database expects must be in the backup
#    (in photos/, or in deleted/ if it was deleted since last night).
#    Voice notes are files in the same bucket; videos are backed up under
#    videos/ (from their own bucket, see scripts/nightly-photos.mts).
{ psql "$fresh" -XAtq -c "select name from storage.objects where bucket_id = 'photos'"
  psql "$fresh" -XAtq -c "select 'videos/' || storage_path from public.photos where kind = 'video'"
} | sort -u > "$work/expected"
{ s3 s3api list-objects-v2 --bucket "$R2_BUCKET" --prefix photos/ --query 'Contents[].Key' --output text
  s3 s3api list-objects-v2 --bucket "$R2_BUCKET" --prefix videos/ --query 'Contents[].Key' --output text
  s3 s3api list-objects-v2 --bucket "$R2_BUCKET" --prefix deleted/ --query 'Contents[].Key' --output text
} | tr '\t' '\n' | grep -v '^None$' | sed -E 's#^photos/##; s#^deleted/[0-9-]{10}/##' | sort -u > "$work/have"
missing=$(comm -23 "$work/expected" "$work/have" | wc -l)
echo "Photo, video and voice files expected: $(wc -l < "$work/expected"). Missing from the backup: $missing."
[ "$missing" -eq 0 ] || { echo "FAIL: some files are not backed up."; fail=1; }

# One photo, downloaded back, must be a real JPEG.
sample=$(grep '\.jpg$' "$work/have" | grep -v '^videos/' | head -n 1)
if [ -n "$sample" ]; then
  s3 s3 cp "s3://$R2_BUCKET/photos/$sample" "$work/sample.jpg" --only-show-errors 2>/dev/null \
    || s3 s3 cp "s3://$R2_BUCKET/$(s3 s3api list-objects-v2 --bucket "$R2_BUCKET" --prefix deleted/ --query 'Contents[0].Key' --output text)" "$work/sample.jpg" --only-show-errors
  [ "$(head -c 2 "$work/sample.jpg" | od -An -tx1 | tr -d ' ')" = "ffd8" ] \
    && echo "A photo downloaded back from the backup opens as a JPEG." \
    || { echo "FAIL: a backed-up photo is not a JPEG."; fail=1; }
fi

[ "$fail" -eq 0 ] && echo "Restore drill passed." || { echo "Restore drill FAILED."; exit 1; }

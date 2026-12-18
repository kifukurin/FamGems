// Nightly photo backup: copies new photo files from the app's storage to the
// private R2 bucket, moves files deleted in the app into deleted/<today>/,
// and removes backup files past their keep time (see lib/backup-plan.ts).
//
// Prints counts only, never file names or contents.
//
// Needs: DB_URL (lists the files), SUPABASE_URL + SUPABASE_SECRET_KEY
// (downloads them), R2_BUCKET, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, and
// R2_ACCOUNT_ID (or R2_ENDPOINT, for local testing).
//
// Photo and voice note files come from the app's "photos" bucket. Videos
// live in their own private bucket; with VIDEO_BUCKET_URL,
// VIDEO_ACCESS_KEY_ID and VIDEO_SECRET_ACCESS_KEY (the same as the app's)
// they are copied to videos/ the same way.
import { execFileSync } from "node:child_process";
import {
  CopyObjectCommand, DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client,
} from "@aws-sdk/client-s3";
import { createClient } from "@supabase/supabase-js";
import { KEEP_DAYS, expiredKeys, isSafePhotoPath, planPhotos, tooManyDeleted } from "../lib/backup-plan.ts";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing setting: ${name}`);
  return v;
}

const bucket = need("R2_BUCKET");
const endpoint = process.env.R2_ENDPOINT ?? `https://${need("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`;
const r2 = new S3Client({
  endpoint,
  region: process.env.R2_REGION ?? "auto",
  forcePathStyle: true,
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});
const supabase = createClient(need("SUPABASE_URL"), need("SUPABASE_SECRET_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const today = new Date().toISOString().slice(0, 10);

async function listBackup(prefix: string, client = r2, from = bucket): Promise<string[]> {
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: from, Prefix: prefix, ContinuationToken: token }));
    for (const o of page.Contents ?? []) if (o.Key) keys.push(o.Key);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

async function removeKeys(keys: string[]) {
  for (let i = 0; i < keys.length; i += 1000) {
    const res = await r2.send(new DeleteObjectsCommand({
      Bucket: bucket,
      Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true },
    }));
    if (res.Errors?.length) throw new Error(`${res.Errors.length} backup files could not be removed`);
  }
}

// Runs fn over items, a few at a time.
async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

// 1. What the app has now (names only, straight from the database).
const appFiles = execFileSync("psql", [need("DB_URL"), "-XAtq", "-v", "ON_ERROR_STOP=1",
  "-c", "select name from storage.objects where bucket_id = 'photos' order by name"], { encoding: "utf8" })
  .split("\n").filter(Boolean);
const unsafe = appFiles.filter((f) => !isSafePhotoPath(f)).length;
if (unsafe) throw new Error(`${unsafe} photo files have an unexpected name; stopping so they can be checked`);

// 2. What the backup has.
const backedUp = (await listBackup("photos/")).map((k) => k.slice("photos/".length));
const plan = planPhotos(appFiles, backedUp);
if (tooManyDeleted(plan.retire.length, backedUp.length)) {
  throw new Error(`${plan.retire.length} of ${backedUp.length} backed-up photos are missing from the app. ` +
    "That's too many for one night, so nothing was changed. Please check before the next run.");
}

// 3. Copy the new ones.
let bytes = 0;
await eachLimited(plan.copy, 6, async (name) => {
  const { data, error } = await supabase.storage.from("photos").download(name);
  if (error || !data) throw new Error("A photo file could not be downloaded");
  const body = new Uint8Array(await data.arrayBuffer());
  bytes += body.length;
  const type = name.endsWith(".m4a") ? "audio/mp4" : name.endsWith(".webm") ? "audio/webm" : "image/jpeg";
  await r2.send(new PutObjectCommand({ Bucket: bucket, Key: `photos/${name}`, Body: body, ContentType: type }));
});

// 4. Keep deleted ones aside for 30 days.
await eachLimited(plan.retire, 6, async (name) => {
  await r2.send(new CopyObjectCommand({
    Bucket: bucket, Key: `deleted/${today}/${name}`, CopySource: `${bucket}/photos/${encodeURI(name)}`,
  }));
});
await removeKeys(plan.retire.map((n) => `photos/${n}`));

// 4b. Videos: the same, from their own bucket, into videos/.
let videoLine = "Videos: not set up for backup (no VIDEO_BUCKET_URL).";
const videoUrl = process.env.VIDEO_BUCKET_URL?.replace(/\/+$/, "");
if (videoUrl) {
  // ".../<bucket>": the bucket is the last part, the address the rest.
  const videoBucket = videoUrl.slice(videoUrl.lastIndexOf("/") + 1);
  const videos = new S3Client({
    endpoint: videoUrl.slice(0, videoUrl.lastIndexOf("/")),
    region: process.env.VIDEO_REGION || "auto",
    forcePathStyle: true,
    credentials: { accessKeyId: need("VIDEO_ACCESS_KEY_ID"), secretAccessKey: need("VIDEO_SECRET_ACCESS_KEY") },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const inApp = await listBackup("", videos, videoBucket);
  const odd = inApp.filter((f) => !isSafePhotoPath(f)).length;
  if (odd) throw new Error(`${odd} video files have an unexpected name; stopping so they can be checked`);
  const videoBackup = (await listBackup("videos/")).map((k) => k.slice("videos/".length));
  const vplan = planPhotos(inApp, videoBackup);
  if (tooManyDeleted(vplan.retire.length, videoBackup.length)) {
    throw new Error(`${vplan.retire.length} of ${videoBackup.length} backed-up videos are missing from the app. ` +
      "That's too many for one night, so nothing was changed. Please check before the next run.");
  }
  let vbytes = 0;
  await eachLimited(vplan.copy, 2, async (name) => {
    const got = await videos.send(new GetObjectCommand({ Bucket: videoBucket, Key: name }));
    const body = await got.Body!.transformToByteArray();
    vbytes += body.length;
    await r2.send(new PutObjectCommand({ Bucket: bucket, Key: `videos/${name}`, Body: body, ContentType: got.ContentType ?? "video/mp4" }));
  });
  await eachLimited(vplan.retire, 6, async (name) => {
    await r2.send(new CopyObjectCommand({
      Bucket: bucket, Key: `deleted/${today}/videos/${name}`, CopySource: `${bucket}/videos/${encodeURI(name)}`,
    }));
  });
  await removeKeys(vplan.retire.map((n) => `videos/${n}`));
  videoLine = `Videos in the app: ${inApp.length}. Newly backed up: ${vplan.copy.length} (${(vbytes / 1_048_576).toFixed(1)} MB). ` +
    `Deleted in the app, kept aside for ${KEEP_DAYS} days: ${vplan.retire.length}`;
}

// 5. Remove backup files past their keep time.
const old = expiredKeys([
  ...await listBackup("deleted/"), ...await listBackup("daily/"), ...await listBackup("pre-release/"),
], today);
await removeKeys(old);

console.log(`Photos in the app: ${appFiles.length}`);
console.log(`Newly backed up: ${plan.copy.length} (${(bytes / 1_048_576).toFixed(1)} MB)`);
console.log(`Deleted in the app, kept aside for ${KEEP_DAYS} days: ${plan.retire.length}`);
console.log(videoLine);
console.log(`Old backup files removed: ${old.length}`);

import "server-only";
import { AwsClient } from "aws4fetch";

// Video files live in a private Cloudflare R2 bucket (free storage up to
// 10 GB, and nothing to pay when they're watched). Phones never get the
// bucket's key: this server hands out short-lived links instead, and only
// after the database has said yes (see app/memories/actions.ts and
// lib/memories.ts, which look the video up as the signed-in person, so the
// database's privacy rules decide who may upload or watch).
//
// Settings (Vercel, server side only; see docs/KEYS.md):
//   VIDEO_BUCKET_URL         the bucket's S3 address, "https://<account>.r2.cloudflarestorage.com/<bucket>"
//   VIDEO_ACCESS_KEY_ID      a key that can only read and write this one bucket
//   VIDEO_SECRET_ACCESS_KEY
//   VIDEO_REGION             optional; "auto" for R2
// Without them, videos are switched off and the app says so.

export const WATCH_SECONDS = 600; // like photo links (see CLAUDE.md)
const UPLOAD_SECONDS = 600;

function bucket() {
  const url = process.env.VIDEO_BUCKET_URL?.replace(/\/+$/, "");
  const accessKeyId = process.env.VIDEO_ACCESS_KEY_ID;
  const secretAccessKey = process.env.VIDEO_SECRET_ACCESS_KEY;
  if (!url || !accessKeyId || !secretAccessKey) return null;
  return {
    url,
    client: new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: process.env.VIDEO_REGION || "auto" }),
  };
}

export const videosReady = () => bucket() !== null;

// Keys come from the database (they look like "<family>/<memory>/<name>.mp4"),
// never straight from a phone; this is a last check all the same.
const SAFE_KEY = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp4|mov)$/;
function objectUrl(url: string, key: string) {
  if (!SAFE_KEY.test(key)) throw new Error("unexpected video name");
  return `${url}/${key}`;
}

async function presign(method: "GET" | "PUT", key: string, seconds: number, headers?: Record<string, string>) {
  const b = bucket();
  if (!b) return null;
  const url = new URL(objectUrl(b.url, key));
  url.searchParams.set("X-Amz-Expires", String(seconds));
  // allHeaders: the size and type are part of the signature, so the phone
  // can upload only the file it said it would.
  const signed = await b.client.sign(url.toString(), { method, headers, aws: { signQuery: true, allHeaders: true } });
  return signed.url;
}

/** A link the phone can upload exactly this file to, for 10 minutes. */
export function uploadLink(key: string, contentType: string, bytes: number) {
  return presign("PUT", key, UPLOAD_SECONDS, { "content-type": contentType, "content-length": String(bytes) });
}

/** A link to watch the video, for 10 minutes. */
export function watchLink(key: string) {
  return presign("GET", key, WATCH_SECONDS);
}

/** Which of these videos have finished uploading. */
export async function uploaded(keys: string[]): Promise<Set<string>> {
  const b = bucket();
  const done = new Set<string>();
  if (!b) return done;
  await Promise.all(keys.map(async (key) => {
    const res = await b.client.fetch(objectUrl(b.url, key), { method: "HEAD" }).catch(() => null);
    if (res?.ok) done.add(key);
  }));
  return done;
}

/** Deletes video files (after their rows are gone). Missing files are fine. */
export async function removeVideos(keys: string[]): Promise<boolean> {
  const b = bucket();
  if (!b || !keys.length) return true;
  const results = await Promise.all(keys.map((key) =>
    b.client.fetch(objectUrl(b.url, key), { method: "DELETE" }).then((r) => r.ok || r.status === 404).catch(() => false)));
  return results.every(Boolean);
}

// Measures how big photos become after the app's resizing, and estimates
// how many fit in Supabase's free 1 GB.
//
// Usage: node scripts/measure-photos.mjs <folder-of-jpegs>
// Prints only numbers (photo #1, #2...), never file names.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const folder = process.argv[2];
if (!folder) {
  console.error("Usage: node scripts/measure-photos.mjs <folder>");
  process.exit(1);
}
const files = readdirSync(folder).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
if (files.length === 0) {
  console.error("No JPEG/PNG/WebP photos found. (HEIC must be converted to JPEG first.)");
  process.exit(1);
}

// Turn the app's TypeScript resize function into plain browser JavaScript.
const src = readFileSync(new URL("../lib/resize-photo.ts", import.meta.url), "utf8");
const js = ts
  .transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } })
  .outputText.replace(/^export /gm, "");

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent("<!doctype html><html><body></body></html>");
await page.addScriptTag({ content: js + "\nwindow.resizePhoto = resizePhoto;" });

const rows = [];
for (const [i, f] of files.entries()) {
  const bytes = readFileSync(join(folder, f));
  const r = await page.evaluate(async (b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const { blob, width, height } = await window.resizePhoto(new Blob([bin]));
    const out = new Uint8Array(await blob.arrayBuffer());
    // Look for an EXIF block ("Exif\0\0") anywhere in the output.
    const exif = [0x45, 0x78, 0x69, 0x66, 0, 0];
    let hasExif = false;
    for (let k = 0; k < out.length - 6 && !hasExif; k++) hasExif = exif.every((v, j) => out[k + j] === v);
    return { size: out.length, width, height, hasExif };
  }, bytes.toString("base64"));
  rows.push({ n: i + 1, before: bytes.length, ...r });
}
await browser.close();

const kb = (b) => Math.round(b / 1024);
const mb = (b) => (b / 1024 / 1024).toFixed(1);
console.log("| Photo | Before | After | Size after (px) | Location/EXIF left? |");
console.log("|---|---|---|---|---|");
for (const r of rows) {
  console.log(`| #${r.n} | ${mb(r.before)} MB | ${kb(r.size)} KB | ${r.width}×${r.height} | ${r.hasExif ? "YES ⚠️" : "none"} |`);
}
const avg = rows.reduce((s, r) => s + r.size, 0) / rows.length;
const avgBefore = rows.reduce((s, r) => s + r.before, 0) / rows.length;
const perGB = Math.floor((1024 * 1024 * 1024) / avg);
console.log(`\nAverage: ${mb(avgBefore)} MB before → ${kb(avg)} KB after.`);
console.log(`The free 1 GB holds about ${perGB.toLocaleString("en")} photos:`);
for (const perDay of [1, 2, 3]) {
  console.log(`- at ${perDay} photo(s) a day: about ${(perGB / perDay / 365).toFixed(1)} years`);
}

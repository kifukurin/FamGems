// Generates the app icons from one simple drawing (a sun over a hill).
// Run with: node scripts/make-icons.mjs
import sharp from "sharp";

const svg = (size) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#f6efe6"/>
  <circle cx="256" cy="210" r="92" fill="#f2a65a"/>
  <path d="M0 380 Q256 250 512 380 V512 H0 Z" fill="#7a9e7e"/>
</svg>`;

const out = [
  ["public/icon-192.png", 192],
  ["public/icon-512.png", 512],
  ["app/apple-icon.png", 180],
  ["app/icon.png", 64],
];
for (const [file, size] of out) {
  await sharp(Buffer.from(svg(size))).resize(size, size).png().toFile(file);
}
console.log(`made ${out.length} icons`);

// Shrinks a photo on the phone before upload, and removes hidden data.
//
// How: the photo is drawn onto a fresh canvas and saved as a new JPEG.
// A canvas holds only pixels, so EXIF data (GPS location, camera serial
// number, etc.) cannot survive. Read the photo's date BEFORE calling this.
//
// This same function is used by scripts/measure-photos.mjs, so the size
// measurements match what the app really uploads.

export const MAX_EDGE = 2560; // longest side, in pixels
export const JPEG_QUALITY = 0.82; // 0–1; 0.82 looks identical on screens and prints

export async function resizePhoto(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  // "from-image" applies the phone's rotation flag, so photos aren't sideways
  // once the flag is gone.
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't process photos.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't save photo."))), "image/jpeg", JPEG_QUALITY),
  );
  return { blob, width, height };
}

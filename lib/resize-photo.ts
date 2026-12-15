// Shrinks a photo on the phone before upload, and removes hidden data.
//
// How: the photo is drawn onto a fresh canvas and saved as a new JPEG.
// A canvas holds only pixels, so the photo's EXIF data (GPS location, camera
// serial number, etc.) cannot survive. Some browsers add a small EXIF section
// of their own when saving; the posting screen strips that (lib/exif.ts).
// Read the photo's date and place BEFORE calling this.
//
// This same function is used by scripts/measure-photos.mjs, so the size
// measurements match what the app really uploads.

export const MAX_EDGE = 2560; // longest side, in pixels
export const JPEG_QUALITY = 0.82; // 0–1; 0.82 looks identical on screens and prints

// Small previews for the timeline: sharp enough for a thumbnail on a phone
// screen, about 30–60 KB each.
export const PREVIEW_EDGE = 480;
export const PREVIEW_QUALITY = 0.7;

export async function resizePhoto(
  file: Blob,
  { maxEdge = MAX_EDGE, quality = JPEG_QUALITY } = {},
): Promise<{ blob: Blob; width: number; height: number }> {
  const image = await decode(file);
  const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't process photos.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image.source, 0, 0, width, height);
  image.done();

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't save photo."))), "image/jpeg", quality),
  );
  return { blob, width, height };
}

// Opens the photo. The fast way first; if this browser can't (older iPhones,
// some formats), the browser's ordinary image loader, which can open anything
// the phone can display (including iPhone HEIC photos in Safari).
async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  try {
    // "from-image" applies the phone's rotation flag, so photos aren't
    // sideways once the flag is gone.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode(); // images are shown upright by default (CSS image-orientation)
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
  }
}

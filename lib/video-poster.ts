// Makes the small preview picture for a video, on the phone: one frame,
// drawn onto a canvas (which holds only pixels, so nothing hidden comes
// along). Also measures the video, in case its own index didn't say.
import { PREVIEW_EDGE, PREVIEW_QUALITY } from "@/lib/resize-photo";

export async function videoPoster(video: Blob): Promise<{ blob: Blob; width: number; height: number; durationMs: number }> {
  const url = URL.createObjectURL(video);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  try {
    const opened = new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject(new Error("This video can't be opened."));
      setTimeout(() => reject(new Error("Opening the video took too long.")), 20000);
    });
    v.src = url;
    // iPhones only load a video's pictures once it plays; muted, it may.
    v.play().then(() => v.pause()).catch(() => {});
    await opened;
    const durationMs = Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : 0;
    await new Promise<void>((resolve) => {
      v.onseeked = () => resolve();
      setTimeout(resolve, 3000);
      v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
    });
    const width = v.videoWidth, height = v.videoHeight;
    if (!width || !height) throw new Error("This video has no pictures.");
    const scale = Math.min(1, PREVIEW_EDGE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext("2d")!.drawImage(v, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make a preview."))), "image/jpeg", PREVIEW_QUALITY));
    return { blob, width, height, durationMs };
  } finally {
    v.pause();
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  }
}

/** "1:35" */
export function clock(ms: number) {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

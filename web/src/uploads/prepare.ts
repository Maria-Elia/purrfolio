const MAX_SIDE = 2048;
const QUALITY = 0.8;

/** The API checks again (media/hooks.py). */
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];

/** The size of a photo that fits into 2048 px. */
export function fit(width: number, height: number): [number, number] {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  return [Math.round(width * scale), Math.round(height * scale)];
}

/** A smaller copy as JPEG, without the place it was taken. Throws if this browser can't read it. */
export async function preparePhoto(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = fit(image.width, image.height);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff"; // JPEG can't be transparent
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The photo can't be saved"))),
      "image/jpeg",
      QUALITY,
    ),
  );
}

function durationOf(file: Blob): Promise<number> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  return new Promise<number>((resolve, reject) => {
    video.onloadedmetadata = () => resolve(video.duration);
    video.onerror = () => reject(new Error("The video can't be read"));
    video.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

export interface VideoLimits {
  seconds: number;
  mb: number;
}

export type Refusal = "photo" | "video" | "long" | "big";

/** A second of grace, like the API: cameras are rarely exact. */
export async function checkVideo(
  file: Blob,
  limits: VideoLimits,
  duration = durationOf,
): Promise<Refusal | null> {
  if (!VIDEO_TYPES.includes(file.type)) return "video";
  if (file.size > limits.mb * 1024 * 1024) return "big";
  // A browser that can't play the video can't tell how long it is. The API can.
  const seconds = await duration(file).catch(() => null);
  return seconds !== null && Number.isFinite(seconds) && seconds > limits.seconds + 1
    ? "long"
    : null;
}

/** The file the way it's uploaded, or why it can't be. */
export async function prepare(
  file: File,
  limits: VideoLimits,
): Promise<{ blob: Blob } | { refusal: Refusal }> {
  if (file.type.startsWith("video/")) {
    const refusal = await checkVideo(file, limits);
    return refusal ? { refusal } : { blob: file };
  }
  try {
    return { blob: await preparePhoto(file) };
  } catch {
    return { refusal: "photo" };
  }
}

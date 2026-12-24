/**
 * The clock-in selfie (#3237): one frame from the front camera, scaled down and compressed under the bucket's 1 MB limit. The frame
 * lives in memory only: it is never written to the device, the browser storage, analytics or a log.
 */
export const SELFIE_LONG_SIDE = 720;
/** The bucket takes 1 MB (1048576 bytes); the target leaves room. */
export const SELFIE_MAX_BYTES = 1_000_000;
const QUALITIES = [0.85, 0.75, 0.65, 0.55, 0.45];

/** The size that fits the long side in `max`, never enlarging. */
export function fitWithin(width: number, height: number, max = SELFIE_LONG_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/** Draw the video's current frame to a canvas, scale it down and compress it (JPEG, quality stepped down) under 1 MB. */
export async function captureSelfie(video: Pick<HTMLVideoElement, 'videoWidth' | 'videoHeight'> & CanvasImageSource): Promise<Blob> {
  // The camera can be on before its first frame arrives; a blank picture must never count as a photo.
  if (!video.videoWidth || !video.videoHeight) throw new Error('The camera has no picture yet.');
  const { width, height } = fitWithin(video.videoWidth, video.videoHeight);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The photo could not be made.');
  ctx.drawImage(video, 0, 0, width, height);
  let last: Blob | null = null;
  for (const q of QUALITIES) {
    last = await toBlob(canvas, 'image/jpeg', q);
    if (last && last.size <= SELFIE_MAX_BYTES) break;
  }
  canvas.width = 0; canvas.height = 0;   // release the pixels
  if (!last || last.size > SELFIE_MAX_BYTES) throw new Error('The photo could not be made small enough.');
  return last;
}

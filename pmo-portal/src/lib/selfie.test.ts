// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { captureSelfie, fitWithin, SELFIE_MAX_BYTES } from './selfie';

describe('#3237 selfie', () => {
  it('scales the long side to about 720 px, keeps the ratio and never enlarges', () => {
    expect(fitWithin(1280, 720)).toEqual({ width: 720, height: 405 });
    expect(fitWithin(720, 1280)).toEqual({ width: 405, height: 720 });
    expect(fitWithin(320, 240)).toEqual({ width: 320, height: 240 });
  });
  it('steps the quality down until the photo is under 1 MB, drawing the frame once at the small size', async () => {
    const drawImage = vi.fn();
    const sizes = [SELFIE_MAX_BYTES + 5, SELFIE_MAX_BYTES + 1, 400_000];
    const qualities: number[] = [];
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage }),
      toBlob: (cb: (b: Blob | null) => void, _t: string, q: number) => { qualities.push(q); cb({ size: sizes.shift(), type: 'image/jpeg' } as Blob); } };
    vi.spyOn(document, 'createElement').mockReturnValueOnce(canvas as unknown as HTMLCanvasElement);
    const blob = await captureSelfie({ videoWidth: 1280, videoHeight: 720 } as unknown as HTMLVideoElement);
    expect(blob.size).toBe(400_000);
    expect(qualities).toEqual([0.85, 0.75, 0.65]);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 720, 405);
  });
  it('refuses a camera that has no frame yet, so a blank picture never counts as a photo', async () => {
    await expect(captureSelfie({ videoWidth: 0, videoHeight: 0 } as unknown as HTMLVideoElement)).rejects.toThrow('no picture yet');
  });
  it('refuses a photo that stays too large', async () => {
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toBlob: (cb: (b: Blob | null) => void) => cb({ size: SELFIE_MAX_BYTES + 1 } as Blob) };
    vi.spyOn(document, 'createElement').mockReturnValueOnce(canvas as unknown as HTMLCanvasElement);
    await expect(captureSelfie({ videoWidth: 640, videoHeight: 480 } as unknown as HTMLVideoElement)).rejects.toThrow();
  });
});

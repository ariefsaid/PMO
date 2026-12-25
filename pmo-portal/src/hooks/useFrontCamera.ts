import { useCallback, useEffect, useRef, useState } from 'react';
import { captureSelfie } from '@/src/lib/selfie';

export type CameraState = 'idle' | 'starting' | 'live' | 'blocked';

/**
 * The front camera for the clock-in selfie (#3237). It starts only when `start` is called (by the open form), and every track stops on
 * capture, `stop`, unmount and when the page is hidden. The frame is kept as a Blob in the caller's memory and goes nowhere else.
 */
export function useFrontCamera() {
  const [state, setState] = useState<CameraState>('idle');
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const attempt = useRef(0);

  const stop = useCallback(() => {
    attempt.current += 1;   // a start still waiting for the permission answer must not go live afterwards
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const start = useCallback(async () => {
    stop();
    const mine = attempt.current;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) { setState('blocked'); return; }
    setState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      if (attempt.current !== mine) { stream.getTracks().forEach((t) => t.stop()); return; }
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; void Promise.resolve(videoRef.current.play?.()).catch(() => undefined); }
      setState('live');
    } catch {
      if (attempt.current === mine) setState('blocked');
    }
  }, [stop]);

  /** Take the frame, stop the camera, and hand back the compressed photo. */
  const capture = useCallback(async (): Promise<Blob> => {
    const video = videoRef.current;
    if (!video) throw new Error('The camera is not ready.');
    try { return await captureSelfie(video); } finally { stop(); setState('idle'); }
  }, [stop]);

  const attach = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current) { el.srcObject = streamRef.current; void Promise.resolve(el.play?.()).catch(() => undefined); }
  }, []);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden' && streamRef.current) { stop(); setState('idle'); } };
    document.addEventListener('visibilitychange', onHide);
    return () => { document.removeEventListener('visibilitychange', onHide); stop(); };
  }, [stop]);

  return { state, start, stop: () => { stop(); setState('idle'); }, capture, attach };
}

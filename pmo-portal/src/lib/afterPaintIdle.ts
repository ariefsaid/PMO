/**
 * Two animation frames put speculative work after the committed frame's paint. `within` is the longest wait for idle time, in
 * milliseconds: work that a person waits for needs one, because a busy page can stay without idle time for seconds.
 */
export function afterPaintIdle(work: () => void, within?: number): () => void {
  let cancelled = false;
  let idle: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      const run = () => { if (!cancelled) work(); };
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(run, within === undefined ? undefined : { timeout: within });
      else timer = setTimeout(run, 0);
    });
  });
  return () => {
    cancelled = true;
    cancelAnimationFrame(frame);
    if (idle !== undefined) cancelIdleCallback(idle);
    if (timer !== undefined) clearTimeout(timer);
  };
}

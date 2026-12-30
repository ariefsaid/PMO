import type { QueryFunction, QueryFunctionContext, QueryKey } from '@tanstack/react-query';
import { trackReadRepeatHeld } from './analytics';
import { queryName } from './analytics/openAttribution';
import { safeTrack } from './analytics/safeTrack';

/**
 * One stuck browser tab once sent the same read about 88 times a second for four minutes and slowed the shared
 * database for everyone (#3314). This holds the repeats of one query key to {@link QUICK_READS} at once, then one each
 * {@link MIN_GAP_MS}. A held read is delayed, never dropped, so the screen still ends on fresh data.
 *
 * Why one second: a tab stuck at one read a second costs the database little, no screen needs one read more often
 * (the fastest poll is 5 s), and a wait of up to a second is short enough to pass as a slow answer.
 * Why five quick reads: ordinary use repeats a key a few times in a burst, for example the first read, its automatic
 * retry, a remount and two refreshes after one save. A gap from the very first repeat would slow those healthy screens.
 */
const MIN_GAP_MS = 1_000;
const QUICK_READS = 5;

/** Per key: the time by which the reads sent so far are paid off at one per {@link MIN_GAP_MS}. */
const paidUntil = new Map<string, number>();
const waiting = new Set<() => void>();
const warned = new Set<string>();

/** A person acted or a save ended: every key may read at once again, including the reads now waiting. */
export function releaseHeldReads(): void {
  paidUntil.clear();
  for (const send of [...waiting]) send();
}

// A Retry button, by mouse, touch or keyboard, is a click. Capture runs before the button's own handler starts the read.
if (typeof window !== 'undefined') window.addEventListener('click', releaseHeldReads, { capture: true, passive: true });

function waitTurn(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      waiting.delete(send);
      signal.removeEventListener('abort', cancel);
    };
    const send = () => { stop(); resolve(); };
    const cancel = () => { stop(); reject(signal.reason); };
    const timer = setTimeout(send, ms);
    waiting.add(send);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

/**
 * Runs around every read of the shared client. It is installed as the client's `persister`, the one library option that
 * wraps the read function of plain and paged queries alike. Nothing is persisted.
 */
export async function guardedRead<T, K extends QueryKey>(
  read: QueryFunction<T, K, never>,
  context: QueryFunctionContext<K>,
  { queryHash, queryKey }: { queryHash: string; queryKey: QueryKey },
): Promise<T> {
  // performance.now() never jumps when the computer's clock is corrected.
  const ahead = (paidUntil.get(queryHash) ?? 0) - performance.now() - (QUICK_READS - 1) * MIN_GAP_MS;
  if (ahead > 0) {
    if (!warned.has(queryHash)) {
      warned.add(queryHash);
      safeTrack(() => trackReadRepeatHeld(queryName(queryKey) ?? 'unknown'));
    }
    // Reading `signal` lets the library cancel a held read whose screen has gone, so it is never sent.
    await waitTurn(Math.min(ahead, MIN_GAP_MS), context.signal);
  }
  paidUntil.set(queryHash, Math.max(paidUntil.get(queryHash) ?? 0, performance.now()) + MIN_GAP_MS);
  return read(context as QueryFunctionContext<K, never>);
}

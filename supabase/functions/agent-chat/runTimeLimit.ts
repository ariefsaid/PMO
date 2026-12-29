/**
 * runTimeLimit — makes one agent run obey its time limit (#2314). The limit arrives as an AbortSignal;
 * a run without one (interactive chat) never stops here.
 */
import type { ModelClient } from '../_shared/modelClient.ts';

/** Thrown to unwind a run whose time limit has passed; the tool loop records it as errored/TIMED_OUT. */
export class RunTimedOutError extends Error {
  constructor() {
    super('run time limit reached');
    this.name = 'RunTimedOutError';
  }
}

/** Call between steps. It never interrupts a step, so a change that has started is always recorded. */
export function stopIfTimedOut(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new RunTimedOutError();
}

/**
 * Every model call of the run ends when the limit passes. The signal lets the client cancel its request;
 * the race ends the wait even if the client ignores it.
 */
export function limitModelClient(client: ModelClient, signal: AbortSignal): ModelClient {
  return {
    async create(params) {
      stopIfTimedOut(signal);
      let onAbort = () => {};
      const limit = new Promise<never>((_, reject) => { onAbort = () => reject(new RunTimedOutError()); });
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        return await Promise.race([client.create({ ...params, signal }), limit]);
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
    },
  };
}

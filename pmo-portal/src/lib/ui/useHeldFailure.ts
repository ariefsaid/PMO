import { useState } from 'react';

/**
 * A read that failed before it ever loaded goes back to "pending" while Retry re-reads it (TanStack Query keeps no
 * data to show, so `isError` is false and `isPending` is true). Without this hold the section falls back to its
 * skeleton and the person loses the message. The hold keeps the failure on screen, marked as retrying, until the
 * read succeeds or fails again. A read that has not failed yet is untouched.
 */
export function useHeldFailure(failed: boolean, pending: boolean): { failed: boolean; pending: boolean; retrying: boolean } {
  const [held, setHeld] = useState(false);
  // Updated while rendering, so the very first render of a retry already shows the held failure.
  if (failed && !held) setHeld(true);
  else if (!failed && !pending && held) setHeld(false);
  const retrying = !failed && pending && held;
  return { failed: failed || retrying, pending: pending && !retrying, retrying };
}

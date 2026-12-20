import { useState } from 'react';

export interface HeldFailureOptions {
  /** The read's identity (its query key as text). A new identity is a different read, so the hold is dropped. */
  identity?: string;
  /** Whether the read is running now. A pending read that is not running (a disabled query) never shows "retrying". */
  fetching?: boolean;
}

/**
 * A read that failed before it ever loaded goes back to "pending" while Retry re-reads it (TanStack Query keeps no
 * data to show, so `isError` is false and `isPending` is true). Without this hold the section falls back to its
 * skeleton and the person loses the message. The hold keeps the failure on screen, marked as retrying, until the
 * read succeeds or fails again. A read that has not failed yet is untouched. The hold belongs to one read: a new
 * `identity` drops it, and a read that is not running (`fetching` false) is plain pending.
 */
export function useHeldFailure(
  failed: boolean,
  pending: boolean,
  { identity = '', fetching = true }: HeldFailureOptions = {},
): { failed: boolean; pending: boolean; retrying: boolean } {
  const [state, setState] = useState({ held: false, identity });
  // Updated while rendering, so the very first render of a retry already shows the held failure.
  let held = state.held;
  if (state.identity !== identity) {
    held = false;
    setState({ held: failed, identity });
    if (failed) held = true;
  } else if (failed && !held) {
    held = true;
    setState({ held: true, identity });
  } else if (!failed && !pending && held) {
    held = false;
    setState({ held: false, identity });
  }
  const retrying = !failed && pending && held && fetching;
  return { failed: failed || retrying, pending: pending && !retrying, retrying };
}

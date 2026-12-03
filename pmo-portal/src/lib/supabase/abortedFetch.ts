/**
 * The data client's innermost `fetch`: a request whose signal is already aborted (a query cancelled
 * by sign-out or an identity change) never reaches the network. supabase-js can resolve its token
 * after sign-out and still call fetch with the aborted signal; the browser would send it with the
 * anonymous key. Throw the abort instead.
 */
export const abortedAwareFetch: typeof fetch = (input, init) => {
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('The operation was aborted', 'AbortError'));
  }
  return fetch(input, init);
};

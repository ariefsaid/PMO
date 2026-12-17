/**
 * Stops the data client's reads from the moment this tab learns of a sign-out until a session is
 * applied again. A screen that is still mounted for a few milliseconds cannot start a new read.
 * Auth requests pass, so the sign-in page still works.
 */
let closed = false;
const DATA_PATH = /\/(rest|functions|storage)\/v1\//;

export const signedOutGate = {
  close(): void { closed = true; },
  open(): void { closed = false; },
  wrap(inner: typeof fetch): typeof fetch {
    return (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (closed && DATA_PATH.test(url)) return Promise.reject(new DOMException('Signed out', 'AbortError'));
      return inner(input, init);
    };
  },
};

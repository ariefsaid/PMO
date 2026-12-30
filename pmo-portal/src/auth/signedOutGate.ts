import type { Session } from '@supabase/supabase-js';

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

/**
 * #3201: a person signed out while the server could not be told. The auth client still keeps the session on this device, so this
 * mark says that it is signed out: the app shows the sign-in page and ends the session as soon as the server answers. The mark
 * goes when the session has ended, or when a person signs in again. It holds no token.
 */
export const SIGNED_OUT_KEY = 'pmo.signed-out.v1';

interface Mark {
  userId: string;
  /** Tells a new sign-in of the same person from the session that was signed out. A renewal keeps it. */
  sessionId?: string;
  /** `local` when the server refused this session: the person's other devices stay signed in. */
  scope: 'global' | 'local';
}

function sessionIdOf(session: Session): string | undefined {
  try {
    return JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id;
  } catch {
    return undefined;
  }
}

export const pendingSignOut = {
  mark(session: Session, scope: Mark['scope']): void {
    try {
      window.localStorage.setItem(SIGNED_OUT_KEY, JSON.stringify({ userId: session.user.id, sessionId: sessionIdOf(session), scope } satisfies Mark));
    } catch { /* storage blocked: this page is signed out, a reload is not */ }
  },
  read(): Mark | null {
    try {
      const mark = JSON.parse(window.localStorage.getItem(SIGNED_OUT_KEY) ?? 'null') as Mark | null;
      return mark?.userId ? mark : null;
    } catch {
      return null;
    }
  },
  clear(): void {
    try { window.localStorage.removeItem(SIGNED_OUT_KEY); } catch { /* storage blocked: nothing was kept */ }
  },
  /** True for the session that was signed out. Any other session is a new sign-in, and removes the mark. */
  covers(session: Session | null): boolean {
    const mark = session && this.read();
    if (!mark) return false;
    if (mark.userId === session.user?.id && mark.sessionId === sessionIdOf(session)) return true;
    this.clear();
    return false;
  },
};

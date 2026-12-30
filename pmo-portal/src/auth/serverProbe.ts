/** #3201: how often the app asks if the server answers, while it waits for a connection. */
export const SERVER_CHECK_MS = 15_000;
const ANSWER_LIMIT_MS = 5_000;

/** Asks the server for a small answer. A browser can report no connection while the network works, so only an answer counts. */
export async function serverAnswers(): Promise<boolean> {
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), ANSWER_LIMIT_MS);
  try {
    const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY }, cache: 'no-store', credentials: 'omit', signal: limit.signal,
    });
    return response.status < 500;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

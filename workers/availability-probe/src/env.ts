/**
 * env.ts — configuration seam for the availability probe worker (#3306).
 * Pure parsing/validation: no I/O, no Cloudflare globals, importable under `node --test`.
 *
 * Secret handling (docs/environments.md, ADR-0047): NOTHING here reads a file or a store —
 * every value arrives as a Worker variable/secret binding. No secret is ever echoed: the
 * only strings this module produces are variable NAMES (config errors name the missing var,
 * never a value).
 */

/** Minimal shape of a Workers env binding map (vars + secrets are both strings). */
export type ProbeEnv = Record<string, string | undefined>;

export interface ProbeConfig {
  /** Deployed SPA origin (e.g. https://<project>.pages.dev). */
  frontendUrl: string;
  /** Supabase project origin (e.g. https://<ref>.supabase.co) — health fn, auth, PostgREST. */
  supabaseUrl: string;
  /** The project's public anon key (auth apikey header; RLS still scopes every read). */
  anonKey: string;
  /** PostHog ingestion host (region host, no path; trailing slash stripped). */
  posthogHost: string;
  /** Project token (`phc_…`) as a Worker secret. Unset => ingestion is SKIPPED (no notify spam). */
  posthogProjectKey?: string;
  /** Probe identity credentials as Worker secrets (least-privilege, owner-created, G-F gate). */
  probeEmail?: string;
  probePassword?: string;
  /** Where the probe runs from (event dimension). */
  location: string;
  /** Which deployment the probe watches (event dimension). */
  environment: string;
  /** Marker asserted inside the served frontend HTML (SPA mount point). */
  frontendMarker: string;
  /** The single read-only PostgREST table the journey reads (default: the reference slice). */
  journeyTable: string;
  /** Independent notification path (Telegram bot reused from `telegram-notify`, ADR-0047). */
  telegramBotToken?: string;
  telegramChatId?: string;
  /** Manual-trigger bearer (`GET /__probe/run`). Unset => the endpoint answers 401 always. */
  triggerSecret?: string;
}

export const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';
export const DEFAULT_FRONTEND_MARKER = 'id="root"';
export const DEFAULT_JOURNEY_TABLE = 'companies';
export const DEFAULT_LOCATION = 'cloudflare-worker';
export const DEFAULT_ENVIRONMENT = 'prod';

const MAX_STRING = 64; // codes, slugs, dimension values — anything longer is not a code.
const MAX_FREE_TEXT = 256; // free-text config strings (e.g. HTML marker); NEVER applied to secrets/keys/URLs.

/**
 * Trimmed non-empty string from the env. Only caps length when `maxLen` is explicitly passed
 * (for free-text / event dimensions). Secrets, JWTs (such as SUPABASE_ANON_KEY), tokens and
 * URLs are never silently truncated.
 */
function envStr(env: ProbeEnv, key: string, maxLen?: number): string | undefined {
  const v = env[key];
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  if (t.length === 0) return undefined;
  return maxLen !== undefined ? t.slice(0, maxLen) : t;
}

/** True when `s` parses as an http(s) URL. Local stacks are http — required for box proofs. */
export function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export type ParseResult = { config: ProbeConfig; error?: undefined } | { config?: undefined; error: string };

/**
 * parseConfig — the ONLY place env names are read. Fails closed: a missing required var or a
 * non-URL origin is a config error naming the VARIABLE, never a half-configured run.
 */
export function parseConfig(env: ProbeEnv): ParseResult {
  const missing: string[] = [];
  for (const key of ['FRONTEND_URL', 'SUPABASE_URL', 'SUPABASE_ANON_KEY']) {
    if (!envStr(env, key)) missing.push(key);
  }
  if (missing.length > 0) return { error: `missing required vars: ${missing.join(', ')}` };

  const frontendUrl = envStr(env, 'FRONTEND_URL')!.replace(/\/$/, '');
  const supabaseUrl = envStr(env, 'SUPABASE_URL')!.replace(/\/$/, '');
  if (!isHttpUrl(frontendUrl)) return { error: 'FRONTEND_URL is not an http(s) URL' };
  if (!isHttpUrl(supabaseUrl)) return { error: 'SUPABASE_URL is not an http(s) URL' };

  const host = envStr(env, 'POSTHOG_HOST') ?? DEFAULT_POSTHOG_HOST;
  if (!isHttpUrl(host)) return { error: 'POSTHOG_HOST is not an http(s) URL' };

  return {
    config: {
      frontendUrl,
      supabaseUrl,
      anonKey: envStr(env, 'SUPABASE_ANON_KEY')!,
      posthogHost: host.replace(/\/$/, ''),
      posthogProjectKey: envStr(env, 'POSTHOG_PROJECT_KEY'),
      probeEmail: envStr(env, 'PROBE_EMAIL'),
      probePassword: envStr(env, 'PROBE_PASSWORD'),
      location: envStr(env, 'PROBE_LOCATION', MAX_STRING) ?? DEFAULT_LOCATION,
      environment: envStr(env, 'PROBE_ENVIRONMENT', MAX_STRING) ?? DEFAULT_ENVIRONMENT,
      frontendMarker: envStr(env, 'FRONTEND_MARKER', MAX_FREE_TEXT) ?? DEFAULT_FRONTEND_MARKER,
      journeyTable:
        (envStr(env, 'JOURNEY_TABLE', MAX_STRING) ?? DEFAULT_JOURNEY_TABLE).replace(/[^a-zA-Z0-9_]/g, '') ||
        DEFAULT_JOURNEY_TABLE,
      telegramBotToken: envStr(env, 'TELEGRAM_BOT_TOKEN'),
      telegramChatId: envStr(env, 'TELEGRAM_CHAT_ID'),
      triggerSecret: envStr(env, 'TRIGGER_SECRET'),
    },
  };
}

/** True when the journey can run (probe identity configured). */
export function journeyConfigured(cfg: ProbeConfig): boolean {
  return !!(cfg.probeEmail && cfg.probePassword);
}

/** True when the independent notification path can send (both secrets present). */
export function notifyConfigured(cfg: ProbeConfig): boolean {
  return !!(cfg.telegramBotToken && cfg.telegramChatId);
}

/** Length-independent string equality (drill-trigger bearer; no early exit on content). */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length === b.length ? 0 : 1;
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/**
 * notify.ts — the INDEPENDENT notification path for "PostHog itself is down" (#3306).
 *
 * Proposal (recorded in the spec): reuse the EXISTING approved Telegram bot + operator chat
 * (ADR-0047 / docs/environments.md "Observability & alerting" — the same secrets the
 * `telegram-notify` edge function already holds) as Worker secrets, and call Telegram's Bot API
 * DIRECTLY from this worker. That keeps the shout alive when PostHog AND when Supabase are
 * unreachable — the probe's only dependencies left are Cloudflare and api.telegram.org.
 *
 * NOTHING here is executed against a real chat by the builder: unconfigured = a strict no-op
 * (no fetch at all), and every message is fixed-format with no URL, no secret, no credential.
 */
import type { ProbeConfig } from './env.ts';
import { notifyConfigured } from './env.ts';
import { fetchBounded, type FetchLike } from './checks.ts';

export const NOTIFY_DEADLINE_MS = 5_000;

export interface OutageContext {
  environment: string;
  location: string;
  failed: number;
  total: number;
  /** ISO timestamp (UTC) of the run that failed delivery. */
  atIso: string;
}

export interface NotifyResult {
  sent: boolean;
  reason?: 'unconfigured' | 'send-failed';
}

/**
 * posthogOutageMessage — pure, fixed-format, PII/URL/secret-free (unit-tested shape).
 * Keep it a sentence an operator can act on without opening any link.
 */
export function posthogOutageMessage(ctx: OutageContext): string {
  return (
    `PMO availability probe: PostHog delivery failing — ${ctx.failed}/${ctx.total} probe_run events ` +
    `not ingested (environment=${ctx.environment}, location=${ctx.location}, at=${ctx.atIso}). ` +
    'The probe keeps running on its cron; check the Worker logs and PostHog ingestion.'
  );
}

/**
 * notifyPosthogOutage — one Telegram sendMessage per failing run (≤4/hour at the 15-min cron;
 * the accepted v1 trade — a KV cooldown is a deploy-time option, not built). Never throws.
 */
export async function notifyPosthogOutage(
  cfg: ProbeConfig,
  ctx: OutageContext,
  fetchImpl: FetchLike,
  deadlineMs = NOTIFY_DEADLINE_MS,
): Promise<NotifyResult> {
  if (!notifyConfigured(cfg)) return { sent: false, reason: 'unconfigured' };
  const url = `https://api.telegram.org/bot${cfg.telegramBotToken}/sendMessage`;
  const { res, err } = await fetchBounded(
    fetchImpl,
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: cfg.telegramChatId, text: posthogOutageMessage(ctx) }),
    },
    deadlineMs,
  );
  if (err !== undefined || !res || res.status < 200 || res.status > 299) {
    return { sent: false, reason: 'send-failed' };
  }
  return { sent: true };
}

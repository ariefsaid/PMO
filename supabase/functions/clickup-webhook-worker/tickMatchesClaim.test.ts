// Finding: the 5-minute tick started this function when nothing waited. Migration 3086 makes the database check first. That check
// must name the same rows the claim takes, so the limits written in SQL are pinned here to the limits the claim uses.
// Verify: cd supabase/functions/clickup-webhook-worker && deno test tickMatchesClaim.test.ts --allow-env --allow-net --allow-read
(Deno as unknown as { serve: (...a: unknown[]) => unknown }).serve = () => ({ finished: Promise.resolve() });
const { MAX_INBOX_ATTEMPTS, CLICKUP_PROCESSING_STALE_MS } = await import('./index.ts');

const tick = await Deno.readTextFile(new URL('../../migrations/3086_clickup_worker_tick_only_when_work_waits.sql', import.meta.url));

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

Deno.test('the tick checks for pending rows, failed rows under the attempt cap and abandoned processing rows', () => {
  assert(tick.includes("i.status = 'pending'"), 'pending rows');
  assert(tick.includes(`i.status = 'failed' and i.attempts < ${MAX_INBOX_ATTEMPTS}`), `failed rows under ${MAX_INBOX_ATTEMPTS} attempts`);
  assert(tick.includes(`i.processed_at < now() - interval '${CLICKUP_PROCESSING_STALE_MS / 60_000} minutes'`), 'the stale limit of a processing row');
  assert(tick.includes("i.status = 'processing' and (i.processed_at is null or"), 'a processing row with no attempt time');
});

Deno.test('the check sits inside the existing secrets rule, before the call', () => {
  const secrets = tick.indexOf("if v_url is not null and v_url <> '' and v_secret is not null and v_secret <> '' then");
  const work = tick.indexOf('if exists (');
  const call = tick.indexOf('perform net.http_post(');
  assert(secrets !== -1 && secrets < work && work < call, 'secrets check, then work check, then the call');
});

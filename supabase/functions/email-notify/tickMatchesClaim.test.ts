// Finding: the 5-minute tick started this function when nothing waited. Migration 3087 makes the database check first. That check
// must name the rows claim_email_outbox (migration 1222) takes or settles, so the two texts are compared here.
// Verify: cd supabase/functions/email-notify && deno test tickMatchesClaim.test.ts --allow-read
const tick = await Deno.readTextFile(new URL('../../migrations/3087_email_tick_only_when_work_waits.sql', import.meta.url));
const claim = await Deno.readTextFile(new URL('../../migrations/1222_email_outbox_delivery.sql', import.meta.url));

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

Deno.test('the claim still takes pending rows under 5 attempts and expired leases, and fails an expired last attempt', () => {
  assert(claim.includes("(o.status = 'pending' or (o.status = 'sending' and o.lease_until < now())) and o.attempts < 5"), 'the claim pick changed');
  assert(claim.includes("o.status = 'sending' and o.lease_until < now() and o.attempts >= 5"), 'the claim failing step changed');
});

Deno.test('the tick checks for every row the claim would take or settle', () => {
  assert(tick.includes("(o.status = 'pending' and o.attempts < 5)"), 'pending rows under 5 attempts');
  assert(tick.includes("(o.status = 'sending' and o.lease_until < now())"), 'sending rows with an expired lease, whatever the attempts');
});

Deno.test('the check sits inside the existing secrets rule, before the call', () => {
  const secrets = tick.indexOf("if v_url is not null and v_url <> '' and v_secret is not null and v_secret <> '' then");
  const work = tick.indexOf('if exists (');
  const call = tick.indexOf('perform net.http_post(');
  assert(secrets !== -1 && secrets < work && work < call, 'secrets check, then work check, then the call');
});

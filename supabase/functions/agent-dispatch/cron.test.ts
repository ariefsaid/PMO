import { assert, assertEquals } from 'jsr:@std/assert@1';
import { cronMatches, latestDueSlot } from './cron.ts';

const at = (iso: string) => new Date(iso);

Deno.test('#3804 a schedule written for 08:00 runs at 08:00 in the zone of the organisation, not at 15:00 Jakarta', () => {
  assert(cronMatches('0 8 * * *', at('2026-03-10T01:00:00Z'), 'Asia/Jakarta'));    // 08:00 in Jakarta is 01:00 UTC
  assert(!cronMatches('0 8 * * *', at('2026-03-10T08:00:00Z'), 'Asia/Jakarta'));   // the old behaviour fired here: 15:00 Jakarta
  assert(cronMatches('0 8 * * *', at('2026-03-10T08:00:00Z')));                    // no zone is UTC
});

Deno.test('a day and a weekday follow the wall clock of the zone', () => {
  // 2026-03-09 is a Monday. 17:30 UTC is 00:30 on Tuesday 10 March in Jakarta.
  assert(cronMatches('30 0 * * 2', at('2026-03-09T17:30:00Z'), 'Asia/Jakarta'));
  assert(!cronMatches('30 0 * * 1', at('2026-03-09T17:30:00Z'), 'Asia/Jakarta'));
  assert(cronMatches('30 0 10 3 *', at('2026-03-09T17:30:00Z'), 'Asia/Jakarta'));
});

Deno.test('a malformed schedule never matches', () => {
  assert(!cronMatches('0 8 * *', at('2026-03-10T01:00:00Z'), 'Asia/Jakarta'));
  assertEquals(latestDueSlot('nonsense', at('2026-03-10T01:00:00Z'), at('2026-03-09T00:00:00Z'), 'UTC'), null);
});

Deno.test('summer time: a wall time that happens twice runs once (New York, clocks go back on 1 Nov 2026)', () => {
  // 01:30 happens at 05:30 UTC (still summer time) and again at 06:30 UTC.
  assert(cronMatches('30 1 * * *', at('2026-11-01T05:30:00Z'), 'America/New_York'));
  assert(!cronMatches('30 1 * * *', at('2026-11-01T06:30:00Z'), 'America/New_York'));
  const day = [];
  for (let m = 0; m < 24 * 60; m++) { const t = new Date(Date.parse('2026-11-01T04:00:00Z') + m * 60_000); if (cronMatches('30 1 * * *', t, 'America/New_York')) day.push(t.toISOString()); }
  assertEquals(day.length, 1);
});

Deno.test('summer time: a wall time that does not exist runs once after the gap (New York, clocks go forward on 8 Mar 2026)', () => {
  // 02:30 never shows. Clocks jump from 02:00 (07:00 UTC) to 03:00 (07:00 UTC).
  const hits: string[] = [];
  for (let m = 0; m < 24 * 60; m++) { const t = new Date(Date.parse('2026-03-08T05:00:00Z') + m * 60_000); if (cronMatches('30 2 * * *', t, 'America/New_York')) hits.push(t.toISOString()); }
  assertEquals(hits, ['2026-03-08T07:00:00.000Z']);
});

Deno.test('a normal day has exactly one slot', () => {
  const hits: string[] = [];
  for (let m = 0; m < 24 * 60; m++) { const t = new Date(Date.parse('2026-03-09T05:00:00Z') + m * 60_000); if (cronMatches('30 2 * * *', t, 'America/New_York')) hits.push(t.toISOString()); }
  assertEquals(hits, ['2026-03-09T06:30:00.000Z']);
});

Deno.test('#3805 a missed slot is found by the next tick, once, and not before the last run', () => {
  const now = at('2026-03-10T02:00:03Z');   // the 08:00 Jakarta slot (01:00 UTC) was missed by an hour
  const slot = latestDueSlot('0 8 * * *', now, at('2026-03-09T01:00:03Z'), 'Asia/Jakarta');
  assertEquals(slot?.toISOString(), '2026-03-10T01:00:00.000Z');
  assertEquals(latestDueSlot('0 8 * * *', now, at('2026-03-10T01:00:03Z'), 'Asia/Jakarta'), null);     // it ran already
  assertEquals(latestDueSlot('0 8 * * *', at('2026-03-12T02:00:00Z'), at('2026-03-09T01:00:03Z'), 'Asia/Jakarta')?.toISOString(), '2026-03-12T01:00:00.000Z');   // only the latest, never a pile
});

Deno.test('a slot older than a day is not run late', () => {
  assertEquals(latestDueSlot('0 8 * * 1', at('2026-03-12T02:00:00Z'), at('2026-03-01T00:00:00Z'), 'Asia/Jakarta'), null);   // Monday 9 March is 3 days back
});

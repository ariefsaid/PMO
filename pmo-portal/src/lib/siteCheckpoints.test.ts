import { describe, expect, it } from 'vitest';
import { checkpointFlag, checkpointState } from './siteCheckpoints';

const due = '2026-03-10T00:00:00.000Z';
const at = (minutes: number) => new Date(Date.parse(due) + minutes * 60_000).toISOString();
const row = (recordedAt: string | null) => ({ due_at: due, grace_minutes: 10, recorded_at: recordedAt });

describe('AC-STC-011 checkpoint state against due time plus grace', () => {
  it('is on time when recorded at the end of the grace', () => {
    expect(checkpointState(row(at(10)), new Date(at(60)))).toBe('on_time');
  });
  it('is late when recorded one minute after the grace', () => {
    expect(checkpointState(row(at(11)), new Date(at(60)))).toBe('late');
  });
  it('is late while unrecorded after the grace', () => {
    expect(checkpointState(row(null), new Date(at(11)))).toBe('late');
  });
  it('is pending while unrecorded inside the grace', () => {
    expect(checkpointState(row(null), new Date(at(10)))).toBe('pending');
  });
});

describe('AC-STC-031 the flag reads the day the page already lists (#3249)', () => {
  // The server's `work_order_checkpoint_flag` is `exists (a checkpoint of the day whose state is 'late')`, and
  // `site_checkpoints_for_day` computes that same state per row — so one read answers both.
  it('is flagged while any checkpoint of the day is late, recorded late or not', () => {
    expect(checkpointFlag([{ state: 'on_time' }, { state: 'late' }])).toBe(true);
    expect(checkpointFlag([{ state: 'late' }, { state: 'pending' }])).toBe(true);
  });
  it('is not flagged while every checkpoint is on time or still inside its grace', () => {
    expect(checkpointFlag([{ state: 'on_time' }, { state: 'pending' }])).toBe(false);
  });
  it('a day with no checkpoint is never flagged', () => {
    expect(checkpointFlag([])).toBe(false);
  });
});

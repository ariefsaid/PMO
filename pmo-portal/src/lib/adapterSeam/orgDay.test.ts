import { describe, expect, it } from 'vitest';
import { orgDayIso, readOrgDay } from './orgDay';

describe('orgDayIso (#3804)', () => {
  const at0600Jakarta = new Date('2025-12-31T23:00:00Z');
  it('06:00 on 1 January in Jakarta is 1 January, not the UTC day', () => {
    expect(orgDayIso('Asia/Jakarta', at0600Jakarta)).toBe('2026-01-01');
    expect(orgDayIso('UTC', at0600Jakarta)).toBe('2025-12-31');
  });
  it('a missing zone reads as UTC, as the database does', () => {
    expect(orgDayIso(null, at0600Jakarta)).toBe('2025-12-31');
  });
  it('adds days across a month end', () => {
    expect(orgDayIso('Asia/Jakarta', at0600Jakarta, 7)).toBe('2026-01-08');
    expect(orgDayIso('UTC', new Date('2026-01-28T10:00:00Z'), 7)).toBe('2026-02-04');
  });
  it('reads the zone of the organisation', async () => {
    const client = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { default_timezone: 'Asia/Jakarta' }, error: null }) }) }) }) };
    await expect(readOrgDay(client, 'o1', 0, at0600Jakarta)).resolves.toBe('2026-01-01');
  });
  it('a failed read throws and never guesses a day', async () => {
    const client = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'x' } }) }) }) }) };
    await expect(readOrgDay(client, 'o1')).rejects.toThrow('time zone');
  });
});

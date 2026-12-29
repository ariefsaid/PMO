import { beforeEach, describe, expect, it, vi } from 'vitest';

const limit = vi.fn();
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { from: () => ({ select: () => ({ limit }) }) },
}));

import { getVisibleOrganizationId } from './organizations';

// The one failure posture for every organisation-setting write: refuse, never guess, never default.
describe('getVisibleOrganizationId failure posture', () => {
  beforeEach(() => limit.mockReset());

  it('returns the id of the single readable organisation', async () => {
    limit.mockResolvedValue({ data: [{ id: 'org-1' }], error: null });
    await expect(getVisibleOrganizationId()).resolves.toBe('org-1');
  });

  it('refuses when the read fails, with the database error', async () => {
    limit.mockResolvedValue({ data: null, error: { message: 'boom', code: 'XX000' } });
    await expect(getVisibleOrganizationId('nope')).rejects.toMatchObject({ message: 'boom', code: 'XX000' });
  });

  it('refuses with the caller message when no organisation is readable', async () => {
    limit.mockResolvedValue({ data: [], error: null });
    await expect(getVisibleOrganizationId('nope')).rejects.toMatchObject({ message: 'nope', code: '42501' });
  });

  it('refuses rather than take the first row when two are readable', async () => {
    limit.mockResolvedValue({ data: [{ id: 'a' }, { id: 'b' }], error: null });
    await expect(getVisibleOrganizationId('nope')).rejects.toMatchObject({ code: 'no-org' });
  });
});

// A setting reader passes null: only "no organisation" becomes null, so the reader can show its own default.
describe('getVisibleOrganizationId(null) for setting readers', () => {
  beforeEach(() => limit.mockReset());

  it('returns null when no organisation is readable', async () => {
    limit.mockResolvedValue({ data: [], error: null });
    await expect(getVisibleOrganizationId(null)).resolves.toBeNull();
  });

  it('still throws when the read fails, and when two organisations are readable', async () => {
    limit.mockResolvedValue({ data: null, error: { message: 'boom', code: 'XX000' } });
    await expect(getVisibleOrganizationId(null)).rejects.toMatchObject({ message: 'boom', code: 'XX000' });
    limit.mockResolvedValue({ data: [{ id: 'a' }, { id: 'b' }], error: null });
    await expect(getVisibleOrganizationId(null)).rejects.toMatchObject({ code: 'no-org' });
  });
});

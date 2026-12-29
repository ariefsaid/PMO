import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ limit: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { from: () => ({ select: () => ({ limit: h.limit, eq: h.eq, maybeSingle: h.maybeSingle }) }) },
}));

import { organizationRepository } from './organizations';

// A printed document leaves the name out when it cannot be read; it never fails for it (#2687, #2688).
describe('organizationRepository.getName', () => {
  beforeEach(() => {
    h.limit.mockReset().mockResolvedValue({ data: [{ id: 'org-1' }], error: null });
    h.maybeSingle.mockReset().mockResolvedValue({ data: { name: 'Acme' }, error: null });
    h.eq.mockReset().mockReturnValue({ maybeSingle: h.maybeSingle });
  });

  it('reads the name of the one organisation the shared resolver finds', async () => {
    await expect(organizationRepository.getName()).resolves.toBe('Acme');
    expect(h.eq).toHaveBeenCalledWith('id', 'org-1');
  });

  it.each([
    ['no organisation is readable', { data: [], error: null }],
    ['two organisations are readable', { data: [{ id: 'a' }, { id: 'b' }], error: null }],
    ['the organisation read fails', { data: null, error: { message: 'boom', code: 'XX000' } }],
  ])('gives no name when %s', async (_case, answer) => {
    h.limit.mockResolvedValue(answer);
    await expect(organizationRepository.getName()).resolves.toBeNull();
    expect(h.eq).not.toHaveBeenCalled();
  });

  it('gives no name when the name read fails', async () => {
    h.maybeSingle.mockResolvedValue({ data: null, error: { message: 'boom', code: 'XX000' } });
    await expect(organizationRepository.getName()).resolves.toBeNull();
  });
});

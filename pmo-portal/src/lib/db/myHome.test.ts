import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));

import { getMyHome } from './myHome';

beforeEach(() => {
  h.rpc.mockReset().mockResolvedValue({ data: null, error: null });
});

describe('getMyHome (AC-S20)', () => {
  it('an already-cancelled signal sends no request and rejects with AbortError', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(getMyHome(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('hands the caller\'s signal to the home request', async () => {
    const abortSignal = vi.fn(() => Promise.resolve({ data: null, error: null }));
    h.rpc.mockImplementation(() => Object.assign(Promise.resolve({ data: null, error: null }), { abortSignal }));
    const { signal } = new AbortController();
    await getMyHome(signal);
    expect(abortSignal).toHaveBeenCalledWith(signal);
  });
});

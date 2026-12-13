import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
import { readHomeNeeds } from './homeNeeds';

beforeEach(() => h.rpc.mockReset());

it('AC-S21-001 reads the home queues in one request, preserving successful and failed sources', async () => {
  const snapshot = { sources: { approvals: [], manpower: [] }, failed: ['supplierTotals'], counts: { procurement: 0 } };
  h.rpc.mockResolvedValue({ data: snapshot, error: null });
  expect(await readHomeNeeds()).toEqual(snapshot);
  expect(h.rpc.mock.calls).toEqual([['my_home_needs']]);
});

it('AC-S21-002 preserves the database refusal for inactive or light members', async () => {
  h.rpc.mockResolvedValue({ data: null, error: { message: 'Forbidden', code: '42501' } });
  await expect(readHomeNeeds()).rejects.toMatchObject({ code: '42501' });
});

it('AC-S21-003 an absent snapshot is unknown, never an empty queue', async () => {
  h.rpc.mockResolvedValue({ data: null, error: null });
  await expect(readHomeNeeds()).rejects.toThrow();
});

it('rejects a malformed partial snapshot rather than losing failure state', async () => {
  h.rpc.mockResolvedValue({ data: { sources: {} }, error: null });
  await expect(readHomeNeeds()).rejects.toThrow('Home queues unavailable');
});

it('passes a presentation role while keeping the database as the access authority', async () => {
  h.rpc.mockResolvedValue({ data: { sources: { approvals: [] }, failed: [], counts: {} }, error: null });
  await readHomeNeeds('Engineer');
  expect(h.rpc.mock.calls).toEqual([['my_home_needs', { p_home_role: 'Engineer' }]]);
});

it.each(['Executive', 'Admin', 'Finance', 'Project Manager'] as const)(
  'reads the %s home waiting snapshot with one request', async (role) => {
    const snapshot = { sources: { approvals: [], manpower: [] }, failed: [], counts: {} };
    h.rpc.mockResolvedValue({ data: snapshot, error: null });
    expect(await readHomeNeeds(role)).toEqual(snapshot);
    expect(h.rpc.mock.calls).toEqual([['my_home_needs', { p_home_role: role }]]);
  },
);

it('the Engineer decision card asks for queues only, without rereading its personal sections', async () => {
  h.rpc.mockResolvedValue({ data: { sources: { approvals: [] }, failed: [], counts: {} }, error: null });
  await readHomeNeeds('Engineer', true);
  expect(h.rpc.mock.calls).toEqual([['my_home_needs', { p_home_role: 'Engineer', p_waits_only: true }]]);
});

it.each([-1, '2', null])('rejects an invalid per-kind count %s', async (count) => {
  h.rpc.mockResolvedValue({ data: { sources: { approvals: [] }, failed: [], counts: { timesheets: count } }, error: null });
  await expect(readHomeNeeds()).rejects.toThrow('Home queues unavailable');
});

it('an absent approvals source remains unknown rather than a fabricated empty queue', async () => {
  h.rpc.mockResolvedValue({ data: { sources: {}, failed: [], counts: {} }, error: null });
  await expect(readHomeNeeds()).rejects.toThrow('Home queues unavailable');
});

import { describe, it, expect, vi } from 'vitest';

const h = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('@/src/lib/supabase/client', () => {
  const q: Record<string, unknown> = {};
  for (const k of ['select', 'eq', 'order']) q[k] = () => q;
  q.range = () => Promise.resolve({ data: h.rows, error: null });
  return { supabase: { from: () => q } };
});

import { listResponsibleCandidates } from './workOrderResponsible';

describe('AC-UW-019 the responsible-person picker', () => {
  it('does not offer a foreman or a field user, who cannot open the work order, and keeps a disabled person available so an existing name can show', async () => {
    h.rows = [
      { id: 'a', full_name: 'Office Eli', built_in_role: 'engineer', status: 'active' },
      { id: 'b', full_name: 'Mandor Budi', built_in_role: 'foreman', status: 'active' },
      { id: 'c', full_name: 'Field Fay', built_in_role: 'field_user', status: 'active' },
      { id: 'd', full_name: 'Plain Pia', built_in_role: null, status: 'active' },
      { id: 'e', full_name: 'Gone Gus', built_in_role: 'engineer', status: 'disabled' },
    ];
    await expect(listResponsibleCandidates()).resolves.toEqual([
      { id: 'a', name: 'Office Eli', status: 'active' },
      { id: 'd', name: 'Plain Pia', status: 'active' },
      { id: 'e', name: 'Gone Gus', status: 'disabled' },
    ]);
  });
});

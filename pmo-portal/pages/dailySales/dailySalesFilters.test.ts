import { describe, it, expect, vi } from 'vitest';
import type { TFunction } from 'i18next';

/** The pickers say when a list is cut: a list of more than 50 people comes in pages, and a typed name narrows it. */
const h = vi.hoisted(() => ({ people: [] as Array<{ id: string; code: string; name: string }> }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { dailySiteReport: { listLinkPeople: async () => h.people }, project: {} } }));
vi.mock('@/src/lib/repositories/crews', () => ({ crewRepository: { list: async () => [] } }));
import { dailySalesFilterDefs } from './dailySalesFilters';

const t = ((key: string) => key) as unknown as TFunction;
const signal = new AbortController().signal;

describe('daily sales foreman picker (desktop chips)', () => {
  it('pages 120 people by 50 with a next cursor, and the last page has none', async () => {
    h.people = Array.from({ length: 120 }, (_, i) => ({ id: `f${i}`, code: `P${i}`, name: `Person ${String(i + 1).padStart(3, '0')}` }));
    const foreman = dailySalesFilterDefs(t, '', false).find((d) => d.key === 'foreman')!;
    const page = async (cursor?: string) => (await foreman.loadOptions!('', { signal, cursor })) as { items: Array<{ label: string }>; nextCursor?: string };
    const first = await page();
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).toBe('50');
    const last = await page('100');
    expect(last.items).toHaveLength(20);
    expect(last.nextCursor).toBeUndefined();
  });

  it('finds a name outside the first 50 when it is typed', async () => {
    h.people = Array.from({ length: 120 }, (_, i) => ({ id: `f${i}`, code: `P${i}`, name: `Person ${String(i + 1).padStart(3, '0')}` }));
    const foreman = dailySalesFilterDefs(t, '', false).find((d) => d.key === 'foreman')!;
    const found = (await foreman.loadOptions!('Person 117', { signal })) as { items: Array<{ label: string }> };
    expect(found.items.map((i) => i.label)).toEqual(['Person 117']);
  });
});

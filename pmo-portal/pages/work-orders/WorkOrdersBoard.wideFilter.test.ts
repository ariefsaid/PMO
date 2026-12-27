import { expect, it, vi } from 'vitest';

vi.hoisted(() => {
  window.matchMedia = ((query: string) => ({ matches: query === '(min-width: 1280px)', media: query, addEventListener: () => {}, removeEventListener: () => {} })) as never;
});
const loads = vi.hoisted(() => ({ filter: 0 }));
vi.mock('../lists/ListFilterChips', () => { loads.filter++; return { ListFilterChips: () => null }; });

// The narrow screen, which loads the filters when they are opened, is in WorkOrdersBoard.listBlock.test.tsx.
it('loads the filters with the page on a wide screen, where the toolbar shows them at once', async () => {
  await import('./WorkOrdersBoard');
  await vi.waitFor(() => expect(loads.filter).toBe(1));
});

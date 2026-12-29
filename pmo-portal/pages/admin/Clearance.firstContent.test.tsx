import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import Clearance from './Clearance';

/** #3541: the checklist items are this page's first content; the people below wait for them. */
const h = vi.hoisted(() => {
  const answered = (data: unknown) => ({ data, isPending: false, isError: false, refetch: () => undefined });
  return { answered, setting: answered(true), items: answered([]) };
});
vi.mock('@/src/hooks/usePeople', () => ({ usePeoplePage: () => h.answered({ rows: [], total: 0 }) }));
vi.mock('@/src/hooks/useClearance', () => ({
  useClearanceItems: () => h.items, useClearanceSummary: () => h.answered([]), useClearanceDue: () => h.answered([]),
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => h.setting }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));

const slow = { ...h.answered(undefined), isPending: true };
const failed = { ...h.answered(undefined), isError: true };

describe('#3541 first content of the Clearance page', () => {
  beforeEach(() => { h.setting = h.answered(true); h.items = h.answered([]); });
  it.each([
    ['slow setting', { setting: slow }, 'pending'],
    ['failed setting', { setting: failed }, undefined],
    ['checklist turned off', { setting: h.answered(false) }, 'ready'],
    ['slow items', { items: slow }, 'pending'],
    ['failed items', { items: failed }, undefined],
    ['no items', {}, 'ready'],
  ])('%s', (_name, state, expected) => {
    Object.assign(h, state);
    render(<ToastProvider><MemoryRouter initialEntries={['/clearance']}><Clearance /></MemoryRouter></ToastProvider>);
    expect(document.querySelector('[data-first-content]')?.getAttribute('data-first-content')).toBe(expected);
  });
});

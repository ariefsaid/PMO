import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import Clearance from './Clearance';

/** #3541, #3856: the people are this page's first content; the checklist items behind the header button wait for them. */
const h = vi.hoisted(() => {
  const answered = (data: unknown) => ({ data, isPending: false, isError: false, refetch: () => undefined });
  return { answered, setting: answered(true), people: answered({ rows: [], total: 0 }) };
});
vi.mock('@/src/hooks/usePeople', () => ({ usePeoplePage: () => h.people }));
vi.mock('@/src/hooks/useClearance', () => ({
  useClearanceItems: () => h.answered([]), useClearanceSummary: () => h.answered([]), useClearanceDue: () => h.answered([]),
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => h.setting }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));

const slow = { ...h.answered(undefined), isPending: true };
const failed = { ...h.answered(undefined), isError: true };

describe('#3541 first content of the Clearance page', () => {
  beforeEach(() => { h.setting = h.answered(true); h.people = h.answered({ rows: [], total: 0 }); });
  it.each([
    ['slow setting', { setting: slow }, 'pending'],
    ['failed setting', { setting: failed }, undefined],
    ['checklist turned off', { setting: h.answered(false) }, 'ready'],
    ['slow people', { people: slow }, 'pending'],
    ['failed people', { people: failed }, undefined],
    ['no people', {}, 'ready'],
  ])('%s', (_name, state, expected) => {
    Object.assign(h, state);
    render(<ToastProvider><MemoryRouter initialEntries={['/clearance']}><Clearance /></MemoryRouter></ToastProvider>);
    expect(document.querySelector('[data-first-content]')?.getAttribute('data-first-content')).toBe(expected);
  });
});

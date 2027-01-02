/**
 * #3448 — a source chip shows a short name in the person's language, never the catalog sentence the
 * server sends as the title. Also: the list pages a reader may open come from the same inputs the menu uses.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { CATALOG } from '../../../../supabase/functions/agent-chat/catalog/catalog.generated';
import { SourceChips } from './SourceChips';
import { sourceLink, RECORD_LIST_PATH, NO_LIST_PAGE } from './sourceLinks';
import { shortTitle, SOURCE_NAV_PATH } from './sourceLabel';
import type { AnswerSource } from '@/src/lib/agent/runtime/port';

const read = (lang: string) => JSON.parse(readFileSync(resolve(__dirname, `../../../public/locales/${lang}/assistantPanel.json`), 'utf8'));

describe('short chip names', () => {
  const en = read('en').sources.types as Record<string, string>;
  const id = read('id').sources.types as Record<string, string>;
  it.each(CATALOG.entities.map((e) => e.key))('%s has a short name in English and Indonesian', (key) => {
    for (const names of [en, id]) {
      expect(typeof names[key], key).toBe('string');
      expect(names[key].length).toBeGreaterThan(0);
      expect(names[key].length).toBeLessThanOrEqual(28);
    }
  });
  it('names no type the catalog lacks', () => {
    const keys = CATALOG.entities.map((e) => e.key);
    expect(Object.keys(en).filter((k) => !keys.includes(k))).toEqual([]);
    expect(Object.keys(id).filter((k) => !keys.includes(k))).toEqual([]);
  });
  it('cuts an old or unknown title before the first colon or bracket', () => {
    expect(shortTitle('Work orders (client jobs): number, title, status')).toBe('Work orders');
    expect(shortTitle('Absence reports: person, work date')).toBe('Absence reports');
    expect(shortTitle('Projects')).toBe('Projects');
  });
  it('points each menu-named type at a real list page', () => {
    for (const key of Object.keys(SOURCE_NAV_PATH)) expect(RECORD_LIST_PATH[key], key).toBeDefined();
  });
});

describe('SourceChips text', () => {
  const real = (key: string): AnswerSource => ({
    kind: 'record', key, title: CATALOG.entities.find((e) => e.key === key)!.description.en,
  });
  const show = (sources: AnswerSource[]) => render(<MemoryRouter><SourceChips sources={sources} allowedPaths={new Set()} /></MemoryRouter>);
  it('shows a short name, not the catalog sentence', () => {
    show([real('absence_reports'), real('work_orders')]);
    expect(screen.getByText('Absence reports')).toBeInTheDocument();
    expect(screen.queryByText(/work date and reason/)).toBeNull();
    expect(screen.queryByText(/client jobs/)).toBeNull();
  });
  it('falls back to the cut title for an unknown key', () => {
    show([{ kind: 'record', key: 'something_new', title: 'Something new (setup): a, b' }]);
    expect(screen.getByText('Something new')).toBeInTheDocument();
  });
  it('survives a key that names an object property', () => {
    show([{ kind: 'record', key: 'constructor', title: 'Odd (x): y' }, { kind: 'record', key: '__proto__', title: 'Proto: y' }]);
    expect(screen.getByText('Odd')).toBeInTheDocument();
    expect(screen.getByText('Proto')).toBeInTheDocument();
  });
});

describe('sourceLink with property-name keys', () => {
  it('gives no link and does not throw', () => {
    for (const key of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(sourceLink({ kind: 'record', key, title: 'x' }, new Set(['/projects']))).toBeUndefined();
    }
  });
  it('keeps quantity changes unlinked: the menu does not offer that page', () => {
    expect(NO_LIST_PAGE).toContain('quantity_change_requests');
    expect(RECORD_LIST_PATH.quantity_change_requests).toBeUndefined();
  });
});

const flags = vi.hoisted(() => ({ clearance: false, paymentRequests: false, leave: false, safety: false, order: false }));
vi.mock('@/src/auth/impersonation', () => ({
  useOptionalRealRole: () => 'Admin',
  useEffectiveRole: () => ({ effectiveRole: 'Admin', realRole: 'Admin' }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: undefined }) }));
vi.mock('@/src/hooks/useClearanceMenuOn', () => ({ useClearanceMenuOn: () => flags.clearance, useMenuSwitchOn: (key: string) => key === 'paymentRequests' && flags.paymentRequests }));
vi.mock('@/src/hooks/useLeaveEnabled', () => ({ useLeaveEnabled: () => flags.leave }));
vi.mock('@/src/hooks/useSafetyMenuOn', () => ({ useSafetyMenuOn: () => flags.safety }));
vi.mock('@/src/hooks/useOrderJobRoles', () => ({ useMayOrderPurchases: () => flags.order }));

describe('useListPathAccess uses the menu inputs', () => {
  beforeEach(() => { flags.clearance = false; flags.paymentRequests = false; flags.leave = false; flags.safety = false; flags.order = false; });
  it('offers the clearance list only where the organisation switched clearance on', async () => {
    const { useListPathAccess } = await import('./useListPathAccess');
    expect(renderHook(() => useListPathAccess()).result.current.has('/clearance')).toBe(false);
    flags.clearance = true;
    expect(renderHook(() => useListPathAccess()).result.current.has('/clearance')).toBe(true);
  });
  it('offers the payment requests only where the organisation switched them on', async () => {
    const { useListPathAccess } = await import('./useListPathAccess');
    expect(renderHook(() => useListPathAccess()).result.current.has('/payment-requests')).toBe(false);
    flags.paymentRequests = true;
    expect(renderHook(() => useListPathAccess()).result.current.has('/payment-requests')).toBe(true);
  });
  it('still offers the always-on pages', async () => {
    const { useListPathAccess } = await import('./useListPathAccess');
    expect(renderHook(() => useListPathAccess()).result.current.has('/projects')).toBe(true);
  });
});

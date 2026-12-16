import React from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import id from '@/public/locales/id/common.json';
import en from '@/public/locales/en/common.json';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const runtime = vi.hoisted(() => ({ createRun: vi.fn(), followUp: vi.fn(), control: vi.fn(), subscribe: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ session: { access_token: 'test' } }) }));
vi.mock('@/src/lib/agent/runtime/pmoNativeRuntime', () => ({
  PmoNativeRuntime: class {
    createRun = runtime.createRun;
    followUp = runtime.followUp;
    control = runtime.control;
    subscribe = runtime.subscribe;
  },
}));
vi.mock('@/src/lib/features', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/lib/features')>(),
  isFeatureEnabled: (key: string) => key === 'agentAssistant',
}));
vi.mock('@/src/hooks/usePaletteMaterialRequests', () => ({ usePaletteMaterialRequests: () => ({ items: [], isFetching: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/hooks/useReferenceRecordSearch', () => ({
  useReferenceRecordSearch: () => ({ data: undefined, isFetching: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/lib/db/agentThreads', () => ({ listAgentThreads: vi.fn().mockResolvedValue([]) }));
vi.mock('@/src/lib/db/agentEvents', () => ({ listRunEvents: vi.fn().mockResolvedValue([]) }));
vi.mock('@/src/lib/db/agentRuns', () => ({ getRunHeartbeat: vi.fn().mockResolvedValue({ last_progress_at: new Date().toISOString(), status: 'running' }) }));

vi.mock('@/src/hooks/useCachedRecordLists', () => ({ useCachedRecordLists: () => ({ lists: { projects: [], opportunities: [], procurements: [], companies: [], contacts: [], userViews: [] }, resolved: true }) }));
vi.mock('@/src/hooks/useRecordSearch', async (importOriginal) => ({ ...await importOriginal<typeof import('@/src/hooks/useRecordSearch')>(), useRecordSearch: () => ({ records: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: { crm: true, procurement: true, timesheets: true, agent_assistant: true } }) }));
vi.mock('@/src/hooks/useUserViews', () => ({ useUserViews: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/auth/useIsOperator', () => ({ useOperatorMembership: () => ({ isOperator: false, isError: false }), useIsOperator: () => false }));
const roleState = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('@/src/auth/impersonation', async (importOriginal) => ({ ...await importOriginal<typeof import('@/src/auth/impersonation')>(), useOptionalRealRole: () => roleState.value, useEffectiveRole: () => ({ effectiveRole: roleState.value, realRole: roleState.value, canImpersonate: false, viewAs: vi.fn() }) }));
const setEntity = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/agent/context/useAgentContext', () => ({ useAgentContext: () => ({ setEntity, getContext: () => ({}) }), useAgentContextPublisher: () => ({ setEntity }), useAgentContextChange: () => '' }));
vi.mock('@/src/components/shell', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/components/shell')>(),
  AppShell: ({ rail, header }: { rail: React.ReactNode; header: React.ReactNode }) => <>{rail}{header}</>,
}));

import { AgentRuntimeProvider } from '@/src/lib/agent/runtime/AgentRuntimeProvider';
import { ShellChrome } from '@/App';

// The app preloads the desktop rail on entry. This vocabulary test mounts ShellChrome directly.
// RailSlot tests cover a cold import, including focus and recovery.
beforeAll(async () => {
  await Promise.all([import('@/src/components/shell/Rail'), import('@/src/components/shell/CommandPalette')]);
}, 60_000);

const LocationProbe = () => { const loc = useLocation(); return <output data-testid="location">{loc.pathname + loc.search}</output>; };
/** `App` mounts a QueryClientProvider above the shell (#2699's price-visibility sync reads the cache). */
const withQueryClient = (ui: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);


describe('UXS-006 localized shell vocabulary', () => {
  it('UXS-006 UXS-030: rail, palette and breadcrumb share Bahasa vocabulary and English aliases', async () => {
    roleState.value = 'Project Manager';
    const i18n = i18next.createInstance();
    await i18n.init({ lng: 'id', fallbackLng: 'en', defaultNS: 'common', resources: { en: { common: en }, id: { common: id } } });
    const user = userEvent.setup();
    render(withQueryClient(<I18nextProvider i18n={i18n}><MemoryRouter><AgentRuntimeProvider><ShellChrome /><LocationProbe /></AgentRuntimeProvider></MemoryRouter></I18nextProvider>));
    const rail = await screen.findByRole('navigation', { name: /primary navigation|navigasi utama/i });
    expect(within(rail).getByRole('link', { name: /^Tugas Saya/ })).toBeVisible();
    expect(within(rail).queryByRole('link', { name: 'Supplier' })).not.toBeInTheDocument();
    expect(document.querySelector('#rail-my-tasks-hint')).toBeNull();
    const choose = async (query: string, name: RegExp, location: string, crumb: string) => {
      await user.keyboard('{Control>}k{/Control}');
      await user.type(await screen.findByRole('combobox'), query);
      await user.click(await screen.findByRole('option', { name }));
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(location));
      // C4 (fan-out round 1): the breadcrumb landmark is named from the catalogue, so the lookup is
      // bilingual like the rail's one above — the Indonesian name is "Jejak navigasi".
      const breadcrumb = screen.getByRole('navigation', { name: /breadcrumb|jejak navigasi/i });
      expect(breadcrumb.querySelector('[aria-current="page"]')).toHaveTextContent(crumb);
    };
    await choose('perusahaan', /^Perusahaan$/, '/companies', 'Perusahaan');
    // With CRM on the rail hides the Suppliers alias — and the palette Navigate group must hide
    // it too (registry parity: the vendors entry is unlessFeature-gated like its Rail twin).
    await user.keyboard('{Control>}k{/Control}');
    await user.type(await screen.findByRole('combobox'), 'supplier');
    expect(screen.queryByRole('option', { name: /^Supplier$/ })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await choose('my tasks', /^Tugas Saya/, '/my-tasks', 'Tugas Saya');
  });
});

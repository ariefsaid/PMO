import React from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { invalidateOrgReads } from '@/src/lib/db/orgSettingsBatch';

/**
 * #2990: the settings overview reads its on/off states through the real hooks and repositories; only the network is faked.
 * `requests` holds one line per request, `refuse` names the columns or tables whose read fails.
 */
const h = vi.hoisted(() => ({ requests: [] as string[], refuse: new Set<string>(), row: {} as Record<string, unknown>, hidePrices: { data: false as boolean | null, error: null as unknown } }));
vi.mock('@/src/lib/supabase/client', () => {
  const answer = (table: string, columns: string) => {
    const denied = [...h.refuse].find((name) => columns.includes(name) || table === name);
    if (denied) return { data: null, error: { message: `refused ${denied}`, code: '42501' } };
    return { data: table === 'organizations' ? [h.row] : [{ enabled: false }], error: null };
  };
  const from = (table: string) => ({ select: (columns: string) => {
    h.requests.push(`${table}: ${columns}`);
    const result = answer(table, columns);
    const one = async () => ({ ...result, data: result.data?.[0] ?? null });
    const rows = { limit: () => rows, maybeSingle: one, then: (done: (value: unknown) => unknown) => Promise.resolve(result).then(done) };
    return rows;
  } });
  const rpc = async (name: string) => { h.requests.push(`rpc ${name}`); return h.hidePrices; };
  return { supabase: { from, rpc, auth: {} } };
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'admin', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/AuthContext', async (original) => ({ ...(await original<typeof import('@/src/auth/AuthContext')>()), AuthContext: React.createContext({ currentUser: { id: 'admin', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('../Administration', () => ({ AdministrationAllSettingsFrame: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
import AllSettings from './AllSettings';

/** Every setting whose state the overview reads: its name on the page and what its read asks for. */
const READ_SETTINGS: [name: string, read: string][] = [
  ['Management views', 'management_views_enabled'],
  ['Module: people and crews', 'module_people_crews'],
  ['Module: site day', 'module_site_day'],
  ['Module: stock', 'module_stock'],
  ['Module: purchasing extras', 'module_purchasing_extras'],
  ['Module: billing extras', 'module_billing_extras'],
  ['Quantity Surveyors see validated daily report revenue', 'qs_report_revenue_enabled'],
  ['Site reports post stock', 'dsr_stock_issue'],
  ['Order needed-by date', 'po_needed_by_required_from'],
  ['Three-way match', 'org_three_way_match_settings'],
  ['Claims over the claimable quantity', 'claim_quantity_over_cap'],
  ['Work-order checklist editing', 'work_order_checklist_enabled'],
  ['Labour cost', 'labour_cost_settings'],
  ['Monthly equipment plan', 'org_equipment_plan_settings'],
  ['Project Control Manager schedules reports', 'pcm_scheduled_reports_enabled'],
];
const row = (name: string) => within(screen.getByRole('link', { name }).closest('li') as HTMLElement);
const view = () => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AllSettings /></QueryClientProvider></MemoryRouter>,
);

beforeEach(() => {
  invalidateOrgReads();
  h.requests.length = 0;
  h.refuse.clear();
  h.hidePrices = { data: false, error: null };
  h.row = {
    management_views_enabled: false, module_people_crews: false, module_site_day: false, module_stock: false, module_purchasing_extras: false,
    module_billing_extras: false, qs_report_revenue_enabled: false, dsr_stock_issue: false, dsr_stock_issue_items: 'all', po_needed_by_required_from: null,
    claim_quantity_over_cap: 'warn', work_order_checklist_enabled: false, pcm_scheduled_reports_enabled: false,
    org_three_way_match_settings: null, labour_cost_settings: null, org_equipment_plan_settings: null,
  };
});

it('reads every state in one request beside the hide-prices answer the signed-in shell already holds', async () => {
  view();
  for (const [name] of READ_SETTINGS) await waitFor(() => expect(row(name).getByText('Off')).toBeInTheDocument());
  expect(row('Hide prices from requesters').getByText('Off')).toBeInTheDocument();
  expect(h.requests.filter((r) => r !== 'rpc get_hide_prices_enabled')).toHaveLength(1);
});

it('shows On for each setting that is on', async () => {
  h.hidePrices = { data: true, error: null };
  h.row = {
    management_views_enabled: true, module_people_crews: true, module_site_day: true, module_stock: true, module_purchasing_extras: true,
    module_billing_extras: true, qs_report_revenue_enabled: true, dsr_stock_issue: true, dsr_stock_issue_items: 'all', po_needed_by_required_from: '2026-12-01T00:00:00Z',
    claim_quantity_over_cap: 'block', work_order_checklist_enabled: true, pcm_scheduled_reports_enabled: true,
    org_three_way_match_settings: { enabled: true }, labour_cost_settings: { enabled: true }, org_equipment_plan_settings: { enabled: true },
  };
  view();
  for (const [name] of READ_SETTINGS) await waitFor(() => expect(row(name).getByText('On')).toBeInTheDocument());
  expect(await row('Hide prices from requesters').findByText('On')).toBeInTheDocument();
});

it.each(READ_SETTINGS)('a failed read of %s shows no state, and the other settings keep theirs', async (name, read) => {
  h.refuse.add(read);
  view();
  for (const [other] of READ_SETTINGS) if (other !== name) await waitFor(() => expect(row(other).getByText('Off')).toBeInTheDocument());
  await waitFor(() => expect(h.requests.length).toBeGreaterThan(READ_SETTINGS.length)); // each setting asked again on its own
  expect(row(name).queryByText(/^(On|Off)$/)).toBeNull();
});

it('a failed hide-prices read shows no state', async () => {
  h.hidePrices = { data: null, error: { message: 'refused', code: '42501' } };
  view();
  await waitFor(() => expect(row('Labour cost').getByText('Off')).toBeInTheDocument());
  expect(row('Hide prices from requesters').queryByText(/^(On|Off)$/)).toBeNull();
});

it('shows no state at all when no organisation row comes back for the settings outside the switch module', async () => {
  h.row = undefined as unknown as Record<string, unknown>;
  view();
  await waitFor(() => expect(h.requests.length).toBeGreaterThan(0));
  await waitFor(() => expect(row('Module: stock').getByText('Off')).toBeInTheDocument());
  for (const name of ['Site reports post stock', 'Three-way match', 'Labour cost', 'Monthly equipment plan']) expect(row(name).queryByText(/^(On|Off)$/)).toBeNull();
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { can } from '@/src/auth/policy';
import type { Role } from '@/src/auth/AuthContext';
import { ALL_ROLES } from '@/src/auth/coarseRoles';

const select = vi.fn();
const update = vi.fn();
const rpc = vi.fn();
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { from: () => ({ select: (cols: string) => select(cols), update: (patch: unknown) => update(patch) }), rpc: (name: string, args?: unknown) => rpc(name, args) },
}));

import { orgSwitchKey, orgSwitchQuery } from '@/src/lib/routeQueries/useOrgSwitch';
import { HIDE_PRICES_ENABLED_KEY } from '@/src/hooks/useHidePrices';
import { PO_NEEDED_BY_REQUIRED_QUERY_KEY } from '@/src/hooks/usePoNeededBy';
import { CLAIM_OVER_CAP_KEY } from '@/src/hooks/useClaimOverCap';
import { ORG_SWITCHES, orgSwitch, orgSwitchRepository, type OrgSwitchKey } from './orgSwitches';

const keys = Object.keys(ORG_SWITCHES) as OrgSwitchKey[];

describe('organisation switch registry (#2746)', () => {
  it.each(keys)('AC-OSM-006 can("manage") for %s allows exactly its declared writers', (key) => {
    const { manage, writers } = orgSwitch(key);
    const allowed = (ALL_ROLES as readonly Role[]).filter((realRole) => can('manage', manage, { realRole }));
    expect([...allowed].sort()).toEqual([...writers].sort());
  });

  // The server side of AC-OSM-006: each switch's writers equal its server write's gate. Every slice-1 switch is Admin-only
  // (set_org_crew_loans_enabled, the organizations Admin update policy, set_built_in_roles_enabled,
  // set_org_discipline_profit_enabled, set_safety_records_enabled, set_stock_wo_transfers), proved by the pgTAP files the plan lists.
  it('AC-OSM-006 every slice-1 switch is Admin-only, as its server write is', () => {
    for (const key of keys) expect(orgSwitch(key).writers).toEqual(['Admin']);
  });

  describe('column adapter', () => {
    beforeEach(() => { select.mockReset(); update.mockReset(); });

    it('AC-OSM-007 reads the column of the one visible organisation row', async () => {
      select.mockReturnValue({ limit: () => Promise.resolve({ data: [{ clearance_checklist_enabled: true }], error: null }) });
      await expect(orgSwitchRepository.read('clearance')).resolves.toBe(true);
      expect(select).toHaveBeenCalledTimes(1);
      const selectedColumns = (select.mock.calls[0]?.[0] as string).split(',');
      expect(selectedColumns).toEqual(expect.arrayContaining([
        'clearance_checklist_enabled', 'default_currency', 'default_locale', 'default_number_locale',
        'default_timezone', 'lifecycle_state', 'leave_requests_enabled', 'leave_approver_role', 'module_people_crews',
      ]));
    });

    it('AC-OSM-007 a module is read and written as its own organizations column (#2746)', async () => {
      select.mockReturnValueOnce({ limit: () => Promise.resolve({ data: [{ module_stock: false }], error: null }) });
      await expect(orgSwitchRepository.read('moduleStock')).resolves.toBe(false);
      expect(select).toHaveBeenCalledWith('module_stock');
      select.mockReturnValueOnce({ limit: () => Promise.resolve({ data: [{ id: 'org-1' }], error: null }) });
      update.mockReturnValue({ eq: () => ({ select: () => Promise.resolve({ data: [{ id: 'org-1' }], error: null }) }) });
      await orgSwitchRepository.write('moduleBillingExtras', false);
      expect(update).toHaveBeenCalledWith({ module_billing_extras: false });
    });

    it('AC-OSM-007 writes by that row id', async () => {
      select.mockReturnValue({ limit: () => Promise.resolve({ data: [{ id: 'org-1' }], error: null }) });
      const eq = vi.fn(() => ({ select: () => Promise.resolve({ data: [{ id: 'org-1' }], error: null }) }));
      update.mockReturnValue({ eq });
      await orgSwitchRepository.write('clearance', true);
      expect(update).toHaveBeenCalledWith({ clearance_checklist_enabled: true });
      expect(eq).toHaveBeenCalledWith('id', 'org-1');
    });

    it('AC-OSM-007 refuses when more than one organisation row is visible', async () => {
      select.mockReturnValue({ limit: () => Promise.resolve({ data: [{ id: 'a' }, { id: 'b' }], error: null }) });
      await expect(orgSwitchRepository.write('clearance', true)).rejects.toMatchObject({ code: 'no-org' });
      expect(update).not.toHaveBeenCalled();
    });

    it('AC-OSM-007 a write RLS filtered to nothing is refused with 42501', async () => {
      select.mockReturnValue({ limit: () => Promise.resolve({ data: [{ id: 'org-1' }], error: null }) });
      update.mockReturnValue({ eq: () => ({ select: () => Promise.resolve({ data: [], error: null }) }) });
      await expect(orgSwitchRepository.write('clearance', true)).rejects.toMatchObject({ code: '42501' });
    });
  });
});

describe('the settings moved onto the switch module (#2990)', () => {
  const row = (data: Record<string, unknown>) => select.mockReturnValue({ limit: () => Promise.resolve({ data: [data], error: null }) });
  beforeEach(() => { select.mockReset(); update.mockReset(); rpc.mockReset(); });

  it.each([
    ['orderNeededBy', { po_needed_by_required_from: null }, false],
    ['orderNeededBy', { po_needed_by_required_from: '2026-12-01T00:00:00Z' }, true],
    ['claimOverCap', { claim_quantity_over_cap: 'warn' }, false],
    ['claimOverCap', { claim_quantity_over_cap: 'block' }, true],
    ['workOrderChecklist', { work_order_checklist_enabled: true }, true],
  ] as const)('%s with %j stored reads %s', async (key, stored, on) => {
    row(stored);
    await expect(orgSwitchRepository.read(key)).resolves.toBe(on);
  });

  it('each keeps its own save function', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await orgSwitchRepository.write('hidePrices', true);
    expect(rpc).toHaveBeenLastCalledWith('set_hide_prices_enabled', { p_enabled: true });
    await orgSwitchRepository.write('orderNeededBy', false);
    expect(rpc).toHaveBeenLastCalledWith('set_po_needed_by_required', { p_on: false });
    await orgSwitchRepository.write('workOrderChecklist', true);
    expect(rpc).toHaveBeenLastCalledWith('set_org_work_order_checklist_edit', { p_enabled: true });
    row({ id: 'org-1' });
    update.mockReturnValue({ eq: () => ({ select: () => Promise.resolve({ data: [{ id: 'org-1' }], error: null }) }) });
    await orgSwitchRepository.write('claimOverCap', true);
    expect(update).toHaveBeenLastCalledWith({ claim_quantity_over_cap: 'block' });
    await orgSwitchRepository.write('claimOverCap', false);
    expect(update).toHaveBeenLastCalledWith({ claim_quantity_over_cap: 'warn' });
  });

  it.each(['orderNeededBy', 'claimOverCap', 'workOrderChecklist'] as const)('a failed read of %s is an error, never off', async (key) => {
    select.mockReturnValue({ limit: () => Promise.resolve({ data: null, error: { message: 'denied', code: '42501' } }) });
    await expect(orgSwitchRepository.read(key)).rejects.toMatchObject({ code: '42501' });
  });

  it('a failed read of hidePrices is an error, never off, and is not retried', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'denied', code: '42501' } });
    await expect(orgSwitchRepository.read('hidePrices')).rejects.toMatchObject({ code: '42501' });
    expect(orgSwitchQuery('org-1', 'hidePrices')).toMatchObject({ retry: false });
  });

  it('a change reaches the hook the feature screens read', () => {
    expect(orgSwitchKey('org-1', 'hidePrices')).toEqual([HIDE_PRICES_ENABLED_KEY, 'org-1']);
    expect(orgSwitchKey('org-1', 'orderNeededBy')).toEqual([PO_NEEDED_BY_REQUIRED_QUERY_KEY, 'org-1']);
    expect(orgSwitch('claimOverCap').refreshes).toEqual([CLAIM_OVER_CAP_KEY]);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  call: null as { fn: string; args: unknown } | null,
  data: null as unknown,
  err: null as { message: string; code?: string } | null,
}));

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { rpc: async (fn: string, args: unknown) => { h.call = { fn, args }; return { data: h.err ? null : h.data, error: h.err }; } },
}));

import { getDailyReportSteps, markReportChecked, parseDsrSteps, saveCheck, setDailyReportSteps } from './dsrCheckStep';

const ANSWER = { check_step: true, enter_roles: ['quantity_surveyor'], check_roles: [], validate_roles: ['site_supervisor'], checker_sees_revenue: true, built_in_roles_enabled: true };

describe('the check step settings and writes', () => {
  beforeEach(() => { h.call = null; h.data = null; h.err = null; });

  it('reads the settings through the server function', async () => {
    h.data = ANSWER;
    expect(await getDailyReportSteps()).toEqual({ checkStep: true, enterRoles: ['quantity_surveyor'], checkRoles: [], validateRoles: ['site_supervisor'], checkerSeesRevenue: true, builtInRolesEnabled: true });
    expect(h.call?.fn).toBe('get_daily_report_steps');
  });

  it('refuses a malformed answer instead of showing the step as off', () => {
    expect(() => parseDsrSteps(null)).toThrow();
    expect(() => parseDsrSteps({ enter_roles: [] })).toThrow();
  });

  it('sends the four values the server wants', async () => {
    h.data = ANSWER;
    await setDailyReportSteps({ checkStep: true, enterRoles: ['quantity_surveyor'], checkRoles: ['engineer'], checkerSeesRevenue: false }, true);
    expect(h.call).toEqual({ fn: 'set_daily_report_steps', args: { p_check_step: true, p_enter_roles: ['quantity_surveyor'], p_check_roles: ['engineer'], p_checker_sees_revenue: false } });
  });

  it('sends empty role lists while built-in roles are off', async () => {
    h.data = { ...ANSWER, built_in_roles_enabled: false };
    await setDailyReportSteps({ checkStep: true, enterRoles: ['quantity_surveyor'], checkRoles: ['engineer'], checkerSeesRevenue: true }, false);
    expect(h.call?.args).toMatchObject({ p_enter_roles: [], p_check_roles: [] });
  });

  it('keeps the refusal code of a failed settings write', async () => {
    h.err = { message: 'DSR_CHECK_NOBODY: nobody could check', code: 'P0001' };
    await expect(setDailyReportSteps({ checkStep: true, enterRoles: [], checkRoles: [], checkerSeesRevenue: false }, true)).rejects.toMatchObject({ message: expect.stringContaining('DSR_CHECK_NOBODY') });
  });

  it('saves only the keys a line carries, so a key left out keeps its stored value', async () => {
    h.data = '2026-12-30T10:00:00.5+00:00';
    const rev = await saveCheck('r1', '2026-12-30T09:00:00+00:00', [
      { id: 'l1', quantity: '34' },
      { id: 'l2', removed: true },
      { description: 'Weld joints', unit: 'titik', quantity: '4' },
    ]);
    expect(rev).toBe('2026-12-30T10:00:00.5+00:00');
    expect(h.call).toEqual({ fn: 'dsr_save_check', args: {
      p_report: 'r1', p_expected_revision: '2026-12-30T09:00:00+00:00',
      p_lines: [{ id: 'l1', quantity: '34' }, { id: 'l2', removed: true }, { description: 'Weld joints', unit: 'titik', quantity: '4' }],
    } });
  });

  it('marks the report as checked with the reason, and leaves the reason out when there is none', async () => {
    await markReportChecked('r1', 'rev', 'Measured on site');
    expect(h.call).toEqual({ fn: 'dsr_mark_checked', args: { p_report: 'r1', p_expected_revision: 'rev', p_reason: 'Measured on site' } });
    await markReportChecked('r1', 'rev', null);
    expect(h.call?.args).toEqual({ p_report: 'r1', p_expected_revision: 'rev' });
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { EquipmentAssetRow, EquipmentCostingRow } from '@/src/lib/db/equipment';
import { EquipmentCostingForm } from './EquipmentCostingForm';

const h = vi.hoisted(() => ({
  preview: { mutateAsync: vi.fn(), isPending: false },
  save: { mutateAsync: vi.fn(), isPending: false },
}));
vi.mock('@/src/hooks/useEquipment', () => ({
  usePreviewCosting: () => h.preview,
  useSaveCosting: () => h.save,
}));
vi.mock('@/src/hooks/useOrgFxContext', () => ({
  useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useErpnextBinding', () => ({ useErpnextBinding: () => ({ data: { status: 'active' }, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useAccountCatalogue', () => ({ useAccountCatalogue: () => ({ isSuccess: true, data: { source: 'mirror', accounts: [] } }) }));

const asset = { id: 'a1', code: 'EX-200', name: 'Excavator 200', default_unit: 'hours', org_id: 'o1' } as unknown as EquipmentAssetRow;
const current = {
  setting_key: 'k1', version: 1, basis: 'actual_cost', work_rate: null, standby_rate: null, rate_unit: 'hours',
  match_account: '', match_account_group: '', match_cost_center: '', match_party_type: '', match_party: '',
  effective_from: '2026-01-01', effective_to: null, count_standby: false, is_current: true, voided: false,
} as unknown as EquipmentCostingRow;

const mount = () =>
  render(
    <ToastProvider>
      <EquipmentCostingForm asset={asset} current={current} projectName={() => 'Alpha'} money={(n) => `Rp ${n}`} onClose={() => {}} />
    </ToastProvider>,
  );

/**
 * #2092 (WIG, Forms) — the costing rule's typed code fields are ERP CODES, not prose: no spellcheck
 * squiggle or autocorrect may rewrite a code while it is typed. #3574: the ledger account and the account group
 * are chosen from the account list, so there is no account text left to rewrite.
 */
describe('#2092 EquipmentCostingForm — account codes drop spellcheck', () => {
  it('#2092 AC1: cost centre and party are spellcheck-free, and the accounts are chosen, not typed', () => {
    mount();
    for (const label of ['Cost centre (optional)', 'Party (optional)']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('spellcheck', 'false');
    }
    for (const label of ['Ledger account', 'Account group (instead of one account)']) {
      expect(screen.getByRole('combobox', { name: label })).toBeInTheDocument();
      expect(screen.queryByRole('textbox', { name: label })).not.toBeInTheDocument();
    }
  });
});

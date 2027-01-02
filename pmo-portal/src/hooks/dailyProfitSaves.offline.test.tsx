import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager, type UseMutationResult } from '@tanstack/react-query';
import { useEndAssetMonthlyCost, useSaveAssetMonthlyCost } from './useEquipment';
import { useEquipmentWorkingHours } from './useEquipmentAvailability';
import { useDailyProfitSetupMutations } from './useDailyProfitSetup';
import { useHomeProjectMutations } from './useHomeProjects';
import { useBillCoverMutations } from './useProcurementDetail';
import { useNonWorkingDateMutations } from './useWorkOrderDailyTarget';
import { useSetWorkWeekdays } from './useWorkOrderRevenuePlan';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
// The browser has no connection: each request ends at once.
vi.mock('@/src/lib/supabase/client', () => {
  const lost = () => Promise.reject(new TypeError('Failed to fetch'));
  return { supabase: { rpc: lost, from: lost, auth: { getSession: lost } } };
});

afterEach(() => onlineManager.setOnline(true));

type Save = Pick<UseMutationResult<unknown, Error, never>, 'mutate' | 'isPaused' | 'isPending' | 'isError'>;
const saves: [string, () => unknown, unknown][] = [
  ['the home project of a person', () => useHomeProjectMutations('person', 'w1').save, { projectId: 'p1', startsOn: '2026-07-01' }],
  ['the cancel of a move', () => useHomeProjectMutations('machine', 'm1').cancel, 'h1'],
  ['the monthly cost', () => useSaveAssetMonthlyCost(), { assetId: 'm1', startsOn: '2026-07-01', amount: 1, currency: 'USD' }],
  ['ending the monthly cost', () => useEndAssetMonthlyCost(), { id: 'c1', endsOn: '2026-10-31' }],
  ['the days of a bill', () => useBillCoverMutations('b1', 'p1').save, { id: null, assetId: 'm1', coverFrom: '2026-07-01', coverTo: '2026-07-02' }],
  ['the removal of the days of a bill', () => useBillCoverMutations('b1', 'p1').remove, 'c1'],
  ['the fuel settings', () => useDailyProfitSetupMutations().saveSettings, { fuelMethod: 'price' }],
  ['a cost group', () => useDailyProfitSetupMutations().saveGroup, { key: 'fuel', name: 'Fuel' }],
  ['a fuel price', () => useDailyProfitSetupMutations().saveFuelPrice, { startsOn: '2026-07-01', pricePerLitre: 1, currency: 'USD' }],
  ['the removal of a fuel price', () => useDailyProfitSetupMutations().archiveFuelPrice, 'f1'],
  ['the working weekdays', () => useSetWorkWeekdays(), [1, 2, 3]],
  ['the hours of a day', () => useEquipmentWorkingHours(), '8'],
  ['a new non-working date', () => useNonWorkingDateMutations().add, { date: '2026-07-01', label: '' }],
  ['a changed non-working date', () => useNonWorkingDateMutations().replace, { date: '2026-07-01', oldLabel: null, createdAt: 'x', label: '' }],
  ['a removed non-working date', () => useNonWorkingDateMutations().remove, { date: '2026-07-01', oldLabel: null, createdAt: 'x' }],
];

it.each(saves)('without a connection, %s answers at once and is not sent later', async (_name, useSave, input) => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  onlineManager.setOnline(false);
  const { result } = renderHook(() => useSave() as Save, { wrapper });
  act(() => result.current.mutate(input as never));
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.isPaused).toBe(false);
});

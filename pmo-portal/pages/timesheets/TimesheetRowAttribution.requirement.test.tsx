import React from 'react';
import i18next from 'i18next';
import idLocale from '@/public/locales/id/timesheets.json';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({
  CostAttributionFields: ({ requireWorkOrder }: { requireWorkOrder?: boolean }) => <span data-required={String(requireWorkOrder)}>picker</span>,
}));
import { TimesheetRowAttribution } from './TimesheetRowAttribution';

it('explains the missing work order on the correct row and does not require one on an internal project', async () => {
  i18next.addResourceBundle('id', 'timesheets', idLocale, true, true);
  await i18next.changeLanguage('id');
  const rows = [
    { rowId: 'r1', projectId: 'p1', project: 'Site', attribution: { workOrderId: null, disciplineId: null } },
    { rowId: 'r2', projectId: 'p2', project: 'Internal', attribution: { workOrderId: null, disciplineId: null } },
  ];
  render(<AfterFirstDataContext.Provider value><TimesheetRowAttribution rows={rows} onChange={() => {}} requirements={{ p1: 'required', p2: 'optional' }} missing={['r1']} /></AfterFirstDataContext.Provider>);
  expect(screen.getByRole('alert')).toHaveTextContent('Pilih SPK. Proyek ini memakai SPK.');
  expect(screen.getAllByText('picker').map((node) => node.getAttribute('data-required'))).toEqual(['true', 'false']);
  await i18next.changeLanguage('en');
});

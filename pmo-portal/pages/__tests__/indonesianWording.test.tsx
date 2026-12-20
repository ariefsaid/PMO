import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next, { type i18n as I18nInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { can } from '@/src/auth/policy';
import type { Role } from '@/src/auth/AuthContext';
import { incidentGroupOptions, incidentViewOptions } from '../incidents/list/incidentListConfig';
import { meetingGroupOptions, meetingViewOptions } from '../meetings/list/meetingListConfig';
import { quantityChangeGroupOptions, quantityChangeViewOptions } from '../quantityChanges/list/quantityChangeListConfig';
import { certificateGroupOptions, certificateViewOptions } from '../subcontractCertificates/list/certificateListConfig';
import { siteReportGroupOptions } from '../siteReports/list/siteReportListConfig';
import { workOrderGroupOptions } from '../work-orders/workOrdersListView';
import { incidentTasksCollection } from '../incidentCollections';
import { meetingActionItemsCollection } from '../meetingCollections';

const roleState = vi.hoisted(() => ({ role: 'Project Manager' as Role }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) => can(action as never, entity as never, { realRole: roleState.role }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useVendorOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useCrews', () => ({ CREW_QUERY_ROOTS: ['crews'], useCrews: () => ({ data: [] }) }));
vi.mock('@/src/lib/repositories/crews', () => ({
  crewRepository: {
    list: vi.fn().mockResolvedValue([]),
    workerRefs: vi.fn().mockResolvedValue([]),
    allRoles: vi.fn().mockResolvedValue([]),
    allMembers: vi.fn().mockResolvedValue([]),
    create: vi.fn(),
    place: vi.fn(),
  },
}));

import { CrewImports } from '../crews/CrewImports';
import { TimesheetWeekToolbar } from '../timesheets/TimesheetWeekToolbar';

const TEST_NAMESPACES = [
  'common',
  'commonPages',
  'ui',
  'status',
  'incidents',
  'meetings',
  'quantityChanges',
  'subcontractCertificates',
  'siteReport',
  'finance',
  'financeHub',
  'journals',
  'workOrders',
  'projects',
  'crm',
  'procurementList',
  'sales',
  'administration',
  'stock',
  'imprest',
  'import',
  'crews',
  'timesheets',
] as const;

function loadCatalogue(locale: 'en' | 'id', namespace: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(process.cwd(), `public/locales/${locale}/${namespace}.json`), 'utf8')) as Record<string, unknown>;
}

function createLocaleInstance(lng: 'en' | 'id'): I18nInstance {
  const resources = {
    en: Object.fromEntries(TEST_NAMESPACES.map((ns) => [ns, loadCatalogue('en', ns)])),
    id: Object.fromEntries(TEST_NAMESPACES.map((ns) => [ns, loadCatalogue('id', ns)])),
  };
  const instance = i18next.createInstance();
  void instance.init({
    lng,
    fallbackLng: false,
    defaultNS: 'common',
    fallbackNS: ['common', 'commonPages'],
    ns: [...TEST_NAMESPACES],
    resources,
    initImmediate: false,
    interpolation: { escapeValue: false },
  });
  return instance;
}

describe('Story 12.3 — Indonesian group, tab and menu wording', () => {
  const idI18n = createLocaleInstance('id');
  const enI18n = createLocaleInstance('en');

  describe('E12-REQ-10 — Group labels and options read "Kelompokkan menurut" across every consumer', () => {
    const groupLabelKeys = [
      'ui:listPage.groupBy',
      'common:viewBuilder.groupBy',
      'finance:billingBoard.groupBy',
      'finance:receivables.groupBy',
      'journals:list.groupBy',
      'quantityChanges:list.groupBy',
      'quantityChanges:workOrder.group.label',
      'siteReport:list.groupBy',
      'siteReport:woSection.group.label',
      'subcontractCertificates:groupBy',
      'workOrders:documents.group.label',
      'workOrders:projectBoard.groupBy.label',
      'incidents:groupBy.label',
      'incidents:tasks.group.label',
      'meetings:group.label',
      'meetings:record.actionItems.group.label',
      'crm:companies.group.label',
      'crm:contacts.group.label',
      'procurementList:view.groupBy',
      'sales:group.label',
      'financeHub:hub.group.label',
      'administration:people.groupBy',
      'stock:materialList.group.label',
      'imprest:receipts.group.label',
      'imprest:open.group.label',
      'projects:groupBy.label',
    ] as const;

    const prefixedGroupOptionKeys = [
      'finance:billingBoard.groupStep',
      'finance:billingBoard.groupProject',
      'finance:billingBoard.groupOwner',
      'finance:receivables.groupStatus',
      'quantityChanges:list.groupNone',
      'quantityChanges:list.groupStatus',
      'quantityChanges:list.groupWorkOrder',
      'quantityChanges:list.groupAuthor',
      'quantityChanges:workOrder.group.none',
      'quantityChanges:workOrder.group.status',
      'siteReport:list.groupNone',
      'siteReport:list.groupCrew',
      'siteReport:list.groupStatus',
      'siteReport:list.groupWorkOrder',
      'siteReport:woSection.group.none',
      'siteReport:woSection.group.status',
      'subcontractCertificates:group.none',
      'subcontractCertificates:group.status',
      'subcontractCertificates:group.vendor',
      'workOrders:documents.group.none',
      'workOrders:documents.group.category',
      'workOrders:documents.group.status',
      'incidents:group.none',
      'incidents:group.status',
      'incidents:group.severity',
      'incidents:group.assignee',
      'incidents:tasks.group.status',
      'meetings:group.none',
      'meetings:group.project',
      'meetings:group.month',
      'meetings:record.actionItems.group.owner',
      'meetings:record.actionItems.group.status',
      'crm:companies.group.none',
      'crm:companies.group.type',
      'crm:companies.group.risk',
      'crm:contacts.group.none',
      'crm:contacts.group.company',
      'crm:contacts.group.title',
      'sales:group.noneOption',
      'sales:group.stage',
      'sales:group.client',
      'sales:group.sector',
      'financeHub:hub.group.none',
      'financeHub:hub.group.supplier',
      'financeHub:hub.group.project',
      'financeHub:hub.fix.payables.groupStep',
      'administration:people.groupNone',
      'administration:people.groupStaff',
      'administration:people.groupJob',
      'stock:materialList.group.none',
      'stock:materialList.group.category',
      'stock:materialList.group.unit',
      'stock:materialList.group.quality',
      'imprest:receipts.group.status',
      'imprest:open.group.purpose',
      'projects:groupBy.none',
      'projects:groupBy.status',
      'projects:groupBy.pm',
      'projects:groupBy.client',
    ] as const;

    it('every Indonesian group label resolves to "Kelompokkan menurut" and has an English counterpart', () => {
      for (const key of groupLabelKeys) {
        expect(idI18n.exists(key), `missing id key ${key}`).toBe(true);
        expect(enI18n.exists(key), `missing en key ${key}`).toBe(true);
        expect(idI18n.t(key), key).toBe('Kelompokkan menurut');
        expect(enI18n.t(key), key).toBe('Group by');
      }
    });

    it('every colon-prefixed Indonesian group option starts with "Kelompokkan menurut: " and has an English counterpart', () => {
      for (const key of prefixedGroupOptionKeys) {
        expect(idI18n.exists(key), `missing id key ${key}`).toBe(true);
        expect(enI18n.exists(key), `missing en key ${key}`).toBe(true);
        const idValue = idI18n.t(key);
        expect(idValue, key).toMatch(/^Kelompokkan menurut: \S+/);
        expect(idValue, key).not.toMatch(/^(Group|Kelompok:|Kelompokkan berdasarkan|Kelompokkan:)/);
        expect(enI18n.t(key).trim().length, `empty en key ${key}`).toBeGreaterThan(0);
      }
    });

    it('list-config and embedded-collection builders emit approved Indonesian group labels and keep all options', () => {
      const tInc = idI18n.getFixedT('id', 'incidents');
      const tMtg = idI18n.getFixedT('id', 'meetings');
      const tQcr = idI18n.getFixedT('id', 'quantityChanges');
      const tCert = idI18n.getFixedT('id', 'subcontractCertificates');
      const tSite = idI18n.getFixedT('id', 'siteReport');
      const tWo = idI18n.getFixedT('id', 'workOrders');

      for (const option of [
        ...incidentGroupOptions(tInc),
        ...meetingGroupOptions(tMtg),
        ...quantityChangeGroupOptions(tQcr),
        ...certificateGroupOptions(tCert),
        ...siteReportGroupOptions(tSite),
      ]) {
        expect(option.label, option.value).toMatch(/^Kelompokkan menurut: /);
      }

      const woGroups = workOrderGroupOptions(tWo, { showProject: true, showDiscipline: true, showArea: true, showGroup: true });
      expect(woGroups.map((o) => o.value)).toEqual(['none', 'status', 'project', 'discipline', 'area', 'group']);
      expect(woGroups.find((o) => o.value === 'area')?.label).toBe('Wilayah');
      expect(woGroups.find((o) => o.value === 'group')?.label).toBe('Grup');

      const incTasks = incidentTasksCollection((k, f) => tInc(k, f), new Map());
      expect(incTasks.group?.label).toBe('Kelompokkan menurut');
      expect(incTasks.group?.options[0]?.label).toBe('Kelompokkan menurut: Status');

      const mtgActions = meetingActionItemsCollection((k, f) => idI18n.t(k, f));
      expect(mtgActions.group?.label).toBe('Kelompokkan menurut');
      expect(mtgActions.group?.options.map((o) => o.label)).toEqual([
        'Kelompokkan menurut: Pemilik',
        'Kelompokkan menurut: Status',
      ]);
    });
  });

  describe('E12-REQ-11 — First tabs read approved Indonesian titles while keeping every existing state', () => {
    it('incidents, meetings, quantity changes and subcontract certificates show approved Indonesian first tabs', () => {
      const tStatus = idI18n.getFixedT('id', 'status');

      const incViews = incidentViewOptions(idI18n.getFixedT('id', 'incidents'), tStatus);
      expect(incViews[0]).toEqual({ value: '', label: 'Semua insiden' });
      expect(incViews.map((v) => v.value)).toEqual(['', 'Open', 'Investigating', 'Closed', 'overdue']);

      const mtgViews = meetingViewOptions(idI18n.getFixedT('id', 'common'), idI18n.getFixedT('id', 'meetings'));
      expect(mtgViews[0]).toEqual({ value: '', label: 'Semua rapat' });
      expect(mtgViews.map((v) => v.value)).toEqual(['', 'archived']);

      const qcrViews = quantityChangeViewOptions(idI18n.getFixedT('id', 'quantityChanges'));
      expect(qcrViews[0]).toEqual({ value: '', label: 'Semua permintaan' });
      expect(qcrViews.map((v) => v.value)).toContain('pending_approval');

      const certViews = certificateViewOptions(idI18n.getFixedT('id', 'subcontractCertificates'));
      expect(certViews[0]).toEqual({ value: '', label: 'Semua sertifikat' });
      expect(certViews.map((v) => v.value)).toContain('draft');
    });

    it('keeps English parity for all four first-tab keys', () => {
      expect(enI18n.t('incidents:views.all')).toBe('All incidents');
      expect(enI18n.t('meetings:views.all')).toBe('All meetings');
      expect(enI18n.t('quantityChanges:list.allRequests')).toBe('All requests');
      expect(enI18n.t('subcontractCertificates:views.all')).toBe('All certificates');
    });
  });

  describe('E12-REQ-12 — Crew import reads "Impor" and timesheet approvals reads "Persetujuan lembar waktu"', () => {
    it('CrewImports renders "Impor" in Indonesian for a permitted role and stays hidden for a restricted role', async () => {
      roleState.role = 'Project Manager';
      const { unmount } = render(
        <I18nextProvider i18n={idI18n}>
          <QueryClientProvider client={new QueryClient()}>
            <CrewImports />
          </QueryClientProvider>
        </I18nextProvider>,
      );

      const trigger = screen.getByRole('button', { name: 'Impor' });
      expect(trigger).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Import$/ })).not.toBeInTheDocument();

      await userEvent.click(trigger);
      expect(screen.getByRole('menuitem', { name: 'Impor kru' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Impor anggota kru' })).toBeInTheDocument();
      unmount();

      roleState.role = 'Engineer';
      render(
        <I18nextProvider i18n={idI18n}>
          <QueryClientProvider client={new QueryClient()}>
            <CrewImports />
          </QueryClientProvider>
        </I18nextProvider>,
      );
      expect(screen.queryByRole('button', { name: /Impor/i })).not.toBeInTheDocument();
    });

    it('TimesheetWeekToolbar renders "Persetujuan lembar waktu" for approvers and hides it from non-approvers', () => {
      const baseProps = {
        weekRangeLabel: '14–20 Des',
        busy: false,
        stepWeek: vi.fn(),
        pendingWeekDelta: null,
        discardHasInvalid: false,
        onCancelDiscard: vi.fn(),
        onConfirmDiscard: vi.fn(),
      };

      const { rerender } = render(
        <I18nextProvider i18n={idI18n}>
          <MemoryRouter>
            <TimesheetWeekToolbar {...baseProps} isApprover pendingCount={0} />
          </MemoryRouter>
        </I18nextProvider>,
      );

      const link = screen.getByRole('link', { name: 'Persetujuan lembar waktu' });
      expect(link).toHaveAttribute('href', '/approvals?scope=timesheets');
      expect(screen.queryByText(/Persetujuan timesheet/i)).not.toBeInTheDocument();

      rerender(
        <I18nextProvider i18n={idI18n}>
          <MemoryRouter>
            <TimesheetWeekToolbar {...baseProps} isApprover pendingCount={3} />
          </MemoryRouter>
        </I18nextProvider>,
      );
      expect(screen.getByRole('link', { name: 'Persetujuan lembar waktu · 3 menunggu' })).toBeInTheDocument();

      rerender(
        <I18nextProvider i18n={idI18n}>
          <MemoryRouter>
            <TimesheetWeekToolbar {...baseProps} isApprover={false} pendingCount={0} />
          </MemoryRouter>
        </I18nextProvider>,
      );
      expect(screen.queryByRole('link', { name: /Persetujuan lembar waktu/i })).not.toBeInTheDocument();
    });

    it('keeps English parity for import and timesheet approval keys', () => {
      expect(enI18n.t('import:import')).toBe('Import');
      expect(enI18n.t('timesheets:approvalQueue.navLink')).toBe('Timesheet approvals');
      expect(enI18n.t('timesheets:approvalQueue.navLinkAwaiting', { n: '3' })).toBe('Timesheet approvals · 3 awaiting');
    });
  });
});

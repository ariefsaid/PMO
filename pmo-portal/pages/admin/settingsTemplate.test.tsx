import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

// Each Administration panel body sits on the settings template: SettingsSection (data-settings-section) and SettingRow (data-slot=setting-row).
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/components/admin/ModuleGate', () => ({ ModuleGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/src/components/admin/OrgSwitchSetting', () => ({ OrgSwitchSetting: () => <p>switch</p> }));
vi.mock('@/src/components/integrations/IntegrationsView', () => ({ IntegrationsView: () => <p>integrations view</p> }));
vi.mock('@/src/components/feedback/FeedbackSurveysSetting', () => ({ FeedbackSurveysSetting: () => <p>surveys</p> }));
vi.mock('@/src/components/emailNotifications/ScheduledReportsSetting', () => ({ ScheduledReportsSetting: () => <p>scheduled reports</p> }));
vi.mock('@/src/components/stock/TransferModeSettings', () => ({ TransferModeSettings: () => <p>transfer</p> }));
vi.mock('@/src/components/finance/DoneNotClaimedReminder', () => ({ DoneNotClaimedReminder: () => <p>reminder</p> }));
vi.mock('./IdleCostScopeField', () => ({ default: () => <p>idle</p> }));
vi.mock('../materialRequests/ApproverInboxSetting', () => ({ ApproverInboxSetting: () => <p>inbox</p> }));
vi.mock('./AccountingStatus', () => ({ default: () => <p>AccountingStatus</p> }));
const accountingModules = vi.hoisted(() => ({ budgetLoaded: false }));
vi.mock('./BudgetAccountMap', () => { accountingModules.budgetLoaded = true; return { default: () => <p>BudgetAccountMap</p> }; });
vi.mock('./CostDisciplines', () => ({ default: () => <p>CostDisciplines</p> }));
vi.mock('./CostCategories', () => ({ default: () => <p>CostCategories</p> }));
vi.mock('./CostCategoryMapping', () => ({ default: () => <p>CostCategoryMapping</p> }));
vi.mock('./dailyProfit/CostGroupsCard', () => ({ default: () => <p>CostGroupsCard</p> }));
vi.mock('./dailyProfit/FuelPriceCard', () => ({ default: () => <p>FuelPriceCard</p> }));
vi.mock('./DailyReportValidateRoles', () => ({ default: () => <p>DailyReportValidateRoles</p> }));
vi.mock('./ExpenseAccountMap', () => ({ default: () => <p>ExpenseAccountMap</p> }));
vi.mock('./IssueClosingReportSettings', () => ({ default: () => <p>IssueClosingReportSettings</p> }));
vi.mock('./NonWorkingDatesCard', () => ({ default: () => <p>NonWorkingDatesCard</p> }));
vi.mock('./OrderJobRolesSection', () => ({ default: () => <p>OrderJobRolesSection</p> }));
vi.mock('./OrgAttendanceTarget', () => ({ default: () => <p>OrgAttendanceTarget</p> }));
vi.mock('./OrgAttendanceTimeRoles', () => ({ default: () => <section data-settings-section><div data-slot="setting-row">OrgAttendanceTimeRoles</div></section> }));
vi.mock('./OrgBuiltInRoles', () => ({ default: () => <p>OrgBuiltInRoles</p> }));
vi.mock('./OrgClaimOverCap', () => ({ default: () => <p>OrgClaimOverCap</p> }));
vi.mock('./OrgDownPaymentItem', () => ({ default: () => <p>OrgDownPaymentItem</p> }));
vi.mock('./OrgFiscalYearStart', () => ({ default: () => <p>OrgFiscalYearStart</p> }));
vi.mock('./OrgHidePrices', () => ({ default: () => <p>OrgHidePrices</p> }));
vi.mock('./OrgIssueTypes', () => ({ default: () => <p>OrgIssueTypes</p> }));
vi.mock('./OrgOrderNeededBy', () => ({ default: () => <p>OrgOrderNeededBy</p> }));
vi.mock('./OrgPaymentChannels', () => ({ default: () => <p>OrgPaymentChannels</p> }));
vi.mock('./OrgPerformanceIndices', () => ({ default: () => <p>OrgPerformanceIndices</p> }));
vi.mock('./OrgProcurementGates', () => ({ default: () => <p>OrgProcurementGates</p> }));
vi.mock('./OrgProjectClassificationOptions', () => ({ default: () => <p>OrgProjectClassificationOptions</p> }));
vi.mock('./OrgProjectNumberPattern', () => ({ default: () => <p>OrgProjectNumberPattern</p> }));
vi.mock('./OrgPurchaseLines', () => ({ default: () => <p>OrgPurchaseLines</p> }));
vi.mock('./OrgStageNames', () => ({ default: () => <p>OrgStageNames</p> }));
vi.mock('./OrgTaxDefault', () => ({ default: () => <p>OrgTaxDefault</p> }));
vi.mock('@/src/hooks/useOrgTaxDefault', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useOrgTaxDefault')>()), useOrgTaxDefaultQuery: () => ({ isPending: false }) }));
vi.mock('./OrgThreeWayMatch', () => ({ default: () => <p>OrgThreeWayMatch</p> }));
vi.mock('./OrgVendorTaxAccounts', () => ({ default: () => <p>OrgVendorTaxAccounts</p> }));
vi.mock('./OrgWithholdingAccount', () => ({ default: () => <p>OrgWithholdingAccount</p> }));
vi.mock('./OrgWorkInHandCapacity', () => ({ default: () => <p>OrgWorkInHandCapacity</p> }));
vi.mock('./PurchaseOrderSettingsSection', () => ({ default: () => <p>PurchaseOrderSettingsSection</p> }));
vi.mock('./RevenuePlanSettings', () => ({ default: () => <p>RevenuePlanSettings</p> }));
vi.mock('./SafetyLists', () => ({ default: () => <p>SafetyLists</p> }));
vi.mock('./SiteCheckpointTemplate', () => ({ default: () => <p>SiteCheckpointTemplate</p> }));
vi.mock('./SiteReportLists', () => ({ default: () => <p>SiteReportLists</p> }));
vi.mock('./LineColumns', () => ({ default: () => <p>LineColumns</p> }));
vi.mock('./SpendApprovers', () => ({ default: () => <p>SpendApprovers</p> }));
vi.mock('./StockIssueCostSettings', () => ({ default: () => <p>StockIssueCostSettings</p> }));
vi.mock('./WorkOrderCloseoutTemplate', () => ({ default: () => <p>WorkOrderCloseoutTemplate</p> }));
vi.mock('./WorkOrderLists', () => ({ default: () => <p>WorkOrderLists</p> }));
vi.mock('./WorkOrderTypes', () => ({ default: () => <p>WorkOrderTypes</p> }));

import PeoplePanel from './panels/People';
import AccountingPanel from './panels/Accounting';
import ProjectsPanel from './panels/Projects';
import IntegrationsPanel from './panels/Integrations';
import OrgModules from './OrgModules';

const props = { label: (id: string) => id, isOperator: false, orgId: 'o' } as unknown as React.ComponentProps<typeof PeoplePanel>;
const inTemplate = (c: HTMLElement) => { expect(c.querySelector('[data-settings-section]')).not.toBeNull(); expect(c.querySelector('[data-slot="setting-row"]')).not.toBeNull(); };

describe('administration sections render inside the settings template', () => {
  it('loads the accounting header and tax settings before lower groups', async () => {
    const page = (ready: boolean) => <MemoryRouter><AfterFirstDataContext.Provider value={ready}><AccountingPanel {...props} /></AfterFirstDataContext.Provider></MemoryRouter>;
    const view = render(page(false));
    expect(screen.getByText('AccountingStatus')).toBeInTheDocument();
    expect(screen.getByText('OrgTaxDefault')).toBeInTheDocument();
    expect(screen.queryByText('SpendApprovers')).not.toBeInTheDocument();
    expect(screen.queryByText('BudgetAccountMap')).not.toBeInTheDocument();
    expect(accountingModules.budgetLoaded).toBe(false);
    view.rerender(page(true));
    // The code of the lower groups loads after the first data; their settings, and so their reads, wait until the group opens.
    await waitFor(() => expect(document.getElementById('accounting-approvals')).toBeInTheDocument());
    expect(screen.queryByText('SpendApprovers')).not.toBeInTheDocument();
    expect(screen.queryByText('BudgetAccountMap')).not.toBeInTheDocument();
  });
  it('opens a linked accounting setting immediately', async () => {
    render(<MemoryRouter initialEntries={['/administration/accounting#work-order-checklist']}><AfterFirstDataContext.Provider value={false}><AccountingPanel {...props} /></AfterFirstDataContext.Provider></MemoryRouter>);
    expect(await screen.findByText('SpendApprovers')).toBeInTheDocument();
    expect(document.getElementById('work-order-checklist')).toBeInTheDocument();
  });
  it('People', () => { const { container } = render(<MemoryRouter><PeoplePanel {...props} /></MemoryRouter>); inTemplate(container); expect(screen.getByTestId('administration-panel-people')).toBeInTheDocument(); });
  it('Accounting', () => { const { container } = render(<MemoryRouter><AccountingPanel {...props} /></MemoryRouter>); inTemplate(container); expect(container.querySelector('#accounting-tax')).not.toBeNull(); });
  it('Projects', () => { const { container } = render(<MemoryRouter><ProjectsPanel {...props} /></MemoryRouter>); inTemplate(container); expect(container.querySelector('#projects-site')).not.toBeNull(); });
  it('Integrations', () => { const { container } = render(<MemoryRouter><IntegrationsPanel {...props} /></MemoryRouter>); expect(screen.getByText('integrations view')).toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: 'Organization settings' })); inTemplate(container); expect(screen.getByText('scheduled reports').closest('[data-settings-section]')).not.toBeNull(); });
  it('Modules', () => { const { container } = render(<OrgModules />); inTemplate(container); expect(screen.getByRole('region', { name: 'Stock' })).toBeInTheDocument(); });
});

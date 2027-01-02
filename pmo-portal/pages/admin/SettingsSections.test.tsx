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
vi.mock('@/src/components/emailNotifications/EmailNotificationsSetting', () => ({ EmailNotificationsSetting: () => <p>email</p> }));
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
vi.mock('./OrgHidePrices', () => ({ default: () => <input aria-label="Purchase draft" defaultValue="original" /> }));
vi.mock('./OrgIssueTypes', () => ({ default: () => <p>OrgIssueTypes</p> }));
vi.mock('./OrgOrderNeededBy', () => ({ default: () => <p>OrgOrderNeededBy</p> }));
vi.mock('./OrgPaymentChannels', () => ({ default: () => <p>OrgPaymentChannels</p> }));
vi.mock('./OrgPerformanceIndices', () => ({ default: () => <p>OrgPerformanceIndices</p> }));
vi.mock('./OrgProcurementGates', () => ({ default: () => <p>OrgProcurementGates</p> }));
vi.mock('./OrgProjectClassificationOptions', () => ({ default: () => <p>OrgProjectClassificationOptions</p> }));
vi.mock('./OrgProjectNumberPattern', () => ({ default: () => <p>OrgProjectNumberPattern</p> }));
vi.mock('./OrgPurchaseLines', () => ({ default: () => <p>OrgPurchaseLines</p> }));
vi.mock('./OrgStageNames', () => ({ default: () => <p>OrgStageNames</p> }));
vi.mock('./OrgTaxDefault', () => ({ default: () => <input aria-label="Tax draft" defaultValue="original" /> }));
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

import AccountingPanel from './panels/Accounting';
import ProjectsPanel from './panels/Projects';
import { settingsGroupForHash } from '@/src/lib/admin/settingsGroups';
import { AdministrationNavigation } from '../Administration';
import { ORG_SETTINGS } from '@/src/lib/orgSettingsCatalogue';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => viewport.desktop }));
const props = { label: (id: string) => id, isOperator: false, orgId: 'o' } as React.ComponentProps<typeof AccountingPanel>;
function renderPanel(panel: 'accounting' | 'projects', hash: string) {
  const Component = panel === 'accounting' ? AccountingPanel : ProjectsPanel;
  return render(<MemoryRouter initialEntries={[`/administration/${panel}${hash}`]}><AfterFirstDataContext.Provider value={true}><Component {...props} /></AfterFirstDataContext.Provider></MemoryRouter>);
}
describe('one administration settings section', () => {
  it.each([
    ['accounting', '#accounting-tax', 'accounting-tax'],
    ['accounting', '#accounting-approvals', 'accounting-approvals'],
    ['accounting', '#accounting-orders', 'accounting-orders'],
    ['accounting', '#budget-account-map', 'accounting-posting'],
    ['projects', '#projects-numbering', 'projects-numbering'],
    ['projects', '#safety-records', 'projects-site'],
    ['projects', '#work-in-hand-capacity', 'projects-work-orders'],
    ['projects', '#issue-closing-report-settings', 'projects-issues'],
  ] as const)('shows only %s %s including legacy links', async (panel, hash, expected) => {
    const { container } = renderPanel(panel, hash);
    await waitFor(() => expect(container.querySelector<HTMLElement>(`#${expected}`)).toBeVisible());
    const groups = [...container.querySelectorAll<HTMLElement>('[data-settings-group]')];
    expect(groups.filter((group) => !group.closest('[hidden]')).map((group) => group.id)).toEqual([expected]);
  });
  it('resolves existing setting anchors to their groups', () => {
    expect(settingsGroupForHash('accounting', '#line-planning-heading')).toBe('accounting-orders');
    expect(settingsGroupForHash('accounting', '#spend-approvers')).toBe('accounting-approvals');
    expect(settingsGroupForHash('projects', '#org-project-number-pattern')).toBe('projects-numbering');
    for (const id of ['daily-profit-cost-groups', 'daily-profit-fuel-cost']) expect(settingsGroupForHash('projects', `#${id}`)).toBe('projects-site');
    expect(ORG_SETTINGS.qsReportRevenue.route).toBe('/administration/projects#projects-site');
    expect(settingsGroupForHash('accounting', '#org-three-way-match')).toBe('accounting-approvals');
    for (const anchor of ['#payment-request-steps', '#payment-history']) expect(settingsGroupForHash('accounting', anchor)).toBe('accounting-payment-requests');
  });
  it('keeps an unsaved draft when switching between sections', async () => {
    viewport.desktop = true;
    render(<MemoryRouter initialEntries={['/administration/accounting#accounting-tax']}>
      <AfterFirstDataContext.Provider value={true}>
        <AdministrationNavigation section="accounting" sections={['accounting']} isOperator={false} label={(id) => id} />
        <AccountingPanel {...props} />
      </AfterFirstDataContext.Provider>
    </MemoryRouter>);
    fireEvent.change(screen.getByRole('textbox', { name: 'Tax draft' }), { target: { value: 'edited' } });
    fireEvent.click(screen.getByRole('link', { name: 'Purchasing rules' }));
    await waitFor(() => expect(document.getElementById('accounting-orders')).toBeVisible());
    fireEvent.click(screen.getByRole('link', { name: 'Tax and fiscal year' }));
    expect(screen.getByRole('textbox', { name: 'Tax draft' })).toHaveValue('edited');
  });
  it('keeps a later-section draft when returning through the bare accounting route before first data', async () => {
    viewport.desktop = true;
    render(<MemoryRouter initialEntries={['/administration/accounting#accounting-orders']}>
      <AfterFirstDataContext.Provider value={false}>
        <AdministrationNavigation section="accounting" sections={['accounting']} isOperator={false} label={(id) => id} />
        <AccountingPanel {...props} />
      </AfterFirstDataContext.Provider>
    </MemoryRouter>);
    const draft = await screen.findByRole('textbox', { name: 'Purchase draft' });
    fireEvent.change(draft, { target: { value: 'edited' } });
    fireEvent.click(screen.getByRole('link', { name: 'Tax and fiscal year' }));
    fireEvent.click(screen.getByRole('link', { name: 'Purchasing rules' }));
    expect(await screen.findByRole('textbox', { name: 'Purchase draft' })).toHaveValue('edited');
  });
  it('offers section links on desktop and in the phone picker', () => {
    viewport.desktop = true;
    const view = render(<MemoryRouter initialEntries={['/administration/accounting#accounting-orders']}><AdministrationNavigation section="accounting" sections={['accounting', 'projects']} isOperator={false} label={(id) => id} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Purchasing rules' })).toHaveAttribute('href', '/administration/accounting#accounting-orders');
    view.unmount(); viewport.desktop = false;
    render(<MemoryRouter initialEntries={['/administration/accounting#accounting-orders']}><AdministrationNavigation section="accounting" sections={['accounting', 'projects']} isOperator={false} label={(id) => id} /></MemoryRouter>);
    expect(screen.getByRole('option', { name: 'Purchasing rules' })).toHaveValue('/administration/accounting#accounting-orders');
  });
});

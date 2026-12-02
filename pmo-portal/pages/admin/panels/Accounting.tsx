import React from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsGroup, SettingsGroups } from '@/src/components/admin/SettingsGroup';
import { ModuleGate } from '@/src/components/admin/ModuleGate';
import { SectionName } from '@/src/components/admin/SectionName';
import { OrgSwitchSetting } from '@/src/components/admin/OrgSwitchSetting';
import { usePermission } from '@/src/auth/usePermission';
import { settingsGroupLabel } from '../settingsGroups';
import OrgTaxDefault from '../OrgTaxDefault';
import OrgFiscalYearStart from '../OrgFiscalYearStart';
import OrgWithholdingAccount from '../OrgWithholdingAccount';
import OrgVendorTaxAccounts from '../OrgVendorTaxAccounts';
import OrgDownPaymentItem from '../OrgDownPaymentItem';
import SpendApprovers from '../SpendApprovers';
import OrgProcurementGates from '../OrgProcurementGates';
import OrgThreeWayMatch from '../OrgThreeWayMatch';
import OrgClaimOverCap from '../OrgClaimOverCap';
import OrgHidePrices from '../OrgHidePrices';
import OrderJobRolesSection from '../OrderJobRolesSection';
import PurchaseOrderSettingsSection from '../PurchaseOrderSettingsSection';
import OrgPaymentChannels from '../OrgPaymentChannels';
import OrgPurchaseLines from '../OrgPurchaseLines';
import OrgOrderNeededBy from '../OrgOrderNeededBy';
import StockIssueCostSettings from '../StockIssueCostSettings';
import AccountingStatus from '../AccountingStatus';
import BudgetAccountMap from '../BudgetAccountMap';
import ExpenseAccountMap from '../ExpenseAccountMap';
import type { PanelProps } from './types';

/**
 * Administration › Accounting setup. Its own chunk (#3243): opening this section no longer downloads
 * the Users directory, People, Projects, work orders, journals or the Odoo and chart code.
 */
export default function AccountingPanel({ label }: PanelProps) {
  const { t } = useTranslation(['common', 'billingSteps']);
  const may = usePermission();
  return (
    <div data-testid="administration-panel-accounting" className="min-w-0">
      <SectionName name={label('accounting')} />
      <AccountingStatus />
      <SettingsGroups>
        <SettingsGroup
          id="accounting-tax"
          title={settingsGroupLabel(t, 'accounting-tax')}
          note={may('manage', 'orgAccounting') ? undefined : t('administration:admin.taxDefault.adminOnly', 'Only an Admin can change this.')}
        >
          <OrgTaxDefault />
          <OrgFiscalYearStart />
          <OrgWithholdingAccount />
          <OrgVendorTaxAccounts />
          <OrgDownPaymentItem />
        </SettingsGroup>
        <SettingsGroup id="accounting-approvals" title={settingsGroupLabel(t, 'accounting-approvals')}>
          <SpendApprovers />
          <OrgProcurementGates />
          <OrgThreeWayMatch />
          <OrgClaimOverCap />
          <div id="work-order-checklist" className="scroll-mt-4">
            <OrgSwitchSetting setting="workOrderChecklist"
              label={t('billingSteps:settings.workOrderChecklist.label', 'Edit issued work-order checklists')}
              helper={t('billingSteps:settings.workOrderChecklist.helper', 'When on, billing-step runners can add steps to issued work orders, and Finance or an Admin can save a checklist as a template for new work orders.')} />
          </div>
        </SettingsGroup>
        <SettingsGroup id="accounting-orders" title={settingsGroupLabel(t, 'accounting-orders')}>
          <OrgHidePrices />
          <ModuleGate module="modulePurchasingExtras"><OrderJobRolesSection /><PurchaseOrderSettingsSection /></ModuleGate>
          <ModuleGate module="modulePurchasingExtras"><OrgPaymentChannels /></ModuleGate>
          <ModuleGate module="modulePurchasingExtras"><OrgPurchaseLines /></ModuleGate>
          <OrgOrderNeededBy />
        </SettingsGroup>
        <SettingsGroup id="accounting-posting" title={settingsGroupLabel(t, 'accounting-posting')}>
          <StockIssueCostSettings />
          <BudgetAccountMap />
          <ExpenseAccountMap />
        </SettingsGroup>
      </SettingsGroups>
    </div>
  );
}

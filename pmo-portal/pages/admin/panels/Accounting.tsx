import React from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { SettingsGroups } from '@/src/components/admin/SettingsGroup';
import { AdminSection, SettingSlot } from '../SettingSlot';
import { ModuleGate } from '@/src/components/admin/ModuleGate';
import { SectionName } from '@/src/components/admin/SectionName';
import { OrgSwitchSetting } from '@/src/components/admin/OrgSwitchSetting';
import { AdminReadOnlyScope } from '@/src/components/admin/AdminReadOnlyScope';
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
  const afterFirstData = useAfterFirstData();
  const { hash } = useLocation();
  return (
    <div data-testid="administration-panel-accounting" className="min-w-0">
      <SectionName name={label('accounting')} />
      <AdminReadOnlyScope readOnly={!may('manage', 'orgAccounting')} renderNotice={false}>
      <AccountingStatus />
      <SettingsGroups>
        <AdminSection
          id="accounting-tax"
          title={settingsGroupLabel(t, 'accounting-tax')}
          note={may('manage', 'orgAccounting') ? undefined : t('administration:admin.taxDefault.adminOnly', 'Only an Admin can change this.')}
        >
          <SettingSlot split><OrgTaxDefault /></SettingSlot>
          <SettingSlot split><OrgFiscalYearStart /></SettingSlot>
          <SettingSlot split><OrgWithholdingAccount /></SettingSlot>
          <SettingSlot split><OrgVendorTaxAccounts /></SettingSlot>
          <SettingSlot split><OrgDownPaymentItem /></SettingSlot>
        </AdminSection>
        {(afterFirstData || Boolean(hash)) && <>
        <AdminSection id="accounting-approvals" title={settingsGroupLabel(t, 'accounting-approvals')}>
          <SettingSlot split><SpendApprovers /></SettingSlot>
          <SettingSlot split><OrgProcurementGates /></SettingSlot>
          <SettingSlot split><OrgThreeWayMatch /></SettingSlot>
          <SettingSlot split><OrgClaimOverCap /></SettingSlot>
          <SettingSlot>
            <div id="work-order-checklist" className="scroll-mt-4">
              <OrgSwitchSetting setting="workOrderChecklist" deferSave
                label={t('billingSteps:settings.workOrderChecklist.label', 'Edit issued work-order checklists')}
                helper={t('billingSteps:settings.workOrderChecklist.helper', 'When on, billing-step runners can add steps to issued work orders, and Finance or an Admin can save a checklist as a template for new work orders.')} />
            </div>
          </SettingSlot>
        </AdminSection>
        <AdminSection id="accounting-orders" title={settingsGroupLabel(t, 'accounting-orders')}>
          <SettingSlot split><OrgHidePrices /></SettingSlot>
          <ModuleGate module="modulePurchasingExtras"><SettingSlot><OrderJobRolesSection /></SettingSlot><SettingSlot><PurchaseOrderSettingsSection /></SettingSlot></ModuleGate>
          <ModuleGate module="modulePurchasingExtras"><SettingSlot split><OrgPaymentChannels /></SettingSlot></ModuleGate>
          <ModuleGate module="modulePurchasingExtras"><SettingSlot split><OrgPurchaseLines /></SettingSlot></ModuleGate>
          <SettingSlot split><OrgOrderNeededBy /></SettingSlot>
        </AdminSection>
        <AdminSection id="accounting-posting" title={settingsGroupLabel(t, 'accounting-posting')}>
          <SettingSlot split><StockIssueCostSettings /></SettingSlot>
          <SettingSlot><BudgetAccountMap /></SettingSlot>
          <SettingSlot><ExpenseAccountMap /></SettingSlot>
        </AdminSection>
        </>}
      </SettingsGroups>
      </AdminReadOnlyScope>
    </div>
  );
}

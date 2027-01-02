import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AdminSection, SettingSlot } from '../SettingSlot';
import { settingsGroupLabel, type SettingsGroupId } from '@/src/lib/admin/settingsGroups';
import { ModuleGate } from '@/src/components/admin/ModuleGate';
import { OrgSwitchSetting } from '@/src/components/admin/OrgSwitchSetting';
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
import BudgetAccountMap from '../BudgetAccountMap';
import ExpenseAccountMap from '../ExpenseAccountMap';
import { HistoryImport } from '../../payment-requests/imports/HistoryImport';
import { RequestSettingsSection } from '../../payment-requests/settings/RequestSettingsSection';
import { StepSettingsSection } from '../../payment-requests/settings/StepSettingsSection';

/** The group of payment requests has three cards of its own. They mount the first time the group is shown, as `AdminSection` does. */
function PaymentRequestCards({ hidden }: { hidden: boolean }) {
  const [opened, setOpened] = useState(!hidden);
  if (!hidden && !opened) setOpened(true);
  return (
    <div id="accounting-payment-requests" tabIndex={-1} hidden={hidden} data-settings-group className="min-w-0 scroll-mt-4 focus:outline-none">
      {opened && <div className="flex flex-col gap-[var(--space-panel-gap)]"><RequestSettingsSection /><StepSettingsSection /><HistoryImport /></div>}
    </div>
  );
}

export default function AccountingLater({ activeGroup }: { activeGroup: SettingsGroupId }) {
  const { t } = useTranslation(['common', 'billingSteps']);
  return <>
  <AdminSection hidden={activeGroup !== 'accounting-approvals'} id="accounting-approvals" title={settingsGroupLabel(t, 'accounting-approvals')}>
    <SettingSlot split><SpendApprovers /></SettingSlot>
    <SettingSlot split><OrgProcurementGates /></SettingSlot>
    <SettingSlot split><OrgThreeWayMatch /></SettingSlot>
    <SettingSlot split><OrgClaimOverCap /></SettingSlot>
    <SettingSlot>
      <div id="work-order-checklist" className="scroll-mt-4">
        <OrgSwitchSetting setting="workOrderChecklist" deferSave
          label={t('billingSteps:settings.workOrderChecklist.label', 'Edit issued work-order checklists')}
          helper={t('billingSteps:settings.workOrderChecklist.helper', 'When on, billing step runners can add steps to issued work orders, and Finance or an Admin can save a checklist as a template for new work orders.')} />
      </div>
    </SettingSlot>
  </AdminSection>
  <PaymentRequestCards hidden={activeGroup !== 'accounting-payment-requests'} />
  <AdminSection hidden={activeGroup !== 'accounting-orders'} id="accounting-orders" title={settingsGroupLabel(t, 'accounting-orders')}>
    <SettingSlot split><OrgHidePrices /></SettingSlot>
    <ModuleGate module="modulePurchasingExtras"><SettingSlot><OrderJobRolesSection /></SettingSlot><SettingSlot><PurchaseOrderSettingsSection /></SettingSlot></ModuleGate>
    <ModuleGate module="modulePurchasingExtras"><SettingSlot split><OrgPaymentChannels /></SettingSlot></ModuleGate>
    <ModuleGate module="modulePurchasingExtras"><SettingSlot split><OrgPurchaseLines /></SettingSlot></ModuleGate>
    <SettingSlot split><OrgOrderNeededBy /></SettingSlot>
  </AdminSection>
  <AdminSection hidden={activeGroup !== 'accounting-posting'} id="accounting-posting" title={settingsGroupLabel(t, 'accounting-posting')}>
    <SettingSlot split><StockIssueCostSettings /></SettingSlot>
    <SettingSlot><BudgetAccountMap /></SettingSlot>
    <SettingSlot><ExpenseAccountMap /></SettingSlot>
  </AdminSection>
  </>;
}

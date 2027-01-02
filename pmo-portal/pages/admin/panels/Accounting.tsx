import React, { Suspense, useEffect, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { SettingsGroups } from '@/src/components/admin/SettingsGroup';
import { AdminSection, SettingSlot } from '../SettingSlot';
import { SectionName } from '@/src/components/admin/SectionName';
import { AdminReadOnlyScope } from '@/src/components/admin/AdminReadOnlyScope';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgTaxDefaultQuery } from '@/src/hooks/useOrgTaxDefault';
import { settingsGroupForHash, settingsGroupLabel } from '@/src/lib/admin/settingsGroups';
import OrgTaxDefault from '../OrgTaxDefault';
import OrgFiscalYearStart from '../OrgFiscalYearStart';
import OrgWithholdingAccount from '../OrgWithholdingAccount';
import OrgVendorTaxAccounts from '../OrgVendorTaxAccounts';
import OrgDownPaymentItem from '../OrgDownPaymentItem';
import AccountingStatus from '../AccountingStatus';
import type { PanelProps } from './types';

const AccountingLater = lazyWithPreload(() => import('./AccountingLater'));

/**
 * Administration › Accounting setup. Its own chunk (#3243): opening this section no longer downloads
 * the Users directory, People, Projects, work orders, journals or the Odoo and chart code.
 */
export default function AccountingPanel({ label }: PanelProps) {
  const { t } = useTranslation(['common', 'billingSteps']);
  const may = usePermission();
  const afterFirstData = useAfterFirstData();
  const { hash } = useLocation();
  const activeGroup = settingsGroupForHash('accounting', hash);
  const [laterStarted, setLaterStarted] = useState(Boolean(hash || afterFirstData));
  useEffect(() => { if (hash || afterFirstData) setLaterStarted(true); }, [hash, afterFirstData]);
  // The first section is ready when the tax default is read (same key as OrgTaxDefault, no new request).
  // Marking it lets the shell gate open without waiting for the ERP chart read further down.
  const taxDefault = useOrgTaxDefaultQuery();
  return (
    <div data-testid="administration-panel-accounting" data-first-content={taxDefault.isPending ? 'pending' : 'ready'} className="min-w-0">
      <SectionName name={label('accounting')} />
      <AdminReadOnlyScope readOnly={!may('manage', 'orgAccounting')} renderNotice={false}>
      {activeGroup !== 'accounting-payment-requests' && <AccountingStatus />}
      <SettingsGroups>
        <AdminSection
          id="accounting-tax"
          hidden={activeGroup !== 'accounting-tax'}
          title={settingsGroupLabel(t, 'accounting-tax')}
          note={may('manage', 'orgAccounting') ? undefined : t('administration:admin.taxDefault.adminOnly', 'Only an Admin can change this.')}
        >
          <SettingSlot split><OrgTaxDefault /></SettingSlot>
          <SettingSlot split><OrgFiscalYearStart /></SettingSlot>
          <SettingSlot split><OrgWithholdingAccount /></SettingSlot>
          <SettingSlot split><OrgVendorTaxAccounts /></SettingSlot>
          <SettingSlot split><OrgDownPaymentItem /></SettingSlot>
        </AdminSection>
        <Suspense fallback={null}>{(laterStarted || hash || afterFirstData) && <AccountingLater activeGroup={activeGroup} />}</Suspense>
      </SettingsGroups>
      </AdminReadOnlyScope>
    </div>
  );
}

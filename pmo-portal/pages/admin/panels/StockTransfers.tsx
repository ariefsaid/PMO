import React, { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { TransferModeSettings } from '@/src/components/stock/TransferModeSettings';
import { isOwnershipCacheSynced, routeDomainWrite, subscribeOwnershipCache } from '@/src/lib/adapterSeam/ownershipCache';
import { WorkOrderIssueThresholdPanel } from '../../stock/WorkOrderIssueThresholdPanel';
import { StockTransferSettings } from '../../stock/StockTransferSettings';
import StockKeepers from './StockKeepers';

export default function StockTransfers() {
  const { t } = useTranslation();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const context = { record: { viewOnly: realRole !== effectiveRole } };
  const canManage = may('manage', 'warehouse', context);
  const canThreshold = may('manage', 'workOrderIssueThreshold', context);
  const ownership = useSyncExternalStore(subscribeOwnershipCache, () => isOwnershipCacheSynced() ? routeDomainWrite('inventory') : 'unknown');
  return <SettingsSection title={t('administration:adminShell.settingsCard', 'Settings')} notice={!canManage ? <SettingsReadOnlyNotice>{t('administration:stockReceiving.readOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice> : undefined}>
    <TransferModeSettings deferred readOnly={!canManage} />
    {ownership === 'pmo' && <><StockTransferSettings deferred readOnly={!canManage} /><WorkOrderIssueThresholdPanel deferred readOnly={!canThreshold} /></>}
    <StockKeepers readOnly={!canManage} />
  </SettingsSection>;
}

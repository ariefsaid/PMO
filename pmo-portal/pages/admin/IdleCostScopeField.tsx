import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { useSettingDraft } from '@/src/components/admin/useSettingDraft';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { SelectField } from '@/src/components/blocks/fields';
import { useToast } from '@/src/components/blocks/Toast';
import { usePermission } from '@/src/auth/usePermission';
import { useIdleCostEnabled, useIdleCostScope, useSetIdleCostScope } from '@/src/hooks/useIdleCost';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { IdleCostScope } from '@/src/lib/db/idleCost';

/**
 * The "Idle cost covers" choice (idle-with-rent, AC-IWR-012), rendered inside Administration › Modules › Billing extras.
 * #2746 removed the standalone on/off switch card (idle time as cost is on for everyone); this module card is where the
 * catalogue routes the idle-cost settings, so the scope choice lives here. Admin and Finance change it; it stays hidden
 * while idle cost is off (nothing to cover yet) and from viewers who may not read the labour-cost settings. The
 * migration-1730 RPC is the authority (ADR-0016); `can()` only hides what would be refused.
 */
export default function IdleCostScopeField() {
  const { t } = useTranslation('administration');
  const may = usePermission();
  const canView = may('view', 'labourCost');
  const canManage = may('manage', 'labourCost');
  const { toast } = useToast();
  const enabledQ = useIdleCostEnabled(canView);
  const scopeQ = useIdleCostScope(canView);
  const setScope = useSetIdleCostScope();
  const refusals = { '42501': t('idleCost.adminOnly', 'Only an Admin or Finance can change this setting.') };
  const reportError = (error: unknown) => {
    const c = classifyMutationError(error, refusals);
    toast(c.headline, c.detail, 'warning');
  };
  const setting = useSettingDraft<IdleCostScope>({
    value: scopeQ.data, editable: canView && canManage && enabledQ.data === true,
    readFailed: enabledQ.isError || scopeQ.isError, busy: setScope.isPending,
    clearError: setScope.reset,
    save: async (value) => {
      try { await setScope.mutateAsync(value); }
      catch (error) { reportError(error); throw error; }
    },
  });
  const heldNotice = setting.held ? (
    <p role="status" className="text-control text-muted-foreground">
      {t('pageSave.draftHeld', 'Your unsaved change is kept. Reset it or resume editing when access returns.')}
    </p>
  ) : null;
  if (!canView) return heldNotice;
  if (enabledQ.isError || (enabledQ.data === true && scopeQ.isError)) {
    return (
      <>
        {heldNotice}
        <ListState variant="error" title={t('orgSwitch.loadError', 'This setting could not be loaded.')}
          onRetry={() => { if (enabledQ.isError) void enabledQ.refetch(); else void scopeQ.refetch(); }} />
      </>
    );
  }
  if (enabledQ.data !== true || scopeQ.data === undefined) return heldNotice;
  return (
    <div className="space-y-3">
      {heldNotice}
      {setting.remoteChanged && !setting.held && (
        <div role="status" className="space-y-2 text-control text-muted-foreground">
          <p>{t('pageSave.remoteChanged', 'The saved setting changed. Your edit is kept; reset to load the saved value.')}</p>
          <Button variant="outline" size="sm" onClick={setting.reset}>{t('pageSave.reset', 'Reset')}</Button>
        </div>
      )}
      <SelectField id="idle-cost-scope" label={t('idleCost.scope', 'Idle cost covers')} value={setting.value ?? scopeQ.data}
        disabled={setting.disabled}
        helper={t('idleCost.scopeHelper', 'People: idle hours times the crew present each day. Equipment: standby cost of rented equipment on days with idle time. Neither is added to direct cost.')}
        onChange={(v) => setting.shared ? setting.stage(v as IdleCostScope) : setScope.mutate(v as IdleCostScope, { onError: reportError })}
        options={[
          { value: 'labour_average', label: t('idleCost.scopeLabour', 'Idle hours at the average hourly cost') },
          { value: 'people_and_equipment', label: t('idleCost.scopePeopleEquipment', 'People present and rented equipment on standby') },
        ]} />
    </div>
  );
}

import { useSettingDraft } from '@/src/components/admin/useSettingDraft';
import React from 'react';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { Button } from '@/src/components/blocks/ActionButton';
import { FieldError } from '@/src/components/blocks/form';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingSwitch } from '@/src/components/admin/SettingSwitch';
import { SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';
import { repositories } from '@/src/lib/repositories';
import { PO_NEEDED_BY_REQUIRED_QUERY_KEY } from '@/src/hooks/usePoNeededBy';

/** 1124d — Administration: require a needed-by date before an order is sent to the supplier. Off by default; orders created before it is turned on are never blocked. Only an Admin changes it (the RPC is the authority). */
export default function OrgOrderNeededBy() {
  const { t } = useTranslation('procurement');
  const orgId = useAuth().currentUser?.org_id;
  const canManage = usePermission()('manage', 'orgAccounting');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: [PO_NEEDED_BY_REQUIRED_QUERY_KEY, orgId], queryFn: () => repositories.procurement.getPoNeededByRequired(), enabled: Boolean(orgId), ...SESSION_QUERY_OPTIONS });
  const set = useMutation({ mutationFn: (on: boolean) => repositories.procurement.setPoNeededByRequired(on), onSuccess: async () => { await qc.invalidateQueries({ queryKey: [PO_NEEDED_BY_REQUIRED_QUERY_KEY, orgId] }); } });
  const setting = useSettingDraft<boolean>({
    value: q.data, editable: canManage, readFailed: q.isError, busy: set.isPending,
    clearError: set.reset, save: (next) => set.mutateAsync(next),
  });
  const error = set.isError ? classifyMutationError(set.error) : null;
  return (
    <section aria-labelledby="order-needed-by-heading">
      <h2 id="order-needed-by-heading" tabIndex={-1} className="scroll-mt-4 text-group font-semibold">{t('orderNeededBy.settingHeading', 'Order needed-by date')}</h2>
      <div className="mt-3 max-w-xl space-y-3">
        {setting.held && (
          <p role="status" className="text-control text-muted-foreground">
            {t('administration:pageSave.draftHeld', 'Your unsaved change is kept. Reset it or resume editing when access returns.')}
          </p>
        )}
        {setting.remoteChanged && !setting.held && (
          <div role="status" className="space-y-2 text-control text-muted-foreground">
            <p>{t('administration:pageSave.remoteChanged', 'The saved setting changed. Your edit is kept; reset to load the saved value.')}</p>
            <Button variant="outline" size="sm" onClick={setting.reset}>{t('administration:pageSave.reset', 'Reset')}</Button>
          </div>
        )}
        {q.isError ? <ListState variant="error" title={t('orderNeededBy.loadError', 'This setting could not be loaded.')} onRetry={() => void q.refetch()} />
          : q.isPending ? <ListState variant="loading" rows={1} />
          : (
            <>
              <SettingSwitch label={t('orderNeededBy.settingLabel', 'Require a needed-by date before an order is sent')}
                consequence={t('orderNeededBy.settingHelp', 'When on, an order cannot be sent to the supplier until it has a needed-by date. Orders created before you turn this on are not blocked.')}
                checked={setting.value === true} disabled={setting.disabled} onChange={(next) => setting.shared ? setting.stage(next) : set.mutate(next)} />
              {!canManage && <AdminOnlyNotice className="text-control text-muted-foreground">{t('linePlanning.onlyAdmin', 'Only an Admin can change this.')}</AdminOnlyNotice>}
            </>
          )}
        {error && <FieldError>{error.detail || error.headline}</FieldError>}
      </div>
    </section>
  );
}

import { useSettingDraft } from '@/src/components/admin/useSettingDraft';
import React, { useState } from 'react';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { FieldError } from '@/src/components/blocks/form';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingSwitch } from '@/src/components/admin/SettingSwitch';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { claimOverCapRepository } from '@/src/lib/repositories/claimOverCap';
import { CLAIM_OVER_CAP_KEY, useClaimOverCap } from '@/src/hooks/useClaimOverCap';

/**
 * Administration › Accounting › Claims over the claimable quantity (survey-cap-stop). One organization setting: warn only (default,
 * today's behaviour) or refuse. Admin-only via `can('manage', 'orgAccounting')` (UX); RLS and an Admin-only column grant enforce it (ADR-0016).
 */
const OrgClaimOverCap: React.FC = () => {
  const { t } = useTranslation('administration');
  const may = usePermission();
  const canManage = may('manage', 'orgAccounting');
  const { toast } = useToast();
  const qc = useQueryClient();
  const query = useClaimOverCap();
  const [error, setError] = useState<string>();


  const mutation = useMutation({
    mutationFn: (next: 'warn' | 'block') => claimOverCapRepository.set(next),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: [CLAIM_OVER_CAP_KEY] });
    },
    onError: (err) => {
      const { headline, detail } = classifyMutationError(err);
      setError(detail || headline);
    },
  });

  const setting = useSettingDraft<'warn' | 'block'>({
    value: query.data, editable: canManage, readFailed: query.isError, busy: mutation.isPending,
    clearError: () => { setError(undefined); mutation.reset(); }, save: (next) => mutation.mutateAsync(next),
  });

  return (
    <section id="org-claim-over-cap" tabIndex={-1} className="scroll-mt-4" aria-labelledby="org-claim-over-cap-heading">
      <h2 id="org-claim-over-cap-heading" className="text-group font-semibold tracking-[-0.01em]">
        {t('admin.claimOverCap.title', 'Claims over the claimable quantity')}
      </h2>
      <div className="mt-3 max-w-xl space-y-3">
        {setting.held && (
          <p role="status" className="text-control text-muted-foreground">
            {t('pageSave.draftHeld', 'Your unsaved change is kept. Reset it or resume editing when access returns.')}
          </p>
        )}
        {setting.remoteChanged && !setting.held && (
          <div role="status" className="space-y-2 text-control text-muted-foreground">
            <p>{t('pageSave.remoteChanged', 'The saved setting changed. Your edit is kept; reset to load the saved value.')}</p>
            <Button variant="outline" size="sm" onClick={setting.reset}>{t('pageSave.reset', 'Reset')}</Button>
          </div>
        )}
        {query.isError ? (
          <ListState variant="error" title={t('admin.claimOverCap.loadError', 'The claim quantity setting could not be loaded.')} onRetry={() => void query.refetch()} />
        ) : query.data === undefined ? (
          <ListState variant="loading" rows={1} />
        ) : (
          <>
            <SettingSwitch
              label={t('admin.claimOverCap.turnOn', 'Refuse claims over the claimable quantity')}
              consequence={t('admin.claimOverCap.helper', 'A claim line is measured against the quantity still claimable on its work order line: the surveyed quantity when there is one, otherwise the accepted (BAST) quantity, otherwise the ordered quantity, less what live claims already took. Warn only lets the claim through with a warning on the form. Refuse stops the claim until the quantity is lowered or the next acceptance is confirmed.')}
              checked={setting.value === 'block'}
              disabled={setting.disabled}
              onChange={(next) => {
                const mode = next ? 'block' : 'warn';
                if (setting.shared) setting.stage(mode);
                else {
                  setError(undefined);
                  mutation.mutate(mode, { onSuccess: () => toast(t('admin.claimOverCap.saved', 'Claim quantity setting saved'), undefined, 'success') });
                }
              }}
            />
            {!canManage && <AdminOnlyNotice className="text-control text-muted-foreground">{t('admin.claimOverCap.adminOnly', 'Only an Admin can change this.')}</AdminOnlyNotice>}
            {error && <FieldError>{error}</FieldError>}
          </>
        )}
      </div>
    </section>
  );
};

export default OrgClaimOverCap;

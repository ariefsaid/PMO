import { useSettingDraft } from '@/src/components/admin/useSettingDraft';
import React, { useState } from 'react';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FieldError } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { hidePricesRepository } from '@/src/lib/repositories/hidePrices';
import { HIDE_PRICES_ENABLED_KEY, useHidePricesEnabled } from '@/src/hooks/useHidePrices';

/**
 * Administration › Accounting › Hide prices from requesters (#2699). One organization setting, off by default: while off, every screen is
 * what it was. Admin-only via `can('manage', 'orgAccounting')` (UX); the server setter enforces it (ADR-0016).
 */
const OrgHidePrices: React.FC = () => {
  const { t } = useTranslation('administration');
  const may = usePermission();
  const canManage = may('manage', 'orgAccounting');
  const { toast } = useToast();
  const qc = useQueryClient();
  const query = useHidePricesEnabled();
  const [error, setError] = useState<string>();


  const mutation = useMutation({
    mutationFn: (next: boolean) => hidePricesRepository.setEnabled(next),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: [HIDE_PRICES_ENABLED_KEY] });
    },
    onError: (err) => {
      const { headline, detail } = classifyMutationError(err);
      setError(detail || headline);
    },
  });

  const setting = useSettingDraft<boolean>({
    value: query.data, editable: canManage, readFailed: query.isError, busy: mutation.isPending,
    clearError: () => { setError(undefined); mutation.reset(); }, save: (next) => mutation.mutateAsync(next),
  });
  const enabled = setting.value === true;

  return (
    <section id="org-hide-prices" tabIndex={-1} className="scroll-mt-4 mt-8 border-t border-border pt-6" aria-labelledby="org-hide-prices-heading">
      <h2 id="org-hide-prices-heading" className="text-group font-semibold tracking-[-0.01em]">
        {t('admin.hidePrices.title', 'Hide prices from requesters')}
      </h2>
      <div className="mt-3 max-w-md space-y-3">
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
          <ListState variant="error" title={t('admin.hidePrices.loadError', 'The hide prices setting could not be loaded.')} onRetry={() => void query.refetch()} />
        ) : query.data === undefined ? (
          <ListState variant="loading" rows={1} />
        ) : (
          <>
            <p className="text-control text-muted-foreground">
              {t('admin.hidePrices.helper', 'Hide unit prices and amounts from people who only request items: field and officer roles outside purchasing and finance, and Engineers without a built-in role. Quantities and statuses stay visible. Everyone else sees prices as before.')}
            </p>
            <p className="text-control">
              <span className="font-semibold">{enabled ? t('admin.hidePrices.on', 'On') : t('admin.hidePrices.off', 'Off')}</span>
              {!canManage && <AdminOnlyNotice as="span" className="ml-2 text-muted-foreground">{t('admin.hidePrices.adminOnly', 'Only an Admin can change this.')}</AdminOnlyNotice>}
            </p>
            {error && <FieldError>{error}</FieldError>}
            {canManage && (
              <Button
                variant={enabled ? 'outline' : 'primary'}
                disabled={setting.disabled}
                onClick={() => {
                  if (setting.shared) setting.stage(!enabled);
                  else {
                    setError(undefined);
                    mutation.mutate(!enabled, { onSuccess: () => toast(t('admin.hidePrices.saved', 'Hide prices setting saved'), undefined, 'success') });
                  }
                }}
              >
                {enabled ? t('admin.hidePrices.turnOff', 'Show prices to requesters again') : t('admin.hidePrices.turnOn', 'Hide prices from requesters')}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
};

export default OrgHidePrices;

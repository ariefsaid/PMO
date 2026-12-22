import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { useFeature } from '@/src/auth/useFeature';
import { useOptionalRealRole } from '@/src/auth/impersonation';
import { can } from '@/src/auth/policy';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { FieldError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { formatCurrency, parseMoneyInputAtScale } from '@/src/lib/format';

/**
 * The organisation's site-cash limit: the largest single spend site cash covers. Site cash cannot be set up until it exists.
 * Admin sets it (`set_imprest_procurement_limit` is the authority); everyone else sees the value. Shown only when Site cash is on.
 */
export default function OrgImprestLimit() {
  const { t } = useTranslation();
  const on = useFeature('imprest');
  const orgId = useAuth().currentUser?.org_id;
  // Admin only, as `set_imprest_procurement_limit` is: the real role, not the role being viewed as.
  const canManage = can('manage', 'imprestLimit', { realRole: useOptionalRealRole() });
  const orgCurrency = useOrgCurrencyState();
  const qc = useQueryClient();
  const queryKey = ['imprest-limit', orgId];
  const query = useQuery({ queryKey, queryFn: () => repositories.imprest.getProcurementLimit(), enabled: Boolean(orgId) && on });
  const [draft, setDraft] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (amount: number) => repositories.imprest.setProcurementLimit(amount),
    onSuccess: () => { setDraft(null); void qc.invalidateQueries({ queryKey }); },
  });
  const current = query.data ?? null;
  const shown = draft ?? (current === null ? '' : String(current));
  const parsed = parseMoneyInputAtScale(shown, 2);
  const valid = parsed !== null && parsed > 0;
  const section = React.useContext(SettingsSaveContext);
  const changed = draft !== null && (!valid || parsed !== current);
  useSettingsSaveEntry(on && canManage ? {
    dirty: changed,
    invalid: !valid || !query.isSuccess,
    busy: mutation.isPending,
    reset: () => { setDraft(null); mutation.reset(); },
    save: async () => {
      if (parsed !== null && valid) await mutation.mutateAsync(parsed);
    },
  } : null);
  if (!on) return null;
  const saveError = mutation.isError ? classifyMutationError(mutation.error) : null;
  return (
    <div className="mt-4 max-w-md" data-testid="org-imprest-limit">
      <h3 className="text-control font-semibold">{t('procurement:gates.imprestLimit.heading', 'Site cash limit')}</h3>
      <p className="mt-1 text-control text-muted-foreground">
        {t('procurement:gates.imprestLimit.help', 'The largest single spend site cash covers. Set it before setting up site cash. Only an Admin can set it.')}
      </p>
      {current === null && query.isSuccess && (
        <p className="mt-1 text-control text-muted-foreground">{t('procurement:gates.imprestLimit.notSet', 'Not set yet. Site cash cannot be set up until it is.')}</p>
      )}
      {current !== null && orgCurrency.isResolved && (
        <p className="mt-1 text-control">{t('procurement:gates.imprestLimit.current', 'Current limit: {{amount}}', { amount: formatCurrency(current, orgCurrency.currency) })}</p>
      )}
      {query.isError ? <ListState variant="error" title={t('administration:orgSwitch.loadError', 'This setting could not be loaded.')} onRetry={() => void query.refetch()} /> : query.isPending ? <ListState variant="loading" rows={1} /> : null}
      <div className="mt-2 flex items-end gap-2">
        <TextField label={t('procurement:gates.imprestLimit.label', 'Limit per spend')} inputMode="decimal" value={shown}
          onChange={(v: string) => { mutation.reset(); setDraft(v); }} disabled={!canManage || !query.isSuccess || mutation.isPending || section?.saving === true} />
        {canManage && !section && (
          <Button variant="primary" size="sm" disabled={!valid || draft === null || !query.isSuccess || query.isError} loading={mutation.isPending}
            onClick={() => { if (parsed !== null) { mutation.reset(); mutation.mutate(parsed); } }}>
            {t('procurement:gates.imprestLimit.save', 'Save limit')}
          </Button>
        )}
      </div>
      {section && changed && <p className="text-control text-muted-foreground">{t('administration:pageSave.changed', 'Changed')}</p>}
      {!section && mutation.isSuccess && <p role="status" className="mt-1 text-control text-muted-foreground">{t('procurement:gates.saved', 'Saved')}</p>}
      {saveError && <FieldError>{saveError.detail || saveError.headline}</FieldError>}
    </div>
  );
}

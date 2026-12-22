import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useId } from 'react';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { Switch } from '@/src/components/blocks/Switch';
import { FieldError } from '@/src/components/blocks/form';
import { ListState } from '@/src/components/blocks/ListState';
import { cn } from '@/src/lib/ui/cn';
import type { ProcurementGates } from '@/src/lib/db/orgs';
import { PROCUREMENT_GATES_KEY } from '@/src/hooks/useProcurementGates';
import { SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';
import OrgImprestLimit from './OrgImprestLimit';

const RULES: { key: keyof ProcurementGates; label: string }[] = [
  { key: 'request_before_order', label: 'Request required before order' },
  { key: 'approval_before_order', label: 'Approval required before order' },
  { key: 'receipt_before_invoice', label: 'Receipt required before invoice' },
  { key: 'approval_before_payment', label: 'Approval required before payment' },
];

/** One rule: a switch named by its visible text; the whole row is the click target. */
const RuleSwitch: React.FC<{ label: string; on: boolean; disabled: boolean; onToggle: (next: boolean) => void }> = ({ label, on, disabled, onToggle }) => {
  const labelId = useId();
  return (
    <li>
      <label className={cn('flex min-h-11 items-start gap-3 py-1.5 text-control', disabled ? 'cursor-default' : 'cursor-pointer')}>
        <Switch checked={on} onChange={onToggle} labelledBy={labelId} disabled={disabled} className="mt-0.5" />
        <span className="min-w-0">
          <span id={labelId} className="block font-medium">{label}</span>
        </span>
      </label>
    </li>
  );
};

/**
 * FR-PFE-011 — the org's four purchase rules, all off by default (a purchase can start at any step). Anyone who can open
 * Administration sees them; only an Admin changes them. UX gate only — `set_procurement_gates` is the authority.
 */
export default function OrgProcurementGates() {
  const { t } = useTranslation();
  const orgId = useAuth().currentUser?.org_id;
  const canManage = usePermission()('manage', 'orgAccounting');
  const qc = useQueryClient();
  const queryKey = [PROCUREMENT_GATES_KEY, orgId];
  const query = useQuery({ queryKey, queryFn: () => repositories.orgSettings.getProcurementGates(), enabled: Boolean(orgId), ...SESSION_QUERY_OPTIONS });
  const mutation = useMutation({
    mutationFn: (patch: Partial<ProcurementGates>) => repositories.orgSettings.setProcurementGates(patch),
    onSuccess: (gates) => qc.setQueryData(queryKey, gates),
  });
  const section = React.useContext(SettingsSaveContext);
  const [draft, setDraft] = React.useState<Partial<ProcurementGates>>({});
  const changed = Object.keys(draft).length > 0;
  useSettingsSaveEntry(canManage ? {
    dirty: changed,
    invalid: !query.isSuccess,
    busy: mutation.isPending,
    reset: () => { setDraft({}); mutation.reset(); },
    save: async () => {
      await mutation.mutateAsync(draft);
      setDraft({});
    },
  } : null);
  const saveError = mutation.isError ? classifyMutationError(mutation.error) : null;

  return (
    <section aria-labelledby="procurement-gates-heading">
      <h2 id="procurement-gates-heading" tabIndex={-1} className="scroll-mt-4 text-group font-semibold">
        {t('procurement:gates.heading', 'Purchase rules')}
      </h2>
      <div className="mt-3 max-w-md">
        {query.isError ? <ListState variant="error" title={t('procurement:gates.loadError', 'Purchase rules could not be loaded.')} onRetry={() => void query.refetch()} />
          : query.isPending ? <ListState variant="loading" rows={4} />
          : (
            <ul className="space-y-1">
              {RULES.map(({ key, label }) => (
                <RuleSwitch
                  key={key}
                  label={t(`procurement:gates.${key}`, label)}
                  on={draft[key] ?? query.data[key]}
                  disabled={!canManage || mutation.isPending || section?.saving === true}
                  onToggle={(next) => {
                    mutation.reset();
                    if (!section) return mutation.mutate({ [key]: next });
                    setDraft(previous => {
                      const patch = { ...previous, [key]: next };
                      if (next === query.data[key]) delete patch[key];
                      return patch;
                    });
                  }}
                />
              ))}
            </ul>
          )}
        {!canManage && <AdminOnlyNotice className="mt-2 text-control text-muted-foreground">{t('procurement:gates.onlyAdmin', 'Only an Admin can change this.')}</AdminOnlyNotice>}
        <p role="status" className="mt-1 text-control text-muted-foreground">
          {section ? (changed ? t('administration:pageSave.changed', 'Changed') : '') : mutation.isPending ? t('procurement:gates.saving', 'Saving…') : mutation.isSuccess ? t('procurement:gates.saved', 'Saved') : ''}
        </p>
        {saveError && <FieldError>{saveError.detail || saveError.headline}</FieldError>}
        <OrgImprestLimit />
      </div>
    </section>
  );
}

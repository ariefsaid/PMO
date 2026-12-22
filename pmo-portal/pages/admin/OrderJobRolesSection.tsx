import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { FramedList } from '@/src/components/blocks/FramedList';
import { useMemo, useState } from 'react';
import { usePageAdminNotice } from '@/src/components/admin/pageAdminNotice';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { SelectField } from '@/src/components/blocks/fields';
import { FieldError } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { useJobRoleOptions } from '@/src/hooks/useJobRoleOptions';
import { useOrderJobRoles, useOrderJobRolesMutation } from '@/src/hooks/useOrderJobRoles';
import { useRemoteStringDraft } from '@/src/hooks/useRemoteStringDraft';
import { useRefusalLine } from '@/src/lib/refusals';

/** Who orders is never a field (light) account, so the picker offers managers and officers only. */
const ORDER_TIERS = ['manager', 'officer'] as const;

/**
 * Administration › Accounting: the built-in roles whose holders may also raise and send purchase orders (roles-that-decide
 * FR-RTD-009/011). Today's levels always can; with no role named nothing changes. The database holds every rule
 * (po_set_order_job_roles, the settings trigger, actor_may_order_purchases); this screen only offers the choice.
 */
export default function OrderJobRolesSection() {
  const pageHasAdminNotice = usePageAdminNotice();
  const { t } = useTranslation('procurement');
  const { toast } = useToast();
  const refusal = useRefusalLine();
  const canManage = usePermission()('manage', 'orgAccounting');
  const builtInOn = useOrgSwitch('builtInRoles').data === true;
  const query = useOrderJobRoles();
  const save = useOrderJobRolesMutation();
  const roleName = useBuiltInRoleName();
  const allOptions = useJobRoleOptions(t('orderRoles.choose', 'Choose a built-in role'), ORDER_TIERS);

  const remoteDraft = useRemoteStringDraft({ remote: JSON.stringify(query.data == null ? null : [...query.data].sort()), isSuccess: query.isSuccess });
  const keys: string[] | null = remoteDraft.dirty ? JSON.parse(remoteDraft.draft) : null;
  const setKeys = (value: string[] | null) => { if (value === null) remoteDraft.reload(); else remoteDraft.setDraft(JSON.stringify([...value].sort())); };
  const [pick, setPick] = useState('');
  const [error, setError] = useState<string | null>(null);
  const dirty = remoteDraft.dirty;
  const visibleKeys = canManage && dirty ? keys : query.data;
  const current = useMemo(() => visibleKeys ?? ['buyer'], [visibleKeys]);
  const options = useMemo(() => allOptions.filter((o) => !current.includes(o.value)), [allOptions, current]);
  // A control that cannot be used says why: not an Admin, or built-in roles are off.
  const addBlocked = !canManage
    ? t('orderRoles.onlyAdmin', 'Only an Admin can change this.')
    : !builtInOn
      ? t('orderRoles.turnOn', 'Turn on built-in roles in Administration > People > Built-in roles to name roles that can order.')
      : null;

  const busy = useSettingsSaveBusy() || save.isPending;
  const reset = () => { remoteDraft.reload(); setPick(''); setError(null); };
  const write = async (value: string[] | null, section: boolean) => {
    setError(null);
    try {
      await save.mutateAsync(value);
      const next = JSON.stringify(value === null ? null : [...value].sort());
      remoteDraft.setDraft(next);
      remoteDraft.acceptSaved(next);
      if (!section) toast(t('orderRoles.saved', 'Who can order purchases saved'), undefined, 'success');
    } catch (err) {
      setError(refusal(err));
      if (section) throw err;
    }
  };
  const invalid = !canManage || !query.isSuccess || remoteDraft.remoteChanged || Boolean(pick);
  const shared = useSettingsSaveEntry({
    dirty: dirty || Boolean(pick), busy: save.isPending, invalid, reset,
    save: async () => { if (!invalid && dirty) await write(keys, true); },
  });

  return (
    <section aria-labelledby="order-roles-heading" data-testid="order-job-roles">
      <h2 id="order-roles-heading" className="text-group font-semibold">{t('orderRoles.heading', 'Who can order purchases')}</h2>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">
        {t('orderRoles.subline', 'Admin, Executive, Project Manager and Finance can always order. Name built-in roles whose holders may also raise and send purchase orders, for approved purchases only.')}
      </p>
      <div className="mt-4 max-w-xl space-y-3">
        {shared && (dirty || Boolean(pick)) && (!canManage || query.isError || query.isPending) && <p role="status">{t('administration:purchaseDraftHeld', 'Unsaved changes are held until this setting is available again, or you reset them.')}</p>}
        {query.isError ? (
          <ListState variant="error" title={t('orderRoles.loadError', 'Who can order purchases could not be loaded.')} onRetry={() => void query.refetch()} />
        ) : query.isPending ? (
          <ListState variant="loading" rows={2} />
        ) : (
          <>
            {remoteDraft.remoteChanged && <div role="status"><p>{t('common:uxs11.downPaymentRemoteChanged', 'The saved item changed. Your edit is kept; reload the saved value to discard it.')}</p><Button variant="outline" size="sm" disabled={busy} onClick={reset}>{t('common:uxs11.reloadSaved', 'Reload saved values')}</Button></div>}
            {visibleKeys === null && <p className="text-control text-muted-foreground">{t('orderRoles.usingDefault', 'The default is Buyer. You can change this list or reset it later.')}</p>}
            {current.length === 0 ? (
              <p className="text-control text-muted-foreground">{t('orderRoles.none', 'No built-in role is named, so only the access levels above can order.')}</p>
            ) : (
              <FramedList>
                {current.map((key) => (
                  <li key={key} className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-control">
                    <span className="font-medium">{roleName(key)}</span>
                    {canManage && (
                      <Button variant="ghost" size="sm" disabled={busy}
                        aria-label={t('orderRoles.removeNamed', 'Remove {{role}}', { role: roleName(key) })}
                        onClick={() => setKeys(current.filter((k) => k !== key))}>
                        {t('orderRoles.remove', 'Remove')}
                      </Button>
                    )}
                  </li>
                ))}
              </FramedList>
            )}
            <p className="text-control text-muted-foreground">
              {t('orderRoles.heldOnlyNote', 'Only people who hold a named built-in role can order. An access level alone is not enough, even when the role is built on it.')}
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <SelectField label={t('orderRoles.add', 'Add a built-in role')} value={pick} onChange={setPick} options={options}
                disabled={addBlocked !== null || busy} helper={!canManage && pageHasAdminNotice ? undefined : addBlocked ?? undefined} wrapperClassName="min-w-0 flex-1" fullWidth />
              {addBlocked === null && (
                <Button variant="outline" disabled={!pick || busy} onClick={() => { setKeys([...current, pick]); setPick(''); }}>
                  {t('orderRoles.addButton', 'Add')}
                </Button>
              )}
            </div>
            {canManage && (
              <div className="flex items-center gap-3 pt-1">
                {!shared && <Button variant="primary" onClick={() => void write(current, false)} loading={save.isPending} disabled={!dirty || busy}>
                  {t('orderRoles.save', 'Save')}
                </Button>}
                <Button variant="outline" onClick={() => {
                  if (shared) { setPick(''); setError(null); remoteDraft.setDraft('null'); }
                  else void write(null, false);
                }} disabled={busy || (dirty ? keys : query.data) === null}>
                  {t('orderRoles.resetDefault', 'Reset to default')}
                </Button>
              </div>
            )}
            {error && <FieldError>{error}</FieldError>}
          </>
        )}
      </div>
    </section>
  );
}

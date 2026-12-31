import React, { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BUILT_IN_ROLES } from '@/src/auth/builtInRoles';
import { Button } from '@/src/components/blocks/ActionButton';
import { FieldError } from '@/src/components/blocks/form';
import { ListState } from '@/src/components/blocks/ListState';
import { useToast } from '@/src/components/blocks/Toast';
import { RoleChecklist } from '@/src/components/admin/RoleChecklist';
import { SettingSwitch } from '@/src/components/admin/SettingSwitch';
import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { useDailyReportSteps, useSaveDailyReportSteps } from '@/src/hooks/useDailySiteReports';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { useRemoteStringDraft } from '@/src/hooks/useRemoteStringDraft';
import { useRefusalLine } from '@/src/lib/refusals';
import type { DsrStepsInput } from '@/src/lib/db/dsrCheckStep';

/** Field accounts never enter, check or validate in the database's view, so only manager and officer roles are offered (as for the validator roles). */
const ASSIGNABLE_ROLES = BUILT_IN_ROLES.filter((r) => r.tier !== 'field');

const sorted = (v: readonly string[]) => [...new Set(v)].sort();
const key = (v: DsrStepsInput) => JSON.stringify({ c: v.checkStep, e: sorted(v.enterRoles), k: sorted(v.checkRoles), r: v.checkerSeesRevenue });

/**
 * Administration › Project setup › Validate daily site reports: who enters, who checks and whether a check comes before validation (migration 3186).
 * It shares the existing section and its template. `set_daily_report_steps` decides (Admin only); this screen only sends what the Admin chose.
 * While built-in roles are off the role lists are not offered and the save sends empty lists, as the database wants.
 */
export const DailyReportSteps: React.FC<{ editable: boolean }> = ({ editable }) => {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const refusal = useRefusalLine();
  const query = useDailyReportSteps();
  const save = useSaveDailyReportSteps();
  const roleName = useBuiltInRoleName();
  const helperId = useId();
  const builtInOn = query.data?.builtInRolesEnabled === true;
  const saved: DsrStepsInput | null = query.data ? { checkStep: query.data.checkStep, enterRoles: query.data.enterRoles, checkRoles: query.data.checkRoles, checkerSeesRevenue: query.data.checkerSeesRevenue } : null;
  const remote = useRemoteStringDraft({ remote: saved ? key(saved) : null, isSuccess: query.isSuccess });
  // The draft is the key string of the whole group, so one hydration and one remote-change rule cover the four fields.
  const draft: DsrStepsInput | null = useMemo(() => {
    if (!remote.dirty) return null;
    const d = JSON.parse(remote.draft) as { c: boolean; e: string[]; k: string[]; r: boolean };
    return { checkStep: d.c, enterRoles: d.e, checkRoles: d.k, checkerSeesRevenue: d.r };
  }, [remote.dirty, remote.draft]);
  const current: DsrStepsInput | null = draft ?? saved;
  const setDraft = (next: DsrStepsInput) => remote.setDraft(key(next));
  const [error, setError] = useState<string | null>(null);
  const busy = useSettingsSaveBusy();
  const disabled = busy || !editable || save.isPending;
  const dirty = remote.dirty && saved !== null && current !== null && key(current) !== key(saved);

  const onSave = async () => {
    if (!editable || !query.isSuccess || !current || remote.remoteChanged) return;
    setError(null);
    try {
      // Without built-in roles no job role can be named: the screen sends empty lists whatever the server held.
      await save.mutateAsync({ input: builtInOn ? current : { ...current, enterRoles: [], checkRoles: [] }, builtInRolesEnabled: builtInOn });
      remote.acceptSaved(key(current));
      if (!shared) toast(t('admin.dsrSteps.saved', 'Check step settings saved'), undefined, 'success');
    } catch (err) {
      setError(refusal(err));
      if (shared) throw err;
    }
  };
  const shared: boolean = useSettingsSaveEntry({
    dirty: remote.dirty,
    invalid: !editable || !query.isSuccess || remote.remoteChanged,
    busy: save.isPending,
    reset: () => { remote.reload(); setError(null); },
    save: onSave,
  });

  const intro = t('admin.dsrSteps.intro', 'With the check on, a second person compares the quantities with the paper form and corrects them. A third person then validates. With it off, a report goes from submit to validation.');
  return (
    <div className="mt-6 space-y-6 border-t border-border pt-6" data-testid="daily-report-steps">
      <div className="space-y-2">
        <h3 className="text-control font-semibold">{t('admin.dsrSteps.title', 'Check before validation')}</h3>
        <p id={helperId} className="max-w-prose text-control text-muted-foreground">{intro}</p>
      </div>
      {query.isError ? (
        <ListState variant="error" title={t('admin.dsrSteps.loadError', 'The check step settings could not be loaded.')} onRetry={() => void query.refetch()} />
      ) : query.isPending || !current ? (
        <ListState variant="loading" rows={2} />
      ) : (
        <div className="space-y-6">
          {remote.remoteChanged && (
            <div role="status">
              <p>{t('common:uxs11.downPaymentRemoteChanged', 'The saved item changed. Your edit is kept; reload the saved value to discard it.')}</p>
              <Button variant="outline" size="sm" disabled={busy} onClick={remote.reload}>{t('common:uxs11.reloadSaved', 'Reload saved values')}</Button>
            </div>
          )}
          <SettingSwitch
            label={t('admin.dsrSteps.step', 'A second person checks every report before it is validated')}
            consequence={t('admin.dsrSteps.stepHelp', 'Turning it on moves the reports that wait for validation to the check. Turning it off moves the reports that wait for a check to validation.')}
            checked={current.checkStep}
            onChange={(next) => { setError(null); setDraft({ ...current, checkStep: next }); }}
            disabled={disabled}
          />
          {builtInOn ? (
            <>
              <RoleChecklist
                legend={t('admin.dsrSteps.enterLegend', 'Job roles that enter daily site reports')}
                helper={t('admin.dsrSteps.enterHelp', 'Admin, Engineer level and a project\'s own Project Manager can always enter reports. These roles can enter too.')}
                options={ASSIGNABLE_ROLES.map((r) => ({ key: r.key, name: roleName(r.key) }))}
                value={current.enterRoles}
                onChange={(next) => { setError(null); setDraft({ ...current, enterRoles: sorted(next) }); }}
                disabled={disabled}
              />
              <RoleChecklist
                legend={t('admin.dsrSteps.checkLegend', 'Job roles that check daily site reports')}
                helper={t('admin.dsrSteps.checkHelp', 'With no role chosen, Engineer level and a project\'s own Project Manager check. With roles chosen, only these roles and Admin check. Nobody checks a report they entered.')}
                options={ASSIGNABLE_ROLES.map((r) => ({ key: r.key, name: roleName(r.key) }))}
                value={current.checkRoles}
                onChange={(next) => { setError(null); setDraft({ ...current, checkRoles: sorted(next) }); }}
                disabled={disabled}
              />
            </>
          ) : (
            <p className="text-control text-muted-foreground">{t('admin.dsrSteps.rolesOff', 'Turn on built-in roles in Administration > People to name job roles that enter or check.')}</p>
          )}
          <SettingSwitch
            label={t('admin.dsrSteps.revenue', 'Checkers see the rates and revenue of the reports they check')}
            consequence={t('admin.dsrSteps.revenueHelp', 'Off: a checker who has no other right to see revenue sees quantities only.')}
            checked={current.checkerSeesRevenue}
            onChange={(next) => { setError(null); setDraft({ ...current, checkerSeesRevenue: next }); }}
            disabled={disabled}
          />
          {!editable && <p className="text-control text-muted-foreground">{t('admin.dsrValidateRoles.adminOnly', 'Only an Admin can change this.')}</p>}
          {editable && !shared && (
            <div className="flex items-center gap-3 pt-1">
              <Button variant="primary" onClick={() => void onSave()} loading={save.isPending} disabled={!dirty || save.isPending || remote.remoteChanged || !query.isSuccess}>
                {t('admin.dsrSteps.save', 'Save')}
              </Button>
            </div>
          )}
          {error && <FieldError>{error}</FieldError>}
        </div>
      )}
    </div>
  );
};

export default DailyReportSteps;

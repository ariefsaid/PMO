import { useContext, useEffect, useRef, useState } from 'react';
import { safeTrack } from '@/src/lib/analytics';
import { createJobAttempt } from '@/src/lib/analytics/jobs';
import { SettingsSaveContext } from './settingsSaveContext';
import { useSettingDraft } from './useSettingDraft';
import { AdminOnlyNotice } from './AdminReadOnlyScope';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { orgSwitch, type OrgSwitchKey } from '@/src/lib/repositories/orgSwitches';
import { useOrgSwitch, useSetOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { Button } from '@/src/components/blocks/ActionButton';
import { FieldError } from '@/src/components/blocks/form';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingSwitch } from './SettingSwitch';
import { SettingsChangedMark } from './SettingsChangedMark';

interface Props {
  setting: OrgSwitchKey;
  deferSave?: boolean;
  controlPosition?: 'start' | 'end';
  /** The enclosing page supplies the same notice once for a group of switches. */
  showReadOnlyNotice?: boolean;
  label: string;
  helper: string;
  /** With a title the card is its own Administration section and keeps its existing anchor id. */
  title?: string;
  id?: string;
  /** The setting's own words for a failed read; the shared sentence when absent. */
  loadError?: string;
  /** Runs after a change that saved at once (not one the page Save bar held). */
  onSaved?: () => void;
  /** Shown only while the switch is on (for example the built-in roles seat report). */
  children?: ReactNode;
}

type ModuleJob = ReturnType<typeof createJobAttempt>;
/** ADM-6: the module switches of one page visit share one attempt. The page's Save provider lives as long as the visit, so it is the key. */
const visitJobs = new WeakMap<object, ModuleJob>();
function moduleJobOf(visit: object | undefined): ModuleJob {
  const job = (visit && visitJobs.get(visit)) ?? createJobAttempt('ADM-6');
  if (visit) visitJobs.set(visit, job);
  return job;
}

/** One organisation switch (#2746, ADR-0121). UX only: the switch's own server write decides (ADR-0016). */
export function OrgSwitchSetting({ setting, label, helper, title, id, children, deferSave = false, controlPosition, showReadOnlyNotice = true, loadError, onSaved }: Props) {
  const { t } = useTranslation('administration');
  const canManage = usePermission()('manage', orgSwitch(setting).manage);
  const q = useOrgSwitch(setting);
  const m = useSetOrgSwitch(setting);
  const isModule = setting.startsWith('module') || setting === 'managementViews';
  const pageSave = useContext(SettingsSaveContext);
  const [moduleJob] = useState(() => moduleJobOf(pageSave?.entries));
  const savedOnPage = useRef(false);
  // The page Save writes the changed settings one after another: the job is done when it has ended and none of them failed.
  useEffect(() => {
    if (!savedOnPage.current || !pageSave || pageSave.saving || pageSave.error) return;
    savedOnPage.current = false;
    safeTrack(() => moduleJob.done());
  });
  const draft = useSettingDraft<boolean>({
    value: q.data, editable: canManage, readFailed: q.isError, busy: m.isPending, clearError: m.reset,
    save: async (next) => { await m.mutateAsync(next); savedOnPage.current = isModule; },
  });
  const staged = deferSave && draft.shared;
  const notice = !staged ? null : draft.held ? (
    <p role="status" className="mb-3 text-control text-muted-foreground">{t('pageSave.draftHeld', 'Your unsaved change is kept. Reset it or resume editing when access returns.')}</p>
  ) : draft.remoteChanged ? (
    <div role="status" className="mb-3 space-y-2 text-control text-muted-foreground">
      <p>{t('pageSave.remoteChanged', 'The saved setting changed. Your edit is kept; reset to load the saved value.')}</p>
      <Button variant="outline" size="sm" onClick={draft.reset}>{t('pageSave.reset', 'Reset')}</Button>
    </div>
  ) : null;
  const err = m.isError ? classifyMutationError(m.error) : null;
  const body = q.isError ? <ListState variant="error" title={loadError ?? t('orgSwitch.loadError', 'This setting could not be loaded.')} onRetry={() => void q.refetch()} />
    : q.data === undefined ? <ListState variant="loading" rows={1} />
    : (
      <>
        <SettingSwitch label={label} consequence={helper} controlPosition={controlPosition} mark={staged ? <SettingsChangedMark changed={draft.dirty && canManage} /> : undefined} checked={draft.value ?? q.data} onChange={(next) => {
          if (isModule) safeTrack(() => moduleJob.start());
          if (staged) { draft.stage(next); return; }
          m.reset();
          if (isModule || onSaved) m.mutate(next, { onSuccess: () => { if (isModule) safeTrack(() => moduleJob.done()); onSaved?.(); } });
          else m.mutate(next);
        }}
          disabled={draft.disabled} />
        {!canManage && showReadOnlyNotice && <AdminOnlyNotice className="mt-2 text-control text-muted-foreground">{t('orgSwitch.adminOnly', 'Only an Admin can change this.')}</AdminOnlyNotice>}
        {err && <FieldError>{staged && <>{t('pageSave.rowFailed', 'This setting was not saved. Try again.')} </>}{err.detail || err.headline}</FieldError>}
        {q.data && children}
      </>
    );
  if (!title) return <div className={controlPosition === 'end' ? '' : 'max-w-xl'}>{notice}{body}</div>;
  return (
    <section id={id} tabIndex={-1} className="scroll-mt-4 mt-6" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`} className="text-group font-semibold tracking-[-0.01em]">{title}</h2>
      <div className="mt-3 max-w-xl">{notice}{body}</div>
    </section>
  );
}

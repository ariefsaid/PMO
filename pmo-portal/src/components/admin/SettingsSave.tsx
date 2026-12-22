import { CheckIcon } from 'lucide-react';
import { Icon } from '@/src/components/blocks/Icon';
import React, { useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { FormFooter } from '@/src/components/blocks/form';
import { useOptionalToast } from '@/src/components/blocks/Toast';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { Button } from '@/src/components/blocks/ActionButton';
import { SettingsSaveContext, type SaveEntry } from './settingsSaveContext';

/** Runs the existing independent writes; each setting retains its own error handling. */
export const SettingsSaveProvider: React.FC<{ children: React.ReactNode; administration?: boolean; sectionName?: string }> = ({ children, administration = false, sectionName }) => {
  const entries = useRef(new Map<string, SaveEntry>());
  const [revision, setRevision] = useState(0);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [success, setSuccess] = useState(false);
  const guardRef = useRef<(leave: () => void) => void>((leave) => leave());

  const register = useCallback((id: string, entry: SaveEntry | null) => {
    const previous = entries.current.get(id);
    if (entry) entries.current.set(id, entry);
    else entries.current.delete(id);
    // Replace the callback on every edit, but notify consumers only when button state changes.
    if (previous?.dirty !== entry?.dirty || previous?.count !== entry?.count || previous?.invalid !== entry?.invalid || previous?.busy !== entry?.busy) {
      setRevision((n) => n + 1);
    }
  }, []);

  const saveAll = useCallback(async () => {
    if (savingRef.current) return;
    const pending = [...entries.current].filter(([, entry]) => entry.dirty);
    if (!pending.length || pending.some(([, entry]) => entry.invalid || entry.busy)) return;
    savingRef.current = true;
    setSaving(true);
    setError(false);
    let failed = false;
    for (const [id, entry] of pending) {
      // An earlier write can refresh permissions or unmount another editor.
      // Recheck readiness while keeping the draft captured when Save was pressed.
      const current = entries.current.get(id);
      if (!current?.dirty || current.invalid || current.busy) {
        failed = true;
        continue;
      }
      try { await entry.save(); }
      catch { failed = true; }
    }
    setError(failed);
    setSuccess(!failed);
    savingRef.current = false;
    setSaving(false);
  }, []);

  const resetAll = useCallback(() => {
    const pending = [...entries.current.values()].filter((entry) => entry.dirty);
    if (savingRef.current || pending.some((entry) => entry.busy || !entry.reset)) return;
    pending.forEach((entry) => entry.reset?.());
    setError(false);
  }, []);

  const value = useMemo(() => ({ entries: entries.current, register, saving, error, dismissError: () => setError(false), saveAll, resetAll, revision, administration, guard: (leave: () => void) => guardRef.current(leave) }),
    [register, saving, error, saveAll, resetAll, revision, administration]);
  return <SettingsSaveContext.Provider value={value}>{administration && <AdministrationGuard sectionName={sectionName} guardRef={guardRef} success={success} clearSuccess={() => setSuccess(false)} />}{children}</SettingsSaveContext.Provider>;
};

function AdministrationGuard({ guardRef, success, clearSuccess, sectionName }: { sectionName?: string; guardRef: React.MutableRefObject<(leave: () => void) => void>; success: boolean; clearSuccess: () => void }) {
  const context = useContext(SettingsSaveContext)!;
  const { t } = useTranslation('administration');
  const toast = useOptionalToast()?.toast;
  const [pending, setPending] = useState<{ leave: () => void; stay: () => void } | null>(null);
  const dirty = [...context.entries.values()].some((entry) => entry.dirty);
  const hold = useCallback((leave: () => void, stay: () => void) => setPending({ leave, stay }), []);
  guardRef.current = useUnsavedChangesGuard({ dirty: dirty || context.saving, guardHistory: true, onBlocked: hold });
  React.useEffect(() => { if (success) { toast?.(t('pageSave.saved', 'Changes saved'), sectionName, 'success'); clearSuccess(); } }, [success, clearSuccess, toast, t, sectionName]);
  return <UnsavedChangesDialog open={pending !== null} title={t('pageSave.confirmTitle', 'Leave this page?')} description={t('pageSave.confirmBody', '{{count}} unsaved changes will be lost.', { count: [...context.entries.values()].filter((entry) => entry.dirty).reduce<number>((sum, entry) => sum + (entry.count ?? 1), 0) })} discardLabel={t('pageSave.discard', 'Discard changes')} keepEditingLabel={t('pageSave.stay', 'Stay on this page')} discardDisabled={context.saving || [...context.entries.values()].some((entry) => entry.dirty && (!entry.reset || entry.busy))} onDiscard={() => { const next = pending; context.resetAll(); setPending(null); next?.leave(); }} onKeepEditing={() => { const next = pending; setPending(null); next?.stay(); }} />;
}

export const SettingsSaveAction: React.FC<{ describedBy?: string }> = ({ describedBy }) => {
  const context = useContext(SettingsSaveContext);
  const { t } = useTranslation();
  if (!context) return null;
  const pending = [...context.entries.values()].filter((entry) => entry.dirty);
  const interrupted = context.error && !pending.length ? (
    <div className="flex flex-wrap items-center gap-3">
      <p role="alert" className="text-control text-destructive-text">
        {t('ui:pageSave.interrupted', 'Some changes were not saved. Check the current settings before editing again.')}
      </p>
      <Button variant="outline" onClick={context.dismissError}>{t('ui:pageSave.dismiss', 'Dismiss')}</Button>
    </div>
  ) : null;
  if (!context.entries.size) return interrupted;
  if (context.administration) {
    if (!pending.length) return interrupted;
    return <FormFooter className="mt-4 rounded-xl border px-4 max-sm:[&>div:first-child]:basis-full" hint={<span>{!context.error && <Trans i18nKey="administration:pageSave.count" defaults="<strong>{{count}} unsaved changes</strong>" count={pending.reduce<number>((sum, entry) => sum + (entry.count ?? 1), 0)} components={{ strong: <strong className="font-semibold text-foreground" /> }} />}{context.error && <span role="alert" className="flex items-center gap-2 text-destructive-text"><Icon name="alert" className="size-4 shrink-0" />{t('administration:pageSave.failed', 'Some changes were not saved. Try again.')}</span>}</span>}><Button variant="outline" disabled={context.saving || pending.some((entry) => entry.busy || !entry.reset)} onClick={context.resetAll}>{t('administration:pageSave.reset', 'Reset')}</Button><Button variant="primary" loading={context.saving} disabled={pending.some((entry) => entry.invalid || entry.busy)} onClick={() => void context.saveAll()}>{context.saving ? t('administration:pageSave.saving', 'Saving…') : t('administration:pageSave.save', 'Save changes')}</Button></FormFooter>;
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      {interrupted ?? (context.error && <p role="alert" className="text-control text-destructive-text">
        {t('ui:pageSave.failed', 'Some changes were not saved. Try again.')}
      </p>)}
      <Button variant="outline" disabled={context.saving || pending.length === 0 || pending.some((entry) => entry.busy || !entry.reset)} onClick={context.resetAll}>
        {t('ui:pageSave.reset', 'Reset')}
      </Button>
      <Button variant="primary" aria-describedby={pending.length === 0 ? describedBy : undefined}
        loading={context.saving}
        disabled={pending.length === 0 || pending.some((entry) => entry.invalid || entry.busy)}
        onClick={() => void context.saveAll()}>
        <CheckIcon aria-hidden size="1em" />{t('ui:pageSave.save', 'Save')}
      </Button>
    </div>
  );
};

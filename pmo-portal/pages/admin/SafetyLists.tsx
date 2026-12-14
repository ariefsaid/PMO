import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FieldError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useSafetyList, useSafetyMutations } from '@/src/hooks/useSafetyDays';
import type { SafetyListKind } from '@/src/lib/db/safetyDays';
import { useSafetyTargets, useSetSafetyTargets } from '@/src/hooks/useSafetyTargets';
import type { SafetyFigureKey, SafetyTargets as Targets } from '@/src/lib/safetyDay';

function ListEditor({ kind, title }: { kind: SafetyListKind; title: string }) {
  const { t } = useTranslation('safety');
  const { toast } = useToast();
  const query = useSafetyList(kind, true);
  const m = useSafetyMutations();
  const [newLabel, setNewLabel] = useState('');
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const [error, setError] = useState<string>();

  const run = async (work: () => Promise<unknown>, after?: () => void) => {
    setError(undefined);
    try { await work(); after?.(); toast(t('admin.saved', 'List saved'), undefined, 'success'); }
    catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail?.includes('duplicate') || headline.toLowerCase().includes('already') ? t('admin.duplicate', 'That entry is already in the list') : (detail || headline));
    }
  };
  return (
    <div className="space-y-3" data-testid={`safety-list-${kind}`}>
      <h3 className="text-base font-semibold">{title}</h3>
      {error && <FieldError id={`safety-list-error-${kind}`}>{error}</FieldError>}
      {query.isError && !query.data ? <ListState variant="error" title={t('admin.loadError', "Couldn't load the list")} onRetry={() => void query.refetch()} />
        : !query.data ? <ListState variant="loading" rows={2} />
        : query.data.length === 0 ? <p className="text-control text-muted-foreground">{t('admin.empty', 'Nothing listed yet')}</p>
        : (
          <ul className="divide-y divide-border">
            {query.data.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                {editing?.id === item.id ? (
                  <form className="flex flex-1 items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => m.renameItem.mutateAsync({ id: item.id, label: editing.label }), () => setEditing(null)); }}>
                    <TextField label={t('admin.renameFor', { defaultValue: 'Name for {{name}}', name: item.label })} hideLabel value={editing.label} onChange={(v) => setEditing({ id: item.id, label: v })} />
                    <Button type="submit" variant="primary" disabled={!editing.label.trim() || m.renameItem.isPending}>{t('admin.save', 'Save')}</Button>
                    <Button type="button" variant="outline" onClick={() => setEditing(null)}>{t('admin.cancel', 'Cancel')}</Button>
                  </form>
                ) : (
                  <>
                    <span className={item.archived_at ? 'text-muted-foreground' : 'text-foreground'}>{item.label}{item.archived_at ? ` · ${t('admin.archived', 'Archived')}` : ''}</span>
                    <span className="flex gap-2">
                      <Button variant="outline" size="sm" aria-label={`${t('admin.rename', 'Rename')} ${item.label}`} onClick={() => setEditing({ id: item.id, label: item.label })}>{t('admin.rename', 'Rename')}</Button>
                      <Button variant="outline" size="sm" disabled={m.archiveItem.isPending} aria-label={`${item.archived_at ? t('admin.restore', 'Restore') : t('admin.archive', 'Archive')} ${item.label}`}
                        onClick={() => void run(() => m.archiveItem.mutateAsync({ id: item.id, archived: !item.archived_at }))}>
                        {item.archived_at ? t('admin.restore', 'Restore') : t('admin.archive', 'Archive')}
                      </Button>
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => m.addItem.mutateAsync({ kind, label: newLabel }), () => setNewLabel('')); }}>
        <TextField label={t('admin.addLabel', { defaultValue: 'New {{list}} entry', list: title.toLowerCase() })} value={newLabel} onChange={setNewLabel} />
        <Button type="submit" variant="primary" disabled={!newLabel.trim() || m.addItem.isPending}>{t('admin.add', 'Add')}</Button>
      </form>
    </div>
  );
}

/**
 * Administration › Projects › Safety records (#2596, FR-DSF-018, OD-SCOPE-2): the three lists the client keeps (safety records are on for
 * everyone, #2746, and hidden with the Site day module): fitness-check types, permit types and pre-work checklist items. Nothing is preset. Admin-only (UX); the Admin-only
 * row rules and set_safety_records_enabled are the authority (ADR-0016).
 */
const SafetyLists: React.FC = () => {
  const { t } = useTranslation('safety');
  const may = usePermission();
  if (!may('manage', 'safetyLists')) return null;
  return (
    <section id="safety-records" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="safety-records-heading">
      <div>
      <h2 id="safety-records-heading" className="text-group font-semibold tracking-[-0.01em]">{t('admin.title', 'Safety records')}</h2>
      <p className="mt-3 max-w-prose text-control text-muted-foreground">
        {t('admin.helper', 'Daily safety records per work order. The check types, permit types and checklist items are yours: add what your sites use. Archiving hides an entry from new days; days that already use it keep it.')}
      </p>
      </div><div className="min-w-0"><div className="grid gap-6">
        <ListEditor kind="check_type" title={t('admin.checkTypes', 'Fitness check types')} />
        <ListEditor kind="permit_type" title={t('admin.permitTypes', 'Permit types')} />
        <ListEditor kind="checklist_item" title={t('admin.checklist', 'Pre-work checklist')} />
      </div>
      <SafetyTargets />
      </div>
    </section>
  );
};
export default SafetyLists;

const figures: { key: SafetyFigureKey; label: string; hours?: boolean }[] = [
  { key: 'workedMinutes', label: 'Worked hours', hours: true },
  { key: 'safeMinutes', label: 'Safe hours', hours: true },
  { key: 'lostTimeIncidents', label: 'Lost-time incidents' },
  { key: 'recordableIncidents', label: 'Recordable incidents' },
  { key: 'nearMisses', label: 'Near misses' },
  { key: 'toolboxTalks', label: 'Toolbox talks held' },
  { key: 'completeDays', label: 'Complete days' },
  { key: 'daysWithoutRecord', label: 'Days worked without a safety record' },
];

export function SafetyTargets() {
  const { t } = useTranslation('safety');
  const query = useSafetyTargets();
  const mutation = useSetSafetyTargets();
  const { toast } = useToast();
  const [draft, setDraft] = useState<Partial<Record<SafetyFigureKey, string>>>({});
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState<SafetyFigureKey | null>(null);

  const save = async () => {
    const targets: Targets = {};
    for (const figure of figures) {
      const existing = query.data?.[figure.key];
      const text = (draft[figure.key] ?? (existing == null ? '' : String(figure.hours ? existing / 60 : existing))).trim();
      if (!text) continue;
      const value = Number(text.replace(',', '.')) * (figure.hours ? 60 : 1);
      if (!Number.isFinite(value) || value < 0 || value > 2147483647 || Math.abs(value - Math.round(value)) > 1e-8) {
        setInvalid(figure.key);
        return;
      }
      targets[figure.key] = Math.round(value);
    }
    setError('');
    setInvalid(null);
    try {
      await mutation.mutateAsync(targets);
      setDraft({});
      toast(t('targets.saved', 'Safety targets saved'), undefined, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail || headline);
    }
  };

  if (query.isPending) return <ListState variant="loading" rows={2} />;
  if (query.isError) return <ListState variant="error" title={t('summary.targetError', "Could not load safety targets")} onRetry={() => void query.refetch()} />;
  return (
    <div className="mt-6 space-y-3">
      <h3 className="text-base font-semibold">{t('targets.title', 'Monthly safety targets')}</h3>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="grid gap-3 md:grid-cols-4">
          {figures.map((figure) => {
            const saved = query.data?.[figure.key];
            return <TextField key={figure.key} label={t(`summary.figure.${figure.key}`, figure.label)} inputMode="decimal"
              value={draft[figure.key] ?? (saved == null ? '' : String(figure.hours ? saved / 60 : saved))}
              error={invalid === figure.key ? t('targets.invalid', 'Enter non-negative whole counts or hours in whole minutes.') : undefined}
              onChange={(value) => { setDraft((old) => ({ ...old, [figure.key]: value })); setError(''); setInvalid(null); }} />;
          })}
        </div>
        {error && <FieldError id="safety-target-error">{error}</FieldError>}
        <Button type="submit" variant="primary" disabled={mutation.isPending}>{t('targets.save', 'Save targets')}</Button>
      </form>
    </div>
  );
}

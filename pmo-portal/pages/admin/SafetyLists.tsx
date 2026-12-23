import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FieldError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useOptionalOrgId } from '@/src/hooks/useOrgId';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useSafetyList, useSafetyMutations } from '@/src/hooks/useSafetyDays';
import type { SafetyListKind } from '@/src/lib/db/safetyDays';
import { useSafetyTargets, useSetSafetyTargets } from '@/src/hooks/useSafetyTargets';
import { SettingsSaveContext, useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { listConflict, saveListItem } from './settingsListConflict';
import type { SafetyFigureKey, SafetyTargets as Targets } from '@/src/lib/safetyDay';
import { unitCostFieldText } from '@/src/lib/stockFormat';
import { normalizeTypedDecimal } from '@/src/lib/format';

type Row = { id: string; label: string; archived_at: string | null };
type Change =
  | { key: string; type: 'add'; label: string; error?: string }
  | { key: string; type: 'rename'; id: string; label: string; error?: string }
  | { key: string; type: 'archive'; id: string; archived: boolean; error?: string };

function ListEditor({ kind, title, canManage, onDirtyChange }: { kind: SafetyListKind; title: string; canManage: boolean; onDirtyChange: (key: string, dirty: boolean) => void }) {
  const { t } = useTranslation('safety');
  const { toast } = useToast();
  const query = useSafetyList(kind, true);
  const m = useSafetyMutations();
  const [newLabel, setNewLabel] = useState('');
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const [error, setError] = useState<string>();
  const shared = useContext(SettingsSaveContext) !== null;
  const busy = useSettingsSaveBusy();
  const [changes, setChanges] = useState<Change[]>([]);
  const [applied, setApplied] = useState<Change[]>([]);
  const permission = useRef(canManage);
  permission.current = canManage;

  const message = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    return detail?.includes('duplicate') || headline.toLowerCase().includes('already') ? t('admin.duplicate', 'That entry is already in the list') : (detail || headline);
  };
  const stage = (change: Change) => {
    const normalized = change.type !== 'archive' ? { ...change, label: change.label.trim() } : change;
    setChanges((old) => [...old.filter((item) => item.key !== normalized.key), normalized]);
  };
  const update = (change: Extract<Change, { type: 'rename' | 'archive' }>) =>
    saveListItem(baseline.current ?? query.data, change, m.updateItem.mutateAsync, query.refetch);
  const saveDraft = async () => {
    if (blocked) throw new Error('List is unavailable or changed');
    const fresh = await query.refetch();
    if (!permission.current || fresh.isError || !fresh.data || !baseline.current || listConflict(baseline.current, fresh.data, applied)) {
      if (fresh.data && !fresh.isError && baseline.current && listConflict(baseline.current, fresh.data, applied)) setApplied([]);
      setError(fresh.isError ? t('admin.loadError', 'The list could not be loaded.') : t('crews:stale', 'Someone changed this since you opened it. Reload and try again.'));
      throw new Error('List is unavailable or changed');
    }
    if (!permission.current) throw new Error('Permission changed');
    let pending = changes;
    if (editing) {
      const added = pending.find((change) => change.type === 'add' && change.key === editing.id);
      const rename: Change = added?.type === 'add'
        ? { ...added, label: editing.label.trim(), error: undefined }
        : { key: `rename-${editing.id}`, type: 'rename', id: editing.id, label: editing.label.trim() };
      pending = [...pending.filter((change) => change.key !== rename.key), rename];
    }
    if (newLabel) pending = [...pending, { key: `add-${crypto.randomUUID()}`, type: 'add', label: newLabel.trim() }];
    setChanges(pending);
    setEditing(null);
    setNewLabel('');
    let failed = false;
    for (const change of pending) {
      if (!permission.current) throw new Error('Permission changed');
      try {
        if (change.type === 'add') await m.addItem.mutateAsync({ kind, label: change.label });
        else {
          const saved = await update(change);
          if (query.data) {
            if (confirmedCache.current?.data !== query.data) confirmedCache.current = { data: query.data, rows: new Map() };
            confirmedCache.current.rows.set(saved.id, saved);
          }
          baseline.current = baseline.current?.map((row) => row.id === saved.id ? { ...row, ...saved } : row);
        }
        setChanges((old) => old.filter((item) => item.key !== change.key));
        setApplied((old) => [...old.filter((item) => item.key !== change.key), change]);
      } catch (err) {
        failed = true;
        setChanges((old) => old.map((item) => item.key === change.key ? { ...item, error: message(err) } : item));
        break;
      }
    }
    if (failed) throw new Error('List save failed');
  };
  const dirtyInput = Boolean(newLabel || editing);
  const dirty = changes.length > 0 || dirtyInput;
  const baseline = useRef<readonly NonNullable<typeof query.data>[number][] | undefined>(undefined);
  if (!dirty) baseline.current = undefined;
  else if (!baseline.current && query.data && !query.isError) baseline.current = query.data.map((row) => ({ ...row }));
  const confirmedCache = useRef<{ data: readonly Row[]; rows: Map<string, Row> } | null>(null);
  if (!dirty) confirmedCache.current = null;
  const cachedRows = query.data && confirmedCache.current?.data === query.data
    ? query.data.map((row) => confirmedCache.current?.rows.get(row.id) ?? row) : query.data;
  const blocked = !canManage || query.isError || !cachedRows || !baseline.current || listConflict(baseline.current, cachedRows, applied);
  useEffect(() => { onDirtyChange(kind, dirty); }, [onDirtyChange, kind, dirty]);
  useSettingsSaveEntry(shared ? { dirty, invalid: blocked || Boolean((newLabel && !newLabel.trim()) || (editing && !editing.label.trim())), save: saveDraft, reset: () => { setChanges([]); setNewLabel(''); setEditing(null); setError(undefined); } } : null);

  const lastRows = useRef(query.data);
  if (query.data) lastRows.current = query.data;
  useEffect(() => {
    if (!query.data || query.isError) return;
    const data = query.data;
    if (baseline.current) {
      const known = new Set(baseline.current.map((row) => row.id));
      const confirmed = data.filter((row) => !known.has(row.id) && applied.some((change) => change.type === 'add' && change.label === row.label));
      if (confirmed.length) baseline.current = [...baseline.current, ...confirmed.map((row) => ({ ...row }))];
    }
    setApplied((old) => {
      const remaining = old.filter((change) => {
        if (change.type === 'add') return !data.some((row) => row.label === change.label);
        const row = data.find((item) => item.id === change.id);
        if (!row) return true;
        return change.type === 'rename' ? row.label !== change.label : Boolean(row.archived_at) !== change.archived;
      });
      return remaining.length === old.length ? old : remaining;
    });
  }, [query.data, query.isError, applied, dirty]);

  // Successful writes remain visible if a refetch fails or returns an older snapshot.
  const overlays = [...applied, ...changes];
  const rows = (lastRows.current ?? []).map((item) => {
    const rename = overlays.filter((c): c is Extract<Change, { type: 'rename' }> => c.type === 'rename' && c.id === item.id).at(-1);
    const archive = overlays.filter((c): c is Extract<Change, { type: 'archive' }> => c.type === 'archive' && c.id === item.id).at(-1);
    return { ...item, label: rename?.label ?? item.label, archived_at: archive ? (archive.archived ? 'draft' : null) : item.archived_at };
  });
  const additions = overlays.filter((c): c is Extract<Change, { type: 'add' }> => c.type === 'add' && (changes.some((pending) => pending.key === c.key) || !rows.some((row) => row.label === c.label)));

  const run = async (work: () => Promise<unknown>, after?: () => void) => {
    setError(undefined);
    if (!canManage || query.isError || !query.data) { setError(t('admin.loadError', 'The list could not be loaded.')); return; }
    try { await work(); after?.(); toast(t('admin.saved', 'List saved'), undefined, 'success'); }
    catch (err) {
      setError(message(err));
    }
  };

  return (
    <fieldset disabled={busy || !canManage} className="min-w-0 space-y-3" data-testid={`safety-list-${kind}`}>
      <h3 className="text-base font-semibold">{title}</h3>
      {dirty && blocked && <FieldError id={`safety-list-blocked-${kind}`}>{!canManage ? t('common:ui.accessDenied.title') : t('crews:stale', 'Someone changed this since you opened it. Reload and try again.')}</FieldError>}
      {error && <FieldError id={`safety-list-error-${kind}`}>{error}</FieldError>}
      {query.isError && <ListState variant="error" title={t('admin.loadError', 'The list could not be loaded.')} onRetry={() => void query.refetch()} />}
      {!lastRows.current && query.isError ? null : !lastRows.current ? (
        <ListState variant="loading" rows={2} />
      ) : rows.length === 0 && additions.length === 0 ? (
        <p className="text-control text-muted-foreground">{t('admin.empty', 'Nothing listed yet')}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              {editing?.id === item.id ? (
                <form className="flex flex-1 items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (shared) { stage({ key: `rename-${item.id}`, type: 'rename', id: item.id, label: editing.label }); setEditing(null); } else void run(() => update({ key: item.id, type: 'rename', id: item.id, label: editing.label }), () => setEditing(null)); }}>
                  <TextField label={t('admin.renameFor', 'Name for {{name}}', { name: item.label })} hideLabel value={editing.label} onChange={(v) => setEditing({ id: item.id, label: v })} />
                  <Button type="submit" variant="primary" disabled={!editing.label.trim() || m.updateItem.isPending}>{t('admin.save', 'Save')}</Button>
                  <Button type="button" variant="outline" onClick={() => setEditing(null)}>{t('admin.cancel', 'Cancel')}</Button>
                </form>
              ) : (
                <>
                  <span className={item.archived_at ? 'text-muted-foreground' : 'text-foreground'}>
                    {item.label}{item.archived_at ? ` · ${t('admin.archived', 'Archived')}` : ''}
                  </span>
                  <span className="flex gap-2">
                    <Button variant="outline" size="sm" aria-label={`${t('admin.rename', 'Rename')} ${item.label}`} onClick={() => setEditing({ id: item.id, label: item.label })}>{t('admin.rename', 'Rename')}</Button>
                    <Button variant="outline" size="sm" disabled={m.updateItem.isPending}
                      aria-label={`${item.archived_at ? t('admin.restore', 'Restore') : t('admin.archive', 'Archive')} ${item.label}`}
                      onClick={() => shared ? stage({ key: `archive-${item.id}`, type: 'archive', id: item.id, archived: !item.archived_at }) : void run(() => update({ key: item.id, type: 'archive', id: item.id, archived: !item.archived_at }))}>
                      {item.archived_at ? t('admin.restore', 'Restore') : t('admin.archive', 'Archive')}
                    </Button>
                  </span>
                </>
              )}
              {changes.filter((change) => change.type !== 'add' && change.id === item.id && change.error).map((change) => <FieldError key={change.key} id={`safety-list-${change.key}`}>{change.error}</FieldError>)}
            </li>
          ))}
          {additions.map((change) => <li key={change.key} className="flex flex-wrap items-center gap-2 py-2">
            {editing?.id === change.key ? <form className="flex flex-1 items-end gap-2" onSubmit={(e) => { e.preventDefault(); stage({ ...change, label: editing.label, error: undefined }); setEditing(null); }}>
              <TextField label={t('admin.renameFor', 'Name for {{name}}', { name: change.label })} hideLabel value={editing.label} onChange={(label) => setEditing({ id: change.key, label })} />
              <Button type="submit" variant="primary" disabled={!editing.label.trim()}>{t('admin.save', 'Save')}</Button>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>{t('admin.cancel', 'Cancel')}</Button>
            </form> : <>{change.label}{changes.some((item) => item.key === change.key) && <><Button variant="outline" size="sm" aria-label={`${t('admin.rename', 'Rename')} ${change.label}`} onClick={() => setEditing({ id: change.key, label: change.label })}>{t('admin.rename', 'Rename')}</Button><Button variant="outline" size="sm" onClick={() => setChanges((old) => old.filter((item) => item.key !== change.key))}>{t('admin.cancel', 'Cancel')}</Button></>}</>}
            {change.error && <FieldError id={`safety-list-${change.key}`}>{change.error}</FieldError>}
          </li>)}
        </ul>
      )}
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (shared) { stage({ key: `add-${crypto.randomUUID()}`, type: 'add', label: newLabel }); setNewLabel(''); } else void run(() => m.addItem.mutateAsync({ kind, label: newLabel }), () => setNewLabel('')); }}>
        <div className="flex min-w-0 flex-1 flex-col gap-1"><TextField label={t('admin.addLabel', 'New {{list}} entry', { list: title.toLowerCase() })} value={newLabel} onChange={setNewLabel} /><SettingsChangedMark changed={shared && newLabel.trim() !== ''} /></div>
        <Button type="submit" variant="primary" disabled={!newLabel.trim() || m.addItem.isPending}>{t('admin.add', 'Add')}</Button>
      </form>
    </fieldset>
  );
}
/**
 * Administration › Projects › Safety records (#2596, FR-DSF-018, OD-SCOPE-2): the three lists the client keeps (safety records are on for
 * everyone, #2746, and hidden with the Site day module): fitness-check types, permit types and pre-work checklist items. Nothing is preset. Admin-only (UX); the Admin-only
 * row rules and set_safety_records_enabled are the authority (ADR-0016).
 */
const SafetyLists: React.FC = () => {
  const orgId = useOptionalOrgId();
  return <SafetyListsContent key={orgId ?? ''} />;
};

const SafetyListsContent: React.FC = () => {
  const { t } = useTranslation('safety');
  const may = usePermission();
  const canManage = may('manage', 'safetyLists');
  const [drafts, setDrafts] = useState<Record<string, boolean>>({});
  const onDirtyChange = useCallback((key: string, dirty: boolean) => setDrafts((old) => old[key] === dirty ? old : { ...old, [key]: dirty }), []);
  const wasAllowed = useRef(false);
  if (canManage) wasAllowed.current = true;
  if (!wasAllowed.current || (!canManage && !Object.values(drafts).some(Boolean))) return null;
  return (
    <section id="safety-records" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="safety-records-heading">
      <div>
      <h2 id="safety-records-heading" className="text-group font-semibold tracking-[-0.01em]">{t('admin.title', 'Safety records')}</h2>
      <p className="mt-3 max-w-prose text-control text-muted-foreground">
        {t('admin.helper', 'Daily safety records per work order. The check types, permit types and checklist items are yours: add what your sites use. Archiving hides an entry from new days; days that already use it keep it.')}
      </p>
      </div><div className="min-w-0"><div className="grid gap-6">
        <ListEditor canManage={canManage} onDirtyChange={onDirtyChange} kind="check_type" title={t('admin.checkTypes', 'Fitness check types')} />
        <ListEditor canManage={canManage} onDirtyChange={onDirtyChange} kind="permit_type" title={t('admin.permitTypes', 'Permit types')} />
        <ListEditor canManage={canManage} onDirtyChange={onDirtyChange} kind="checklist_item" title={t('admin.checklist', 'Pre-work checklist')} />
      </div>
      <SafetyTargets canManage={canManage} onDirtyChange={onDirtyChange} />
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

export function SafetyTargets({ canManage = true, onDirtyChange }: { canManage?: boolean; onDirtyChange?: (key: string, dirty: boolean) => void } = {}) {
  const orgId = useOptionalOrgId();
  return <SafetyTargetsContent key={orgId ?? ''} canManage={canManage} onDirtyChange={onDirtyChange} />;
}

function SafetyTargetsContent({ canManage, onDirtyChange }: { canManage: boolean; onDirtyChange?: (key: string, dirty: boolean) => void }) {
  const { t } = useTranslation('safety');
  const query = useSafetyTargets();
  const mutation = useSetSafetyTargets();
  const { toast } = useToast();
  const shared = useContext(SettingsSaveContext) !== null;
  const busy = useSettingsSaveBusy();
  const [draft, setDraft] = useState<Partial<Record<SafetyFigureKey, string>>>({});
  const [applied, setApplied] = useState<Targets | null>(null);
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState<SafetyFigureKey | null>(null);
  const lastTargets = useRef(query.data);
  if (query.data) lastTargets.current = query.data;
  useEffect(() => {
    if (!applied) return;
    // A retry must rebase edits on the newly read targets, not a previous save.
    if (query.isError) { setApplied(null); return; }
    if (!query.data) return;
    if (figures.every(({ key }) => (query.data?.[key] ?? null) === (applied[key] ?? null))) setApplied(null);
  }, [query.data, query.isError, applied]);
  const savedTargets = applied ?? lastTargets.current;
  const targets: Targets = {};
  let invalidKey: SafetyFigureKey | null = null;
  for (const figure of figures) {
    const existing = savedTargets?.[figure.key];
    // An untouched figure keeps its stored number. Typed text is read in the viewer's number convention and refused in the other one.
    const typed = draft[figure.key]?.trim();
    if (typed === undefined ? existing == null : !typed) continue;
    const plain = typed === undefined ? String(figure.hours ? (existing as number) / 60 : existing) : normalizeTypedDecimal(typed, 8);
    const value = plain === null ? Number.NaN : Number(plain) * (figure.hours ? 60 : 1);
    if (!Number.isFinite(value) || value < 0 || value > 2147483647 || Math.abs(value - Math.round(value)) > 1e-8) {
      invalidKey ??= figure.key;
    } else targets[figure.key] = Math.round(value);
  }
  const targetDirty = Object.keys(draft).length > 0;
  useEffect(() => { onDirtyChange?.('targets', targetDirty); }, [onDirtyChange, targetDirty]);
  const readUnavailable = !canManage || query.isError || !query.data;
  const save = async () => {
    if (readUnavailable) {
      if (shared) throw new Error('Safety targets unavailable');
      return;
    }
    if (invalidKey) { setInvalid(invalidKey); if (shared) throw new Error('Invalid safety target'); return; }
    setError('');
    setInvalid(null);
    try {
      await mutation.mutateAsync(targets);
      setApplied(targets);
      setDraft({});
      if (!shared) toast(t('targets.saved', 'Safety targets saved'), undefined, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail || headline);
      if (shared) throw err;
    }
  };
  useSettingsSaveEntry(shared ? {
    dirty: targetDirty,
    invalid: readUnavailable || invalidKey !== null,
    save,
    reset: () => { setDraft({}); setError(''); setInvalid(null); },
  } : null);

  if (!lastTargets.current && query.isPending) return <ListState variant="loading" rows={2} />;
  if (!lastTargets.current && query.isError) return <ListState variant="error" title={t('summary.targetError', 'Safety targets could not be loaded.')} onRetry={() => void query.refetch()} />;
  return (
    <fieldset disabled={busy || !canManage} className="mt-6 min-w-0 space-y-3">
      <h3 className="text-base font-semibold">{t('targets.title', 'Monthly safety targets')}</h3>
      {query.isError && <ListState variant="error" title={t('summary.targetError', 'Safety targets could not be loaded.')} onRetry={() => void query.refetch()} />}
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!shared) void save(); }}>
        <div className="grid gap-3 md:grid-cols-4">
          {figures.map((figure) => {
            const saved = savedTargets?.[figure.key];
            const savedText = saved == null ? '' : unitCostFieldText(String(figure.hours ? saved / 60 : saved));
            return <div key={figure.key} className="flex min-w-0 flex-col gap-1"><TextField label={t(`summary.figure.${figure.key}`, figure.label)} inputMode="decimal"
              value={draft[figure.key] ?? savedText}
              error={(invalid === figure.key || (shared && invalidKey === figure.key)) ? t('targets.invalid', 'Enter non-negative whole counts or hours in whole minutes.') : undefined}
              onChange={(value) => { setDraft((old) => ({ ...old, [figure.key]: value })); setError(''); setInvalid(null); }} /><SettingsChangedMark changed={shared && draft[figure.key] !== undefined && draft[figure.key] !== savedText} /></div>;
          })}
        </div>
        {error && <FieldError id="safety-target-error">{error}</FieldError>}
        {!shared && <Button type="submit" variant="primary" disabled={mutation.isPending || readUnavailable}>{t('targets.save', 'Save targets')}</Button>}
      </form>
    </fieldset>
  );
}

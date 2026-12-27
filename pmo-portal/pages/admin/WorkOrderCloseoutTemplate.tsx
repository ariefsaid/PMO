import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { FieldError, FormSection } from '@/src/components/blocks/form';
import React, { useEffect, useRef, useState } from 'react';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { useJobRoleOptions } from '@/src/hooks/useJobRoleOptions';
import { usePermission } from '@/src/auth/usePermission';
import { useRefusalText } from '@/src/lib/refusals';
import { parseTargetDays } from '@/src/lib/checklistDue';
import { useStaleSaveLine } from '@/src/components/blocks/form/staleSave';
import { useCloseoutTemplate, useSaveCloseoutTemplate } from '@/src/hooks/useCloseoutChecklist';

/** At most this many items (the table's check). */
const MAX_ITEMS = 20;

interface Row { key: number; name: string; required: boolean; targetDays: string; ownerJobRole: string; dependsOnKey: number | null }

/**
 * The organisation's work-order close-out checklist (#2593, FR-WCO-001): an ordered list of items, each flagged required or
 * not, replaced whole. The items are the organisation's own words (acceptance letters, completion certificates, a material
 * count): PMO ships none. Admin only; the database refuses anyone else. Work orders already issued keep the list they were
 * issued with.
 * Each item can carry an optional target in days (#2800, FR-CTD-001): its due day on a work order is that work order's issue
 * day + the target, worked out by the database. Blank means no target, and a list saved before targets existed reads and
 * saves exactly as it did.
 * Each item can also name an owner job role (2040): a holder of that job role marks the item done too.
 * Position carries no order (#3143). An item may name one earlier item it waits for; everything else can be done in any order.
 */
export default function WorkOrderCloseoutTemplate() {
  const { t } = useTranslation('closeout');
  const refusal = useRefusalText();
  const may = usePermission();
  const { toast } = useToast();
  const query = useCloseoutTemplate();
  const save = useSaveCloseoutTemplate();
  const nextKey = useRef(0);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [baseline, setBaseline] = useState<string>();
  // #3797: the item ids the rows came from. The database refuses the save when a colleague saved the list since.
  const [openedItemIds, setOpenedItemIds] = useState<string[] | undefined>(undefined);
  const staleLine = useStaleSaveLine();
  const snapshot = JSON.stringify(query.data);
  const changed = dirty && !!query.data && baseline !== snapshot;
  const [missing, setMissing] = useState(false);
  const [badTarget, setBadTarget] = useState<number | null>(null);
  const canEdit = may('edit', 'closeoutChecklist');
  const ownerOptions = useJobRoleOptions(t('admin.noOwner', 'No owner job role'));

  useEffect(() => {
    if (!query.data || query.isError || dirty || (rows !== null && baseline === snapshot)) return;
    setBaseline(snapshot);
    setOpenedItemIds(query.data.every((i) => i.id) ? query.data.map((i) => i.id as string) : undefined);
    const loaded = query.data.map((i) => ({
      key: nextKey.current++, name: i.name, required: i.required, targetDays: i.targetDays === null ? '' : String(i.targetDays),
      ownerJobRole: i.ownerJobRole ?? '', dependsOnKey: null as number | null,
    }));
    // The list read gives a dependency as a list position; the editor keeps rows by key so a move cannot mix them up.
    const keyAt = new Map(loaded.map((r, index) => [index + 1, r.key]));
    setRows(loaded.map((r, index) => {
      const dependsOn = query.data?.[index]?.dependsOn ?? null;
      return dependsOn === null ? r : { ...r, dependsOnKey: keyAt.get(dependsOn) ?? null };
    }));
  }, [query.data, query.isError, rows, dirty, baseline, snapshot]);

  const [saveError, setSaveError] = useState<string>();
  const busy = useSettingsSaveBusy();
  const submit = async () => {
    if (!rows || !canEdit || query.isError || changed) throw new Error('Checklist unavailable or changed');
    setSaveError(undefined);
    const blank = rows.some((r) => r.name.trim() === '');
    setMissing(blank);
    const invalid = rows.find((r) => parseTargetDays(r.targetDays) === undefined);
    setBadTarget(invalid?.key ?? null);
    if (blank || invalid) return;
    try {
      const position = new Map(rows.map((r, index) => [r.key, index + 1]));
      await save.mutateAsync({ items: rows.map((r) => ({ name: r.name.trim(), required: r.required, targetDays: parseTargetDays(r.targetDays) ?? null,
        ...(r.ownerJobRole ? { ownerJobRole: r.ownerJobRole } : {}),
        ...(r.dependsOnKey === null ? {} : { dependsOn: position.get(r.dependsOnKey) }) })), openedItemIds });
      setDirty(false);
      if (!shared) toast(t('admin.saved', 'Close-out checklist saved'), t('admin.savedSub', 'Work orders issued from now on use this list.'), 'success');
    } catch (err) {
      const { headline, detail } = refusal(err);
      if (shared) { setSaveError(staleLine(err, detail || headline)); throw err; }
      toast(headline, detail, 'warning');
    }
  };

  const reset = () => {
    setRows(null);
    setDirty(false);
    setMissing(false);
    setBadTarget(null);
    setSaveError(undefined);
  };
  const shared: boolean = useSettingsSaveEntry(canEdit ? {
    dirty,
    busy: save.isPending,
    invalid: changed || query.isError || !rows || rows.some((row) => !row.name.trim() || parseTargetDays(row.targetDays) === undefined),
    save: submit,
    reset,
  } : null);

  const title = t('admin.title', 'Close-out checklist');
  if (query.isError) {
    return <section aria-label={title} >
      <ListState variant="error" title={t('admin.loadError', 'The close-out checklist could not be loaded.')} retryLabel={t('admin.retry', 'Retry')} onRetry={() => void query.refetch()} />
    </section>;
  }
  if (rows === null) return <ListState variant="loading" rows={2} />;

  // An item waits only for an item above it: a move or a removal that breaks that drops the dependency.
  const normalise = (next: Row[]): Row[] => {
    const at = new Map(next.map((r, index) => [r.key, index]));
    return next.map((r, index) => {
      const dependency = r.dependsOnKey === null ? undefined : at.get(r.dependsOnKey);
      return dependency !== undefined && dependency < index ? r : { ...r, dependsOnKey: null };
    });
  };
  const edit = (next: Row[]) => { setRows(normalise(next)); setDirty(true); setBadTarget(null); };
  const update = (key: number, patch: Partial<Row>) => edit(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (index: number) => { const a = [...rows]; [a[index - 1], a[index]] = [a[index], a[index - 1]]; edit(a); };
  const remove = (key: number) => edit(rows.filter((r) => r.key !== key));
  const add = () => edit([...rows, { key: nextKey.current++, name: '', required: true, targetDays: '', ownerJobRole: '', dependsOnKey: null }]);

  return <section aria-label={title} className="grid gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6">
    <div>
    <h3 className="text-group font-semibold">{title}</h3>
    <p className="text-sm text-muted-foreground">{t('admin.help', 'The items every work order must complete, in order, before it can be closed. Each item needs an attached document. Work orders already issued keep the list they were issued with.')}</p>
    </div>
    <fieldset disabled={busy} className="min-w-0 space-y-4">
    {changed && <div role="status">
      <p>{t('common:uxs11.downPaymentRemoteChanged', 'The saved item changed. Your edit is kept; reload the saved value to discard it.')}</p>
      <Button type="button" variant="outline" size="sm" onClick={reset}>{t('common:uxs11.reloadSaved', 'Reload saved values')}</Button>
    </div>}
    {saveError && <FieldError>{saveError}</FieldError>}
    {rows.length === 0 && <p className="text-sm text-muted-foreground">{t('admin.empty', 'No items. Work orders issued now close without a checklist.')}</p>}
    <ol className="space-y-3">
      {rows.map((row, index) => <li key={row.key}>
        <FormSection framed aria-label={t('admin.itemN', 'Item {{n}}', { n: index + 1 })}>
          <div className="flex flex-wrap items-end gap-3">
            <TextField label={t('admin.name', 'Item name')} value={row.name} disabled={!canEdit} onChange={(v) => update(row.key, { name: v })}
              error={(missing || shared) && row.name.trim() === '' ? t('admin.nameMissing', 'Name the item.') : undefined} />
            <TextField label={t('admin.targetDays', 'Target (days)')} value={row.targetDays} disabled={!canEdit} inputMode="numeric"
              helper={t('admin.targetDaysHelp', 'Optional. Counted from the day the work order is issued. Leave blank for no target.')}
              onChange={(v) => update(row.key, { targetDays: v })}
              error={badTarget === row.key || (shared && parseTargetDays(row.targetDays) === undefined) ? t('admin.targetDaysInvalid', 'Use a whole number of days from 1 to 365, or leave it blank.') : undefined} />
            <SelectField label={t('admin.dependsOn', 'Waits for')} value={row.dependsOnKey === null ? '' : String(row.dependsOnKey)} disabled={!canEdit}
              options={[{ value: '', label: t('admin.noDependsOn', 'Nothing') },
                ...rows.slice(0, index).map((earlier, earlierIndex) => ({ value: String(earlier.key), label: earlier.name.trim() || t('admin.itemN', 'Item {{n}}', { n: earlierIndex + 1 }) }))]}
              helper={t('admin.dependsOnHelp', 'Optional. This item cannot be done until the earlier item is done.')}
              onChange={(v) => update(row.key, { dependsOnKey: v === '' ? null : Number(v) })} />
            <SelectField label={t('admin.owner', 'Owner job role')} value={row.ownerJobRole} disabled={!canEdit} options={ownerOptions}
              helper={row.ownerJobRole ? t('admin.ownerHelp', 'Optional. A person with this job role can also mark the item done.') : t('admin.noOwnerHelp', 'Without an owner job role, only an Admin, Finance, or the project manager can complete this item.')}
              onChange={(v) => update(row.key, { ownerJobRole: v })} />
            <Checkbox checked={row.required} disabled={!canEdit} onChange={(v) => update(row.key, { required: v })}
              label={t('admin.required', 'Required before closing')}>
              {t('admin.required', 'Required before closing')}
            </Checkbox>
            {canEdit && <span className="ml-auto flex gap-2">
              {index > 0 && <Button type="button" variant="outline" size="sm" onClick={() => move(index)}
                aria-label={t('admin.moveUp', 'Move {{item}} up', { item: row.name || index + 1 })}>{t('admin.up', 'Up')}</Button>}
              <Button type="button" variant="outline" size="sm" onClick={() => remove(row.key)}
                aria-label={t('admin.removeNamed', 'Remove {{item}}', { item: row.name || index + 1 })}>{t('admin.remove', 'Remove')}</Button>
            </span>}
          </div>
        </FormSection>
      </li>)}
    </ol>
    {canEdit
      ? <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={add} disabled={rows.length >= MAX_ITEMS}>{t('admin.add', 'Add item')}</Button>
          {!shared && <Button type="button" variant="primary" onClick={() => void submit()} disabled={save.isPending || !dirty || changed}>{t('admin.save', 'Save checklist')}</Button>}
          {rows.length >= MAX_ITEMS && <span className="text-sm text-muted-foreground">{t('admin.limit', 'At most 20 items.')}</span>}
        </div>
      : <AdminOnlyNotice className="text-sm text-muted-foreground">{t('admin.readOnlyNote', 'Only an Admin can change the checklist.')}</AdminOnlyNotice>}
    </fieldset>
  </section>;
}

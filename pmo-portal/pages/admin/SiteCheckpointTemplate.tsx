import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FramedListItem } from '@/src/components/blocks/FramedList';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { FieldError } from '@/src/components/blocks/form';
import { TextField, TimeField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useStaleSaveLine } from '@/src/components/blocks/form/staleSave';
import { useCheckpointList, useSetCheckpointList } from '@/src/hooks/useSiteCheckpoints';
import type { CheckpointTemplateItem } from '@/src/lib/repositories/siteCheckpoints';
import { OrderedListEditor } from './OrderedListEditor';
import { draftsToItems, toDraft, type Draft } from './siteCheckpointDraft';
import { useOrderedDraft } from './useOrderedDraft';

const MAX = 12;

const toRows = (saved: readonly CheckpointTemplateItem[], nextKey: () => number) => saved.map((i) => ({ ...toDraft(i), key: nextKey() }));

/**
 * Administration › Projects › Day checkpoints (#2594, FR-STC-001/052): the organisation's own list of timed checkpoints, in the
 * order of the day. Nothing is built in; an empty list means no checkpoints are created and nobody is reminded. Admin only
 * (`can('manage', 'siteCheckpointList')` is UX; `set_site_checkpoint_list` is the authority, ADR-0016). Saving replaces the
 * whole list and never changes a checkpoint already created for a day.
 */
const SiteCheckpointTemplate: React.FC = () => {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const may = usePermission();
  const allowed = may('manage', 'siteCheckpointList');
  const query = useCheckpointList(allowed);
  const save = useSetCheckpointList();
  const draft = useOrderedDraft({ query, max: MAX, toItems: toRows });
  const { dirty, changed } = draft;
  const drafts = draft.items ?? [];
  const [error, setError] = useState<string>();
  const staleLine = useStaleSaveLine();
  const busy = useSettingsSaveBusy();

  const edit = (index: number, patch: Partial<Draft>) => draft.change((rows) => rows.map((r, i) => {
    if (i === index) return { ...r, ...patch };
    return patch.start ? { ...r, start: false } : r;
  }));
  const onSave = async () => {
    if (!draft.items || changed || query.isError || !query.data) throw new Error('Checkpoint list changed');
    setError(undefined);
    const result = draftsToItems(drafts);
    if ('error' in result) { setError(t(`admin.siteCheckpoints.invalid.${result.error}`, 'Check the checkpoints')); return; }
    try {
      await save.mutateAsync({ items: result.items, openedItemIds: draft.openedItemIds });
      draft.saved(draft.items);
      if (!shared) toast(t('admin.siteCheckpoints.saved', 'Checkpoints saved'), undefined, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(staleLine(err, detail || headline));
      if (shared) throw err;
    }
  };

  const reset = () => {
    setError(undefined);
    draft.reset();
  };
  const validation = draftsToItems(drafts);
  const shared: boolean = useSettingsSaveEntry(allowed ? {
    dirty,
    invalid: changed || query.isError || !query.data || 'error' in validation,
    busy: save.isPending,
    reset,
    save: onSave,
  } : null);
  if (!allowed) return null;

  return (
    <section id="site-checkpoints" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="site-checkpoints-heading">
      <div>
      <h2 id="site-checkpoints-heading" className="text-group font-semibold tracking-[-0.01em]">{t('admin.siteCheckpoints.title', 'Day checkpoints')}</h2>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">
        {t('admin.siteCheckpoints.helper', 'The checkpoints of a working day, with the time each is due. The field controller records each with a photo; a late one reminds the reporter and flags the work order. With no checkpoints, nothing is created or reminded.')}
      </p>
      </div>
      <OrderedListEditor
        draft={draft} busy={busy} className="min-w-0 space-y-3" onReload={reset}
        errors={<>
          {shared && dirty && 'error' in validation && <FieldError>{t(`admin.siteCheckpoints.invalid.${validation.error}`, 'Check the checkpoints')}</FieldError>}
          {error && <FieldError id="site-checkpoints-error">{error}</FieldError>}
        </>}
        unavailable={query.isError ? (
          <ListState variant="error" title={t('admin.siteCheckpoints.loadError', 'The checkpoints could not be loaded.')} onRetry={() => void query.refetch()} />
        ) : !query.data || !draft.items ? (
          <ListState variant="loading" rows={3} />
        ) : undefined}
        empty={<p className="text-control text-muted-foreground">{t('admin.siteCheckpoints.empty', 'No checkpoints yet. Nothing is created or reminded until you add one.')}</p>}
        renderItem={(d, i, count) => (
          <FramedListItem inset radius="compact" data-testid={`checkpoint-item-${i}`}>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem]">
              <TextField label={t('admin.siteCheckpoints.name', 'Name')} value={d.name} maxLength={120} onChange={(v) => edit(i, { name: v })} />
              <TimeField label={t('admin.siteCheckpoints.time', 'Due time')} value={d.time} onChange={(v) => edit(i, { time: v })} />
              <TextField label={t('admin.siteCheckpoints.grace', 'Grace (minutes)')} inputMode="numeric" value={d.grace} onChange={(v) => edit(i, { grace: v })} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
              <Checkbox checked={d.photo} onChange={(v) => edit(i, { photo: v })} label={t('admin.siteCheckpoints.photoLabel', 'Photo required for {{name}}', { name: d.name || String(i + 1) })}>
                {t('admin.siteCheckpoints.photo', 'Photo required')}
              </Checkbox>
              <Checkbox checked={d.start} onChange={(v) => edit(i, { start: v })} label={t('admin.siteCheckpoints.startLabel', 'Marks the start of work for {{name}}', { name: d.name || String(i + 1) })}>
                {t('admin.siteCheckpoints.start', 'Marks the start of work')}
              </Checkbox>
              <span className="ml-auto flex gap-2">
                <Button variant="outline" size="sm" disabled={i === 0} aria-label={t('admin.siteCheckpoints.up', 'Move up')} onClick={() => draft.move(i, -1)}>{t('admin.siteCheckpoints.up', 'Move up')}</Button>
                <Button variant="outline" size="sm" disabled={i === count - 1} aria-label={t('admin.siteCheckpoints.down', 'Move down')} onClick={() => draft.move(i, 1)}>{t('admin.siteCheckpoints.down', 'Move down')}</Button>
                <Button variant="outline" size="sm" onClick={() => draft.remove(i)}>{t('admin.siteCheckpoints.remove', 'Remove')}</Button>
              </span>
            </div>
          </FramedListItem>
        )}
        addLabel={t('admin.siteCheckpoints.add', 'Add checkpoint')}
        onAdd={() => draft.add((key) => ({ key, name: '', time: '', grace: '0', photo: true, start: false }))}
        actions={<>
          {!shared && <Button variant="primary" onClick={() => void onSave()} loading={save.isPending} disabled={!dirty || changed}>{t('admin.siteCheckpoints.save', 'Save checkpoints')}</Button>}
          {draft.full && <span className="text-sm text-muted-foreground">{t('admin.siteCheckpoints.limit', 'At most 12 checkpoints.')}</span>}
        </>}
      />
    </section>
  );
};

export default SiteCheckpointTemplate;

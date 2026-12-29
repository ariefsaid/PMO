import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { stockUnitCode, stockUnitName } from '@/src/lib/i18n/stockUnitLabel';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Button } from '@/src/components/blocks/ActionButton';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { SelectField, TextArea, TextField } from '@/src/components/blocks/fields';
import { useStockItems, useStockMasterMutations, useStockUnits } from '@/src/hooks/useStock';
import { useStockTags } from '@/src/hooks/useStockSiteWork';
import { SimilarItemNotice, type SimilarCheckState } from '@/src/components/stock/SimilarItemNotice';
import { findNearDuplicateItems, indexStockItems } from '@/src/lib/stockSimilarity';
import { useRefusalText } from '@/src/lib/refusals';
import type { StockItemInput, StockItemRow } from '@/src/lib/db/stockMaster';

interface Values { code: string; name: string; unitId: string; leadTime: string; tagId: string; consumable: boolean; needsQualityCheck: boolean; needsHeatNumber: boolean; description: string }

/**
 * Add or edit one material (#3275, moved out of Stock setup with the item list). The near-duplicate
 * warning (PU13, #2692) is advisory: it shows the existing item, and never blocks the save.
 */
const MaterialForm: React.FC<{ item?: StockItemRow | null; tagsEnabled: boolean; initialName?: string; onClose: () => void; onDone: (isEdit: boolean, createdId?: string) => void }> = ({ item, tagsEnabled, initialName, onClose, onDone }) => {
  const { t } = useTranslation('stock');
  const m = useStockMasterMutations();
  const refusal = useRefusalText();
  const isEdit = !!item;
  const units = useStockUnits(false, { enabled: true });
  const tagQuery = useStockTags(true, tagsEnabled);
  // The near-duplicate index is the active item list (archived rows are dropped inside the index).
  const itemList = useStockItems(false);
  const itemIndex = useMemo(() => indexStockItems(itemList.data ?? []), [itemList.data]);
  const itemListState: SimilarCheckState = itemList.isError ? 'failed' : itemList.data ? 'ready' : 'loading';
  // Categories are read by the list, not set here: the column grant is read-only (the owner-material
  // import owns it), so the form would only offer a field the database refuses.
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const tags = (tagQuery.data ?? []).filter((tag) => !tag.archived_at || tag.id === item?.tag_id);

  const validate = (v: Values) => {
    const e: Partial<Record<keyof Values, string>> = {};
    if (!v.code.trim()) e.code = t('setup.form.item.codeRequired');
    if (!v.name.trim()) e.name = t('setup.form.item.nameRequired');
    if (!v.unitId) e.unitId = t('setup.form.item.unitRequired');
    if (v.leadTime.trim() && !(/^\d+$/.test(v.leadTime.trim()) && Number(v.leadTime) <= 365)) e.leadTime = t('setup.form.item.leadTimeInvalid');
    return e;
  };
  const form = useEntityForm<Values>({
    initialValues: {
      code: item?.code ?? '', name: item?.name ?? initialName ?? '', unitId: item?.unit_id ?? '',
      leadTime: item?.lead_time_days == null ? '' : String(item.lead_time_days), tagId: item?.tag_id ?? '',
      consumable: item?.consumable === true, needsQualityCheck: item?.needs_quality_check === true,
      needsHeatNumber: item?.needs_heat_number === true,
      description: item?.description ?? '',
    },
    validate,
    idPrefix: 'stock-material-form',
    requiredFields: ['code', 'name', 'unitId'],
    module: 'stock',
  });
  const code = form.fieldProps('code');
  const name = form.fieldProps('name');
  const unitId = form.fieldProps('unitId');
  const leadTime = form.fieldProps('leadTime');
  const tagId = form.fieldProps('tagId');
  const description = form.fieldProps('description');

  // A failed read must not look like an empty list: the field says so and offers Retry (a loaded empty list says that instead).
  const readError = (message: string, retry: () => unknown) => (
    <span className="flex flex-wrap items-center gap-x-2">
      {message}
      <Button type="button" variant="ghost" size="sm" onClick={() => void retry()}>{t('setup.actions.retry')}</Button>
    </span>
  );
  const unitError = units.isError ? readError(t('setup.form.item.unitLoadError'), units.refetch) : undefined;
  const tagError = tagsEnabled && tagQuery.isError ? readError(t('siteWork.tags.loadError'), tagQuery.refetch) : undefined;
  const unitOptions = (units.data ?? []).map((u) => ({ value: u.id, label: `${stockUnitName(u, t)} (${stockUnitCode(u.code, t)})` }));
  const unitsEmpty = units.isSuccess && unitOptions.length === 0;

  const nearDuplicates = useMemo(
    () => (isEdit ? [] : findNearDuplicateItems(form.values.name, itemIndex)),
    [isEdit, form.values.name, itemIndex],
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void form.handleSubmit(async (v) => {
      const input: StockItemInput = {
        code: v.code, name: v.name, description: v.description || null, unitId: v.unitId,
        leadTimeDays: v.leadTime.trim() ? Number(v.leadTime) : null,
        ...(tagsEnabled ? { tagId: v.tagId || null } : {}),
        consumable: v.consumable, needsQualityCheck: v.needsQualityCheck, needsHeatNumber: v.needsHeatNumber,
      };
      try {
        let createdId: string | undefined;
        if (item) await m.updateItem.mutateAsync({ id: item.id, input });
        else createdId = (await m.createItem.mutateAsync(input))?.id;
        onDone(isEdit, createdId);
        return 'completed';
      } catch (err) {
        const r = refusal(err, { context: { operation: isEdit ? 'update' : 'create' } });
        setSaveError({ headline: r.headline, detail: r.detail });
      }
    });
  };

  const summary = (['code', 'name', 'unitId', 'leadTime'] as const)
    .filter((f) => form.errors[f])
    .map((f) => ({ fieldId: form.fieldProps(f).id, message: form.errors[f] as string }));

  return (
    <EntityFormModal
      open
      title={t(`setup.form.item.${isEdit ? 'editTitle' : 'newTitle'}`)}
      submitLabel={t(`setup.form.item.${isEdit ? 'submitEdit' : 'submitNew'}`)}
      onSubmit={submit}
      onClose={onClose}
      formSurface="stock-material-form"
      module="stock"
      loading={form.isSubmitting}
      dirty={form.isDirty}
      submitDisabled={!form.isComplete || (tagsEnabled && !tagQuery.isSuccess)}
      errorSummary={summary.length ? summary : undefined}
      submitError={saveError}
    >
      <FormGrid>
        <TextField id={code.id} label={t('setup.form.item.code')} required value={code.value} onChange={code.onChange} onBlur={code.onBlur} error={code.error} code fullWidth />
        <TextField id={name.id} label={t('setup.form.item.name')} required value={name.value} onChange={name.onChange} onBlur={name.onBlur} error={name.error} fullWidth />
        {!isEdit && <SimilarItemNotice matches={nearDuplicates} checkState={itemListState} className="col-span-full" />}
        <SelectField id={unitId.id} label={t('setup.form.item.unit')} required value={unitId.value} onChange={unitId.onChange} onBlur={unitId.onBlur} error={unitError ?? unitId.error}
          helper={unitsEmpty ? t('setup.form.item.unitsEmpty') : undefined} disabled={units.isPending || unitsEmpty}
          placeholder={units.isPending ? t('setup.form.item.unitLoading') : t('setup.form.item.unitPlaceholder')} options={unitOptions} />
        <TextField id={leadTime.id} label={t('setup.form.item.leadTime')} helper={t('setup.form.item.leadTimeHelp')} value={leadTime.value} onChange={leadTime.onChange} onBlur={leadTime.onBlur} error={leadTime.error} inputMode="numeric" />
        {tagsEnabled && <SelectField id={tagId.id} label={t('setup.form.item.tag')} helper={t('setup.form.item.tagHelp')} value={tagId.value} onChange={tagId.onChange} onBlur={tagId.onBlur}
          error={tagError} disabled={tagQuery.isPending}
          placeholder={tagQuery.isPending ? t('siteWork.tags.loading') : t('setup.form.item.noTag')} options={tags.map((g) => ({ value: g.id, label: g.name }))} />}
        <Checkbox checked={form.values.consumable} onChange={(v) => form.setValue('consumable', v)} label={t('setup.form.item.consumable')} />
        <p className="-mt-2 text-sm text-muted-foreground">{t('setup.form.item.consumableHelp')}</p>
        <Checkbox checked={form.values.needsQualityCheck} onChange={(v) => form.setValue('needsQualityCheck', v)} label={t('setup.form.item.qualityCheck', 'Needs a quality check on receipt')} />
        <p className="-mt-2 text-sm text-muted-foreground">{t('setup.form.item.qualityCheckHelp', 'A receipt of this item records a quality result before the stock is accepted.')}</p>
        <Checkbox checked={form.values.needsHeatNumber} onChange={(v) => form.setValue('needsHeatNumber', v)} label={t('setup.form.item.needsHeatNumber', 'Needs a heat number on receipt')} />
        <p className="-mt-2 text-sm text-muted-foreground">{t('setup.form.item.needsHeatNumberHelp', 'A receipt of this item records the heat number from its mill certificate before the stock is accepted.')}</p>
        <TextArea id={description.id} label={t('setup.form.item.description')} value={description.value} onChange={description.onChange} onBlur={description.onBlur} fullWidth />
      </FormGrid>
    </EntityFormModal>
  );
};

export default MaterialForm;

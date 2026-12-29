import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormActions } from '@/src/components/blocks/form/FormActions';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { FormGrid, useEntityForm } from '@/src/components/blocks/form';
import { TextField, Combobox, SelectField, type ComboboxOption } from '@/src/components/blocks/fields';
import { useProjectOptions, useVendorOptions } from '@/src/hooks/useFkOptions';
import type { ProcurementHeaderPatch } from '@/src/lib/db/procurementCrud';
import type { BudgetCategory } from '@/src/lib/budget/categoryAccountMap';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useBudgetCategoryOptions, BUDGET_CATEGORY_HELPER } from './budgetCategoryOptions';

// ---------------------------------------------------------------------------
// ProcurementHeaderEdit — the Draft-header edit panel (crud-components §3 inline
// detail-header edit, §9.3 "edit while Draft/Rejected"). CW-3a: the Edit affordance
// now lives in the canonical RecordHeader action zone; this panel is CONTROLLED by
// the host (`onClose`) and renders the editable header fields (title + project +
// vendor) directly with Save/Cancel. Inline rather than a giant modal-over-page.
//
// Backed by `useEntityForm`: one controlled-form
// helper owns values / dirty / submit / per-field validation, so the title-required
// rule and the disabled-Save state are the shared form contract, not ad-hoc state.
// Token-pure (Card / form primitives).
// ---------------------------------------------------------------------------

interface FormValues {
  title: string;
  projectId: string | null;
  vendorId: string | null;
  budgetCategory: string;
}

const validate = (v: FormValues, requiredTitleMessage: string): Partial<Record<keyof FormValues, string>> => {
  const errors: Partial<Record<keyof FormValues, string>> = {};
  if (!v.title.trim()) errors.title = requiredTitleMessage;
  return errors;
};

export interface ProcurementHeaderEditProps {
  title: string;
  projectId: string | null;
  projectName: string | null;
  vendorId: string | null;
  vendorName: string | null;
  /** #803: the request's budget line (decides approval routing). */
  budgetCategory?: BudgetCategory | null;
  onSave: (patch: ProcurementHeaderPatch) => Promise<unknown>;
  onError: (err: unknown) => void;
  /** Host-controlled close (the panel is opened from the RecordHeader Edit action). */
  onClose: () => void;
  /** The host holds page exits (Back, links, reload) while the card has unsaved edits. */
  onDirtyChange?: (dirty: boolean) => void;
  busy?: boolean;
}

export const ProcurementHeaderEdit: React.FC<ProcurementHeaderEditProps> = ({
  title,
  projectId,
  projectName,
  vendorId,
  vendorName,
  budgetCategory = null,
  onSave,
  onError,
  onClose,
  onDirtyChange,
  busy,
}) => {
  const { t } = useTranslation();
  const { t: tc } = useTranslation('procurementCreate');
  const budgetCategoryOptions = useBudgetCategoryOptions();
  const [saveError, setSaveError] = React.useState<{ headline: string; detail: string } | null>(null);
  const form = useEntityForm<FormValues>({
    initialValues: { title, projectId, vendorId, budgetCategory: budgetCategory ?? '' },
    validate: (values) => validate(
      values,
      t('procurement:headerEdit.titleRequired', 'A procurement title is required.'),
    ),
    idPrefix: 'pr-header-edit',
    module: 'procurement',
  });

  const [confirmDiscard, setConfirmDiscard] = useState(false);
  useEffect(() => {
    onDirtyChange?.(form.isDirty);
    return () => onDirtyChange?.(false);
  }, [form.isDirty, onDirtyChange]);

  const titleField = form.fieldProps('title');

  const projects = useProjectOptions();
  const vendors = useVendorOptions();
  const projectOptions = projects.data;
  const vendorOptions = vendors.data;
  const loadProjects = useCallback(
    async (): Promise<ComboboxOption[]> => projectOptions ?? [],
    [projectOptions],
  );
  const loadVendors = useCallback(
    async (): Promise<ComboboxOption[]> => vendorOptions ?? [],
    [vendorOptions],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    void form.handleSubmit(async (values) => {
      try {
        await onSave({
          title: values.title.trim(),
          projectId: values.projectId,
          vendorId: values.vendorId,
          // Sent only when changed, so an untouched form saves exactly what it did before #803.
          ...(values.budgetCategory !== (budgetCategory ?? '')
            ? { budgetCategory: (values.budgetCategory || null) as BudgetCategory | null }
            : {}),
        });
        onClose();
      } catch (err) {
        setSaveError(classifyMutationError(err));
        onError(err);
      }
    });
  };

  return (
    <Card className="mb-4" data-testid="header-edit-card">
      <CardHead>{tc('headerEdit.title', 'Edit procurement details')}</CardHead>
      <form onSubmit={handleSubmit}>
        <CardPad className="flex flex-col gap-4">
          {saveError && (
            <StatusNotice tone="error" subtle role="alert">
              <p className="font-semibold">{saveError.headline}</p>
              {saveError.detail && <p>{saveError.detail}</p>}
            </StatusNotice>
          )}
          <FormGrid>
            <TextField
              id={titleField.id}
              label={tc('titleField', 'Title')}
              required
              value={titleField.value}
              onChange={titleField.onChange}
              onBlur={titleField.onBlur}
              error={titleField.error}
              fullWidth
              placeholder={tc('headerEdit.titlePlaceholder', 'Procurement title')}
            />
            <Combobox searchSurface="project-picker" module="procurement"
              label={tc('project', 'Project')}
              statusOverride={projects.isError ? 'error' : projects.isPending ? 'loading' : undefined}
              onRetry={() => void projects.refetch()}
              noun="project"
              placeholder={projectName ?? tc('selectProject', 'Select a project…')}
              value={form.values.projectId}
              selectedOption={
                form.values.projectId
                  ? projectOptions?.find((option) => option.value === form.values.projectId) ??
                    (projectName ? { value: form.values.projectId, label: projectName } : undefined)
                  : undefined
              }
              onChange={(v) => form.setValue('projectId', v)}
              loadOptions={loadProjects}
            />
            <Combobox searchSurface="vendor-picker" module="procurement"
              label={tc('supplier', 'Supplier')}
              statusOverride={vendors.isError ? 'error' : vendors.isPending ? 'loading' : undefined}
              onRetry={() => void vendors.refetch()}
              noun="supplier"
              placeholder={vendorName ?? tc('selectSupplier', 'Optional: select a supplier…')}
              value={form.values.vendorId}
              selectedOption={
                form.values.vendorId && vendorName
                  ? { value: form.values.vendorId, label: vendorName }
                  : undefined
              }
              onChange={(v) => form.setValue('vendorId', v)}
              loadOptions={loadVendors}
            />
            <SelectField
              id="pr-header-edit-budget-category"
              label={tc('budgetCategory', 'Budget category')}
              value={form.values.budgetCategory}
              onChange={(v) => form.setValue('budgetCategory', v)}
              options={budgetCategoryOptions}
              helper={tc('budgetCategoryHelpFull', BUDGET_CATEGORY_HELPER)}
            />
          </FormGrid>
          <FormActions
            submitLabel={tc('headerEdit.save', 'Save procurement')}
            onCancel={() => { if (form.isDirty) setConfirmDiscard(true); else onClose(); }}
            disabled={!form.canSubmit}
            loading={busy || form.isSubmitting}
          />
        </CardPad>
      </form>
      <UnsavedChangesDialog open={confirmDiscard} onDiscard={() => { setConfirmDiscard(false); onClose(); }} onKeepEditing={() => setConfirmDiscard(false)} />
    </Card>
  );
};

ProcurementHeaderEdit.displayName = 'ProcurementHeaderEdit';

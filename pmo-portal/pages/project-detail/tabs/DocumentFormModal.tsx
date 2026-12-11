import { isMicrosoftFolder } from './documentUtils';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormSection, FormGrid, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { TextField, SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { AppError } from '@/src/lib/appError';
import { categoryDisplay } from '@/src/lib/documentCategories';
import { useViewableCategories } from '@/src/hooks/useDocumentCategories';
import type { ProjectDocumentRow, ProjectDocumentInput } from '@/src/lib/db/documents';
import type { MicrosoftReferenceInput } from '@/src/lib/m365/reference';
import { DateField } from '@/src/components/blocks/fields';
import { FILE_INPUT_ACCEPT } from '@/src/lib/fileConstants';
import { validateFile } from '@/src/lib/validateFile';


/** The starting category of a new document: Drawing when the caller may see it, else the first they may. */
const defaultCategoryName = (viewable: { name: string; is_system: boolean }[]): string =>
  (viewable.find((c) => c.is_system && c.name === 'Drawing') ?? viewable[0])?.name ?? '';

interface FormValues {
  title: string;
  code: string;
  category: string;
  revision: string;
  doc_date: string;
}

const validate = (v: FormValues, t: TFunction, isFolder = false): Partial<Record<keyof FormValues, string>> => {
  const errors: Partial<Record<keyof FormValues, string>> = {};
  if (!v.title.trim())
    errors.title = t('projectDetail.documents.form.errors.titleRequired', 'Title is required.');
  if (!isFolder && !v.category.trim())
    errors.category = t(
      'projectDetail.documents.form.errors.categoryRequired',
      'Category is required.',
    );
  return errors;
};

/** A file's title starts from its name without the extension; a folder keeps its whole name. Still editable. */
const seedTitle = (reference: MicrosoftReferenceInput): string =>
  reference.item_kind === 'folder' ? reference.name : reference.name.replace(/\.[A-Za-z0-9]{1,5}$/, '');

interface DocumentFormModalProps {
  doc: ProjectDocumentRow | null;
  /** A Microsoft reference chosen first; the title is seeded from its name but stays editable. */
  reference?: MicrosoftReferenceInput;
  /** Reopens the Microsoft picker so the chosen item can be swapped before saving. */
  onChangeReference?: () => void;
  readOnly?: boolean;
  onClose: () => void;
  /** `file` is the optional file picked in the same form (#3124): the caller attaches it to the new row. */
  onCreate: (input: ProjectDocumentInput, file?: File) => Promise<void>;
  onUpdate: (id: string, input: ProjectDocumentInput) => Promise<void>;
  onError: (err: unknown) => void;
}

export const DocumentFormModal: React.FC<DocumentFormModalProps> = ({
  doc,
  reference,
  onChangeReference,
  readOnly = false,
  onClose,
  onCreate,
  onUpdate,
  onError,
}) => {
  const { t } = useTranslation('project');
  const { t: tf } = useTranslation('recordFolders');
  const isEdit = !!doc;
  // Only the categories the caller's role may see (FR-DCV-017); the register's policy is what decides (FR-DCV-008).
  const allViewable = useViewableCategories(doc?.category_id);
  // `Reference` labels a Microsoft folder entry made by the link routine; it is not typed into the ordinary form (OD-DCV-11).
  const viewable = allViewable.filter((c) => !(c.is_system && c.name === 'Reference'));
  // A folder is a reference, not a register document: it has no category, revision, code or date.
  const isFolder = reference ? reference.item_kind === 'folder' : !!doc && isMicrosoftFolder(doc);
  // Memoised on `t` so the validator identity is stable between renders.
  const validateWithT = useCallback((v: FormValues) => validate(v, t, isFolder), [t, isFolder]);
  const form = useEntityForm<FormValues>({
    initialValues: {
      title: doc?.title ?? (reference ? seedTitle(reference) : ''),
      code: doc?.code ?? '',
      category: doc?.category ?? (isFolder ? 'Reference' : defaultCategoryName(viewable)),
      revision: doc?.revision ?? '',
      doc_date: doc?.doc_date ?? '',
    },
    validate: validateWithT,
    idPrefix: 'document-form',
    module: 'projects',
    // F8 (AC-IXD-FORM-F8): submit stays disabled until the required title + category
    // are present (category defaults to a value, so the title is the live gate).
    requiredFields: isFolder ? ['title'] : ['title', 'category'],
  });

  // Late categories must not reset the baseline of fields the user has already edited.
  const { setValue, values: formValues } = form;
  const startingCategory = defaultCategoryName(viewable);
  useEffect(() => {
    if (!isEdit && !isFolder && !formValues.category && startingCategory) setValue('category', startingCategory);
  }, [isEdit, isFolder, formValues.category, startingCategory, setValue]);

  const categoryOptions = viewable.map((c) => ({ value: c.name, label: categoryDisplay(t, c) }));
  const titleField = form.fieldProps('title');
  const codeField = form.fieldProps('code');
  const categoryField = form.fieldProps('category');
  const revisionField = form.fieldProps('revision');
  const dateField = form.fieldProps('doc_date');

  const errorSummary = [
    form.errors.title ? { fieldId: titleField.id, message: form.errors.title } : null,
    form.errors.category ? { fieldId: categoryField.id, message: form.errors.category } : null,
  ].filter(Boolean) as { fieldId: string; message: string }[];

  // #559 / AC-ERR-001: a rejected save must leave PERSISTENT evidence in the dialog. The toast
  // auto-dismisses after 4s, ~700px from where the user is looking, after which the modal is
  // indistinguishable from a pristine form with data in it — so the save looks like it worked.
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const pickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    const check = picked ? validateFile(picked) : { ok: true as const };
    setFileError(check.ok ? null : (check.message ?? t('projectDetail.documents.fileValidationFailed', 'File validation failed')));
    setFile(check.ok ? picked : null);
    if (!check.ok) e.target.value = '';
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void form.handleSubmit(async (values) => {
      const picked = allViewable.find((c) => c.name === values.category);
      const input: ProjectDocumentInput = {
        title: values.title.trim(),
        code: values.code.trim(),
        category: values.category,
        // the pick is a category the caller may see; its id is what the register stores (a folder reference has none)
        ...(picked ? { category_id: picked.id } : {}),
        revision: values.revision.trim(),
        doc_date: values.doc_date,
      };
      try {
        if (isEdit && doc) await onUpdate(doc.id, input);
        else await onCreate(input, file ?? undefined);
      } catch (err) {
        // `suppressCapture` only: the page's own `onError` classifies this same rejection for the
        // toast and owns the single `save_failed` event (ADR-0067).
        const { headline, detail } = classifyMutationError(err, undefined, { suppressCapture: true });
        setSaveError(err instanceof AppError && err.code === 'DOCUMENT_REFILE_PARTIAL'
          ? { headline: t('projectDetail.documents.form.partialSave', 'Document details saved. The category could not be changed. Retry to finish the move.') }
          : { headline, detail });
        onError(err);
      }
    });
  };

  return (
    <EntityFormModal
      open
      title={
        isEdit
          ? t('projectDetail.documents.form.editTitle', 'Edit document')
          : t('projectDetail.documents.addDocument', 'Add document')
      }
      submitLabel={
        isEdit
          ? t('projectDetail.documents.form.save', 'Save document')
          : t('projectDetail.documents.addDocument', 'Add document')
      }
      onSubmit={handleSubmit}
      submitError={saveError}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty || !!reference}
      submitDisabled={readOnly || !form.isComplete}
      errorSummary={errorSummary.length ? errorSummary : undefined}
    >
      {reference && (
        <div data-testid="document-linked-item" className="mb-3 flex min-w-0 items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
          <Icon name={reference.item_kind === 'folder' ? 'folder' : 'doc'} className="shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 break-words font-medium text-foreground" title={reference.name}>{reference.name}</span>
          {onChangeReference && (
            <Button type="button" variant="ghost" size="sm" onClick={onChangeReference}>
              {t('m365Documents.docsTab.change', 'Change')}
            </Button>
          )}
        </div>
      )}
      <FormSection legend={t('projectDetail.documents.form.legend', 'Document')}>
        <FormGrid>
          <TextField
            id={titleField.id}
            label={t('projectDetail.documents.form.title', 'Title')}
            required
            value={titleField.value}
            onChange={titleField.onChange}
            onBlur={titleField.onBlur}
            error={titleField.error}
            placeholder={t('projectDetail.documents.form.titlePlaceholder', 'e.g. Foundation general arrangement')}
            fullWidth
          />
          {!isFolder && (
            <>
            <TextField
              id={codeField.id}
              label={t('projectDetail.documents.form.code', 'Code')}
              code
              value={codeField.value}
              onChange={codeField.onChange}
              onBlur={codeField.onBlur}
              placeholder={t('projectDetail.documents.form.codePlaceholder', 'e.g. DWG-001')}
              helper={t(
                'projectDetail.documents.form.codeHelper',
                'Optional document number or drawing code.',
              )}
            />
            <SelectField
              id={categoryField.id}
              label={t('projectDetail.documents.form.category', 'Category')}
              required
              value={categoryField.value}
              onChange={categoryField.onChange}
              onBlur={categoryField.onBlur}
              error={categoryField.error}
              options={categoryOptions}
            />
            <TextField
              id={revisionField.id}
              label={t('projectDetail.documents.form.revision', 'Revision')}
              value={revisionField.value}
              onChange={revisionField.onChange}
              onBlur={revisionField.onBlur}
              placeholder={t('projectDetail.documents.form.revisionPlaceholder', 'e.g. A')}
            />
            <DateField
              id={dateField.id}
              label={t('projectDetail.documents.form.docDate', 'Document date')}
              value={dateField.value}
              onChange={dateField.onChange}
              onBlur={dateField.onBlur}
            />
            </>
          )}
          {!isEdit && !reference && (
            <div className="col-span-full">
              <label htmlFor="document-form-file" className="mb-1 block text-sm font-medium text-foreground">{t('projectDetail.documents.form.file', 'File')}</label>
              <input id="document-form-file" type="file" accept={FILE_INPUT_ACCEPT} onChange={pickFile} aria-describedby={fileError ? 'document-form-file-error' : undefined}
                className="block w-full text-sm text-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:py-1.5" />
              {fileError && <p id="document-form-file-error" role="alert" className="mt-1 text-sm text-destructive-text">{fileError}</p>}
            </div>
          )}
        </FormGrid>
      </FormSection>
      {!isEdit && <p className="mt-3 text-sm text-muted-foreground">{reference
            ? isFolder
              ? tf('folderFiles.linkedFolderSubtitle', 'Link this folder to the project. Its files stay in Microsoft 365.')
              : t('m365Documents.docsTab.linkedSubtitle', 'Record a drawing, specification, or transmittal. Its file stays in Microsoft 365.')
            : t(
                'projectDetail.documents.form.newSubtitle',
                'Record a drawing, specification, or transmittal. Pick its file here, or add it later.',
              )}</p>}
    </EntityFormModal>
  );
};

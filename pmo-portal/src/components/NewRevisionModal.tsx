import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormSection, FormGrid } from '@/src/components/blocks/form';
import { TextField, SelectField } from '@/src/components/blocks/fields';
import type { ProjectDocumentRow } from '@/src/lib/db/documents';
import { documentCategoryLabel } from '@/src/lib/documentCategories';
import type { MicrosoftReferenceInput } from '@/src/lib/m365/reference';
import { DocumentDriftBadge } from '@/src/components/m365/DocumentDriftBadge';
import { DateField } from '@/src/components/blocks/fields';

/**
 * Auto-bump the revision mark: A→B, 3→4. Increment a full numeric suffix, preserving its width, or the last letter; otherwise return empty string for manual entry.
 */
function bumpRevision(rev: string | null): string {
  if (!rev) return '';
  const numeric = rev.match(/(\d+)$/);
  if (numeric) {
    const suffix = numeric[1];
    const next = (BigInt(suffix) + 1n).toString().padStart(suffix.length, '0');
    return rev.slice(0, -suffix.length) + next;
  }
  const last = rev[rev.length - 1];
  if (/[a-yA-Y]/.test(last)) {
    return rev.slice(0, -1) + String.fromCharCode(last.charCodeAt(0) + 1);
  }
  if (last === 'z' || last === 'Z') return rev + 'A';
  return '';
}

interface NewRevisionModalProps {
  parent: ProjectDocumentRow;
  onSubmit: (data: { title: string; code: string; category: string; revision: string; doc_date: string; microsoft?: MicrosoftReferenceInput }) => void;
  onClose: () => void;
  loading: boolean;
  readOnly?: boolean;
  /**
   * The LATEST Microsoft file (re-read just before opening), when the revision is made from a
   * changed-content file. It becomes the child's own reference; the parent's pin is never inherited.
   */
  microsoft?: MicrosoftReferenceInput | null;
  /** Persistent, classified error from the revision write; cleared by the parent on retry. */
  error?: { headline: string; detail: string } | null;
}

/**
 * NewRevisionModal — creates a new Draft revision of a parent document.
 * Pre-fills title, code, category from the parent. Auto-bumps revision (A→B, 3→4).
 * File is NOT carried over. Create disabled until Title non-empty.
 */
export const NewRevisionModal: React.FC<NewRevisionModalProps> = ({
  parent,
  onSubmit,
  onClose,
  loading,
  readOnly = false,
  microsoft,
  error = null,
}) => {
  const { t } = useTranslation();
  const [title, setTitle] = useState(parent.title);
  const [code, setCode] = useState(parent.code ?? '');
  const category = parent.category;
  const [revision, setRevision] = useState(bumpRevision(parent.revision));
  const [docDate, setDocDate] = useState('');

  // What the form opened with: an untouched form closes without a question (#2080).
  const [opened] = useState({ title, code, revision, docDate });
  const dirty = title !== opened.title || code !== opened.code || revision !== opened.revision || docDate !== opened.docDate;

  const canSubmit = title.trim().length > 0 && category.trim().length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !canSubmit) return;
    onSubmit({
      title: title.trim(),
      code: code.trim(),
      category: category.trim(),
      revision: revision.trim(),
      doc_date: docDate,
      ...(microsoft ? { microsoft } : {}),
    });
  };

  return (
    <EntityFormModal
      open
      title={t('project:documentRevision.title', 'New revision')}
      subtitle={
        microsoft
          ? t('m365Documents.revisionLinkedSubtitle', 'Create the next revision of this document. It links to the latest Microsoft file, so there is nothing to upload.')
          : t('project:documentRevision.subtitle', 'Create the next revision of this document. The file can be uploaded once the revision is created.')
      }
      submitLabel={t('project:documentRevision.submit', 'Create revision')}
      onSubmit={handleSubmit}
      onClose={onClose}
      loading={loading}
      dirty={dirty}
      submitDisabled={readOnly || !canSubmit}
    >
      {error && (
        <div role="alert" className="mb-3 rounded-md border border-destructive/25 bg-destructive/[0.04] px-3 py-2 text-sm text-destructive-text">
          <p className="font-semibold">{error.headline}</p>
          {error.detail && <p>{error.detail}</p>}
        </div>
      )}
      {parent.source === 'onedrive' && parent.status !== 'Draft' && parent.ms_item_kind === 'file' && (
        <div className="mb-3 flex min-w-0 flex-col gap-1" data-testid="revision-parent-summary">
          <DocumentDriftBadge
            status={parent.status}
            driftState={
              parent.ms_drift_state === 'clean' || parent.ms_drift_state === 'drifted' || parent.ms_drift_state === 'not_verified'
                ? parent.ms_drift_state
                : null
            }
            lastVerifiedAt={parent.ms_last_verified_at}
          />
          {microsoft && (
            <span className="break-words text-[12px] text-muted-foreground">
              {t('m365Documents.revisionLatestNote', 'The new revision will reference the latest Microsoft file: {{name}}.', { name: microsoft.name })}
            </span>
          )}
        </div>
      )}
      <FormSection legend={t('project:documentRevision.section', 'Revision details')}>
        <FormGrid>
          <TextField
            id="rev-title"
            label={t('project:documentRevision.fieldTitle', 'Title')}
            required
            value={title}
            onChange={setTitle}
            placeholder={t('project:documentRevision.titlePlaceholder', 'Document title')}
            fullWidth
          />
          <TextField
            id="rev-code"
            label={t('project:documentRevision.fieldCode', 'Code')}
            code
            value={code}
            onChange={setCode}
            placeholder={t('project:documentRevision.codePlaceholder', 'e.g. DWG-001')}
          />
          {/* A revision keeps the category of the document it revises (FR-DCV-009): the server stamps it and refuses any other. */}
          <SelectField
            id="rev-category"
            label={t('project:documentRevision.fieldCategory', 'Category')}
            value={category}
            onChange={() => undefined}
            disabled
            options={[{ value: category, label: documentCategoryLabel(t, category) }]}
            helper={t('project:documentRevision.categoryLocked', 'A revision stays in the category of the document it revises.')}
          />
          <TextField
            id="rev-revision"
            label={t('project:documentRevision.fieldRevision', 'Revision')}
            value={revision}
            onChange={setRevision}
            placeholder={t('project:documentRevision.revisionPlaceholder', 'e.g. B')}
          />
          <DateField
            id="rev-date"
            label={t('project:documentRevision.fieldDate', 'Document date')}
            value={docDate}
            onChange={setDocDate}
          />
        </FormGrid>
      </FormSection>
    </EntityFormModal>
  );
};

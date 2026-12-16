import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { ProjectDocumentRow } from '@/src/lib/db/documents';

type DocRow = Pick<ProjectDocumentRow, 'id' | 'title' | 'code' | 'status' | 'revision'>;

export interface DocumentChoiceProps {
  label: React.ReactNode;
  /** Documents the caller already decided are eligible (Issued or Approved with a file). This control never widens that set. */
  documents: ReadonlyArray<DocRow>;
  value: string;
  onChange: (id: string) => void;
  /** An optional choice (a "None yet" value): the clear button returns ''. */
  optional?: boolean;
  required?: boolean;
  hideLabel?: boolean;
  compact?: boolean;
  disabled?: boolean;
  placeholder?: string;
  helper?: React.ReactNode;
  error?: React.ReactNode;
  id?: string;
  className?: string;
}

/**
 * ONE searchable document choice (#3551). The register is already read in full and filtered to Issued or Approved with a file by each
 * caller, so search is local. Title leads; the code, status and revision sit beside it and are searchable, so two documents with one
 * title stay apart. The stored value is the document id.
 */
export const DocumentChoice: React.FC<DocumentChoiceProps> = ({ documents, value, onChange, optional = false, placeholder, ...rest }) => {
  const { t } = useTranslation('project');
  const options = useMemo<ComboboxOption[]>(() => documents.map((d) => {
    const parts = [d.code, statusLabel('document', d.status, t), d.revision ? t('projectDetail.billing.evidence.revision', 'rev {{revision}}', { revision: d.revision }) : null].filter(Boolean) as string[];
    return { value: d.id, label: d.title || d.code || t('projectDetail.billing.evidence.document', 'Evidence document'), sub: parts.join(' · '), searchTerms: parts, wrapLabel: true };
  }), [documents, t]);
  return (
    <Combobox searchSurface="document-picker" module="billing" {...rest} value={value || null} selectedOption={options.find((o) => o.value === value) ?? null}
      onChange={onChange} loadOptions={() => Promise.resolve(options)}
      clearable={optional} onClear={() => onChange('')}
      placeholder={placeholder ?? t('projectDetail.billing.stages.pick', 'Choose a document')} noun="document" />
  );
};

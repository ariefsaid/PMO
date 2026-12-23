import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { type SubmitError } from '@/src/components/blocks/form';
import { SelectField } from '@/src/components/blocks/fields';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { formatDayYear } from '@/src/lib/format';
import { STAGE_KEY_DATE_LABEL } from '@/components/salesPipeline';
import type { ProjectStatus } from '@/src/lib/db/projectTransitions';
import { DateField } from '@/src/components/blocks/fields';

interface StageDateDialogProps {
  title: string;
  subtitle?: string;
  /** Pre-filled value ('YYYY-MM-DD'); today when not given. */
  initialDate?: string;
  /** Inclusive bounds from the neighbouring entries; max defaults to today. */
  min?: string | null;
  max?: string | null;
  /** Only for "Add skipped stage": the pre-award stages the user may pick. */
  stageOptions?: readonly ProjectStatus[];
  onConfirm: (value: { enteredOn: string; stage?: ProjectStatus }) => Promise<void>;
  onClose: () => void;
}

/** Date picker for a stage entry. Nothing is written until "Save date": the only write is `onConfirm`. */
export default function StageDateDialog({ title, subtitle, initialDate, min, max, stageOptions, onConfirm, onClose }: StageDateDialogProps) {
  const { t } = useTranslation('project');
  const today = useOrgToday();
  const hi = max ?? today;
  const [value, setValue] = useState(initialDate ?? today);
  const [stage, setStage] = useState<string>(stageOptions?.[0] ?? '');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const outOfRange = value === '' || (min != null && value < min) || value > hi;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (value === '') return;
    if (outOfRange) { focusFirstInvalid(); return; } // the message is at the date field; nothing is sent
    setSaving(true);
    setSaveError(null);
    try {
      await onConfirm({ enteredOn: value, stage: stageOptions ? (stage as ProjectStatus) : undefined });
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setSaveError({ headline, detail });
    } finally {
      setSaving(false);
    }
  };
  const rangeMessage = min != null
    ? t('projectDetail.stageHistory.outOfRange', 'Pick a date between {{min}} and {{max}}', { min: formatDayYear(min), max: formatDayYear(hi) })
    : t('projectDetail.stageHistory.notAfter', 'Pick a date on or before {{max}}', { max: formatDayYear(hi) });
  const rangeError = outOfRange && value !== '' ? rangeMessage : null;
  return (
    <EntityFormModal open title={title} submitLabel={t('projectDetail.stageHistory.save', 'Save date')}
      onSubmit={(e) => void submit(e)} onClose={onClose} loading={saving} submitDisabled={value === ''} appValidates
      dirty={value !== (initialDate ?? today) || stage !== (stageOptions?.[0] ?? "")}
      submitError={saveError}>
      {stageOptions && (
        <SelectField label={t('projectDetail.stageHistory.stage', 'Stage')} value={stage} onChange={setStage}
          options={stageOptions.map((s) => ({ value: s, label: t(STAGE_KEY_DATE_LABEL[s][0], STAGE_KEY_DATE_LABEL[s][1]) }))} />
      )}
      <DateField label={t('projectDetail.stageHistory.date', 'Stage date')} value={value}
        onChange={(v) => { setValue(v); setSaveError(null); }} min={min ?? undefined} max={hi}
        error={rangeError} />
      {subtitle && <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>}
    </EntityFormModal>
  );
}

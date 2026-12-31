import React from 'react';
import { useTranslation } from 'react-i18next';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/shadcn/button';

/** How the stage list read stands: `idle` before any line opened, `loading`, `failed` (offline or refused), `ready`. */
export type StageLoad = 'idle' | 'loading' | 'failed' | 'ready';

/**
 * The stage of a progress line. A contract item whose catalogue item has stages offers them as a list, for everyone who may enter or check the report
 * (the list comes from dsr_item_stages, which answers names only). A stage already written stays in the list. An item with no stages shows the field
 * disabled, with "No stage" (approved pictures) or with the stage it already holds: a free name would find no rate.
 * A list that did not load never reads as "No stage": the field keeps the stored or typed stage, says the list is not there, and offers a retry.
 */
export const StageField: React.FC<{
  value: string; stages: readonly string[] | undefined; catalogue?: boolean; load?: StageLoad; onRetry?: () => void; onChange: (v: string) => void; label?: string;
}> = ({ value, stages, catalogue = false, load = 'ready', onRetry, onChange, label }) => {
  const { t } = useTranslation('siteReport');
  const title = label ?? t('lines.stage', 'Stage');
  if (!stages || stages.length === 0) {
    if (catalogue && load === 'failed') {
      return (
        <div className="flex flex-col gap-1">
          <TextField label={title} value={value} disabled placeholder={t('lines.stagesFailed', 'The stage list did not load')} onChange={() => undefined} />
          <p role="status" className="text-xs text-muted-foreground">{t('lines.stagesFailedHelp', 'The stages could not be read. Check the connection. The stage you wrote stays as it is.')}</p>
          {onRetry && <Button type="button" variant="outline" size="sm" className="self-start" onClick={onRetry}>{t('lines.stagesRetry', 'Load the stages again')}</Button>}
        </div>
      );
    }
    if (catalogue && (load === 'loading' || load === 'idle')) return <TextField label={title} value={value} disabled placeholder={t('lines.stagesLoading', 'Loading the stages')} onChange={() => undefined} />;
    if (value) return <TextField label={title} value={value} disabled onChange={() => undefined} />;
    return <TextField label={title} value={value} disabled placeholder={t('lines.noStage', 'No stage')} onChange={() => undefined} />;
  }
  const names = value && !stages.includes(value) ? [...stages, value] : [...stages];
  return <SelectField label={title} value={value} onChange={onChange} options={[{ value: '', label: t('lines.noStageChosen', 'No stage chosen') }, ...names.map((n) => ({ value: n, label: n }))]} />;
};

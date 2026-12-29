/**
 * #1574: the baseline controls of the Timeline view: the "Show baseline" switch, the Baseline menu (only for a person
 * who may set one) and the two confirmations. TasksTab owns the permission, the data and the switch's state.
 */
import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDownIcon } from 'lucide-react';
import { Button } from '@/src/components/shadcn/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/src/components/shadcn/dropdown-menu';
import { Switch } from '@/src/components/blocks/Switch';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatDay } from '@/src/lib/format';
import type { ProjectBaseline } from '@/src/lib/tasks/taskBaseline';

export type BaselineAction = 'set' | 'clear';

export const BaselineControls: React.FC<{
  baseline: ProjectBaseline | null;
  shown: boolean;
  onShow: (next: boolean) => void;
  /** Absent for a person who may not set one: they get no menu, and one line that says why the switch is held. */
  onAction?: (action: BaselineAction) => void;
  /** The task list is on screen, so "No baseline set" is a fact and not a guess. */
  ready: boolean;
}> = ({ baseline, shown, onShow, onAction, ready }) => {
  const { t } = useTranslation('project');
  const labelId = useId();
  const noteId = useId();
  const note = ready && !baseline && !onAction;
  return (
    <span data-testid="baseline-controls" className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="flex items-center gap-2 text-sm">
        <Switch checked={shown} onChange={onShow} disabled={!baseline} labelledBy={labelId} describedBy={note ? noteId : undefined} />
        <span id={labelId}>{t('projectDetail.baseline.show', 'Show baseline')}</span>
      </span>
      {note && <span id={noteId} className="text-xs text-muted-foreground">{t('projectDetail.baseline.none', 'No baseline set')}</span>}
      {onAction && <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" />}>
          {t('projectDetail.baseline.menu', 'Baseline')}<ChevronDownIcon aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          <DropdownMenuItem onClick={() => onAction('set')}>{t('projectDetail.baseline.setItem', 'Set baseline…')}</DropdownMenuItem>
          <DropdownMenuItem disabled={!baseline} onClick={() => onAction('clear')}>{t('projectDetail.baseline.clearItem', 'Clear baseline…')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    </span>
  );
};

/** Set replaces the whole plan of the project; Clear removes it. A refusal stays in the dialog, under the text. */
export const BaselineDialog: React.FC<{
  action: BaselineAction;
  projectName: string;
  baseline: ProjectBaseline | null;
  counts: { dated: number; undated: number };
  onConfirm: () => Promise<unknown>;
  onDone: () => void;
  onCancel: () => void;
}> = ({ action, projectName, baseline, counts, onConfirm, onDone, onCancel }) => {
  const { t } = useTranslation('project');
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const confirm = async () => {
    setSaving(true);
    setRefusal(null);
    try {
      await onConfirm();
      onDone();
    } catch (err) {
      const refused = (err as { code?: string } | null)?.code === '42501';
      const { headline, detail } = classifyMutationError(err);
      setRefusal(refused ? t('projectDetail.baseline.refused', 'Only an Admin or a Project Manager can set a baseline.') : detail || headline);
      setSaving(false);
    }
  };
  const set = action === 'set';
  return (
    <ConfirmDialog
      open
      title={set
        ? t('projectDetail.baseline.setTitle', 'Set baseline for {{project}}?', { project: projectName })
        : t('projectDetail.baseline.clearTitle', 'Clear baseline for {{project}}?', { project: projectName })}
      description={set ? <div className="space-y-2">
        <p>
          {t('projectDetail.baseline.saves', { count: counts.dated, defaultValue_one: 'This saves the start and end of {{count}} task as the plan.', defaultValue_other: 'This saves the start and end of {{count}} tasks as the plan.' })}
          {baseline && ` ${t('projectDetail.baseline.replaces', 'It replaces the baseline set on {{date}}.', { date: formatDay(baseline.setAt) })}`}
        </p>
        <p>
          {counts.undated > 0 && `${t('projectDetail.baseline.leftOut', { count: counts.undated, defaultValue_one: '{{count}} task has no dates and is left out.', defaultValue_other: '{{count}} tasks have no dates and are left out.' })} `}
          {t('projectDetail.baseline.laterChanges', 'Later changes to the dates do not change the baseline.')}
        </p>
      </div> : t('projectDetail.baseline.clearBody', { count: baseline?.count ?? 0, defaultValue_one: 'This removes the planned dates of {{count}} task. The task and its current dates stay.', defaultValue_other: 'This removes the planned dates of {{count}} tasks. The tasks and their current dates stay.' })}
      confirmLabel={set ? t('projectDetail.baseline.set', 'Set baseline') : t('projectDetail.baseline.clear', 'Clear baseline')}
      confirmDisabled={set && counts.dated === 0}
      loading={saving}
      error={refusal && <>
        <strong className="block font-semibold">{t('projectDetail.baseline.notSaved', 'The baseline was not saved')}</strong>
        {refusal}
      </>}
      onConfirm={() => void confirm()}
      onCancel={onCancel}
    />
  );
};

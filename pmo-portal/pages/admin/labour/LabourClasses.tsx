import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { TextField } from '@/src/components/blocks/fields';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { useToast } from '@/src/components/blocks/Toast';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { RowMenu } from '@/src/components/templates/table';
import { useLabourCostMutations } from '@/src/hooks/useLabourCost';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { LabourClass } from '@/src/lib/db/labourCost';
import type { LabourDrafts } from '../useLabourDrafts';

type ClassForm = { mode: 'add' } | { mode: 'rename'; row: LabourClass };

/** The labour classes: add, rename, archive and restore. */
export const LabourClasses: React.FC<{
  query: { data?: LabourClass[]; isError: boolean; refetch: () => unknown }; canManage: boolean; draft: LabourDrafts; blocked: (key: string) => boolean;
  refusals: Record<string, string>; fail: (e: unknown) => void;
}> = ({ query, canManage, draft, blocked, refusals, fail }) => {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const m = useLabourCostMutations();
  const { shared, stage, saving } = draft;
  const [classForm, setClassForm] = useState<ClassForm | null>(null);
  const classes = query.data ?? [];
  const archive = (c: LabourClass) => {
    const archived = !c.archivedAt;
    if (!shared) { m.archiveClass.mutate({ id: c.id, archived }, { onError: fail }); return; }
    stage('class:' + c.id, {
      archivesClass: archived ? c.id : undefined,
      label: t('labourCost.archiveClassLabel', '{{action}} {{name}}', { action: archived ? t('labourCost.archive', 'Archive') : t('labourCost.restore', 'Restore'), name: c.name }),
      current: (state) => state.enabled && state.classes.some((row) => row.id === c.id && row.name === c.name && row.archivedAt === c.archivedAt),
      write: () => m.applyIfCurrent.mutateAsync({ kind: 'archive', before: c, archived }),
    });
  };

  return <>
    <SettingsSection title={t('labourCost.classes', 'Labour classes')}
      notice={query.isError ? <ListState variant="error" title={t('labourCost.loadError', 'Labour cost settings could not be loaded.')} retryLabel={t('admin.retry', 'Retry')} onRetry={() => void query.refetch()} />
        : !query.data && <ListState variant="loading" rows={2} />}>
      {!query.isError && query.data && <>
        <ul className="divide-y divide-border px-4 text-control" data-testid="labour-classes">{classes.map((c) => (
          <li key={c.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
            <span className={c.archivedAt ? 'text-muted-foreground' : 'font-medium'}>{c.name}{c.archivedAt ? ` (${t('labourCost.archived', 'archived')})` : ''}</span>
            {canManage && <RowMenu ariaLabel={t('labourCost:classMenu', 'Actions for {{name}}', { name: c.name })} items={[
              { label: t('labourCost.rename', 'Rename'), disabled: blocked('class:' + c.id), onClick: () => setClassForm({ mode: 'rename', row: c }) },
              { label: c.archivedAt ? t('labourCost.restore', 'Restore') : t('labourCost.archive', 'Archive'), disabled: blocked('class:' + c.id), onClick: () => archive(c) },
            ]} />}
          </li>))}</ul>
        {canManage && <SettingRow label={t('labourCost.addClass', 'Add class')}>
          <Button variant="outline" size="sm" disabled={blocked('new-class')} onClick={() => setClassForm({ mode: 'add' })}>{t('labourCost.addClass', 'Add class')}</Button>
        </SettingRow>}
      </>}
    </SettingsSection>
    {classForm && <ClassFormModal shared={shared} target={classForm} refusals={refusals} onClose={() => setClassForm(null)}
      onSave={async (code, name) => {
        if (!canManage || saving) return;
        if (shared) {
          if (classForm.mode === 'add') stage('new-class', {
            label: t('listChange.add', 'Add') + ' · ' + name,
            current: state => state.enabled && !state.classes.some(c => c.code === code),
            write: () => m.applyIfCurrent.mutateAsync({ kind: 'create', code, name }),
          });
          else {
            const before = classForm.row;
            if (name !== before.name) stage('class:' + before.id, {
              label: t('listChange.rename', 'Rename {{name}} to', { name: before.name }) + ' ' + name,
              current: state => state.enabled && state.classes.some(c => c.id === before.id && c.name === before.name && c.archivedAt === before.archivedAt),
              write: () => m.applyIfCurrent.mutateAsync({ kind: 'rename', before, name }),
            });
          }
          setClassForm(null);
          return;
        }
        if (classForm.mode === 'add') await m.addClass.mutateAsync({ code, name });
        else await m.renameClass.mutateAsync({ id: classForm.row.id, name });
        toast(t('labourCost.classSaved', 'Class saved'), name, 'success');
        setClassForm(null);
      }} />}
  </>;
};

const ClassFormModal: React.FC<{ shared: boolean; target: ClassForm; refusals: Record<string, string>; onClose: () => void; onSave: (code: string, name: string) => Promise<void> }> = ({ shared, target, refusals, onClose, onSave }) => {
  const { t } = useTranslation('administration');
  const [name, setName] = useState(target.mode === 'rename' ? target.row.name : '');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<SubmitError | null>(null);
  const codeOk = target.mode === 'rename' || /^[a-z0-9_]{1,40}$/.test(code.trim());
  // A wrong code format shows at the field; only a missing value disables the primary.
  const missing = !name.trim() || (target.mode === 'add' && !code.trim());
  const codeError = target.mode === 'add' && code.trim() !== '' && !codeOk ? t('labourCost.classCodeInvalid', 'Use lower case letters, digits and _, up to 40 characters.') : undefined;
  const invalid = missing || name.trim().length > 60 || !codeOk;
  return <EntityFormModal open title={target.mode === 'add' ? t('labourCost.addClass', 'Add class') : t('labourCost.renameTitle', 'Rename class')}
    submitLabel={shared ? t('applyLabourChange', 'Apply change') : t('labourCost.save', 'Save')} submitDisabled={missing} dirty={name !== ''} submitError={err} onClose={onClose}
    onSubmit={(e) => { e.preventDefault(); if (missing) return; if (invalid) { focusFirstInvalid(); return; } setErr(null); onSave(code.trim(), name.trim()).catch((x: unknown) => setErr(classifyMutationError(x, refusals))); }}>
    <FormGrid>
      {target.mode === 'add' && <TextField id="labour-class-code" label={t('labourCost.classCode', 'Code (lower case letters, digits, _)')} value={code} onChange={setCode} required error={codeError} autoComplete="off" />}
      <TextField id="labour-class-name" label={t('labourCost.className', 'Name')} value={name} onChange={setName} required maxLength={60} autoComplete="off" />
    </FormGrid>
  </EntityFormModal>;
};

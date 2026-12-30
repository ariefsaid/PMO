import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { AdministrationActions, AdministrationTitleAddon } from '@/src/components/admin/AdministrationActions';
import React, { useContext, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FieldError, FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ListPage } from '@/src/components/templates/ListPage';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import {
  useAdminDocumentTypes, useDocumentTypeMutations, useDocumentWarningDays, useSetDocumentWarningDays,
} from '@/src/hooks/useDocumentExpiry';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { DEFAULT_NOTIFY_ROLES, NOTIFY_ROLES, parseWarningDays, type AdminDocumentTypeRow, type NotifyRole, type SubjectKind } from '@/src/lib/db/documentExpiry';

import { type Column } from '@/src/components/templates/table';
interface TypeFormValues { name: string; applies_to: SubjectKind; is_medical: boolean; notify_roles: NotifyRole[]; notify_person: boolean }

const TypeForm: React.FC<{ type?: AdminDocumentTypeRow; onClose: () => void; onStage?: (value: TypeFormValues) => void }> = ({ type, onClose, onStage }) => {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const roles = useRoleLabels();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  const canPerson = may('manage', 'documentType', { record: { viewOnly, applies_to: 'person', medical: false } });
  const canEquipment = may('manage', 'documentType', { record: { viewOnly, applies_to: 'equipment', medical: false } });
  const canMedical = may('manage', 'documentType', { record: { viewOnly, applies_to: 'person', medical: true } });
  const defaultKind: SubjectKind = type?.applies_to ?? (canPerson ? 'person' : 'equipment');
  const { create, update } = useDocumentTypeMutations();
  const [v, setV] = useState<TypeFormValues>({
    name: type?.name ?? '',
    applies_to: defaultKind,
    is_medical: type?.is_medical ?? false,
    notify_roles: type?.notify_roles ?? DEFAULT_NOTIFY_ROLES[defaultKind],
    notify_person: type?.is_medical ? false : (type?.notify_person ?? false),
  });
  const [nameError, setNameError] = useState<string>();
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [saving, setSaving] = useState(false);
  const toggleRole = (role: NotifyRole, on: boolean) =>
    setV((c) => ({ ...c, notify_roles: on ? [...c.notify_roles, role] : c.notify_roles.filter((r) => r !== role) }));

  const appliesOptions = [
    ...(canPerson ? [{ value: 'person', label: t('documentTypes.person', 'Person') }] : []),
    ...(canEquipment ? [{ value: 'equipment', label: t('documentTypes.equipment', 'Equipment') }] : []),
  ];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!v.name.trim()) { setNameError(t('documentTypes.errName', 'Enter the document type name')); return; }
    if (onStage) { onStage({ ...v, is_medical: type ? type.is_medical : canMedical && v.is_medical && v.applies_to === 'person' }); onClose(); return; }
    setSaving(true);
    const run = type
      ? update.mutateAsync({ id: type.id, input: { name: v.name, notify_roles: v.notify_roles, notify_person: v.notify_person } })
      : create.mutateAsync({
          name: v.name,
          applies_to: v.applies_to,
          is_medical: canMedical && v.is_medical && v.applies_to === 'person',
          notify_roles: v.notify_roles,
          notify_person: v.notify_person,
        });
    run.then(() => { toast(t('documentTypes.saved', 'Document type saved'), undefined, 'success'); onClose(); })
      .catch((err: unknown) => {
        // The name is the only unique value of a document type, so a 23505 of this save is always a name in use.
        if ((err as { code?: unknown } | null)?.code === '23505') setNameError(t('documentTypes.dupName', 'A document type with that name already exists'));
        else { const c = classifyMutationError(err); setSubmitError({ headline: c.headline, detail: c.detail }); }
      })
      .finally(() => setSaving(false));
  };

  return (
    <EntityFormModal open title={type ? t('documentTypes.editTitle', 'Edit document type') : t('documentTypes.addTitle', 'Add document type')}
      submitLabel={t('documentTypes.save', 'Save document type')} onSubmit={submit} onClose={onClose}
      loading={saving} dirty submitError={submitError}>
      <FormGrid>
        <TextField id="document-type-name" label={t('documentTypes.name', 'Name')} required value={v.name} error={nameError}
          onChange={(name) => { setV((c) => ({ ...c, name })); setNameError(undefined); }} />
        {!type && (
          <SelectField id="document-type-applies" label={t('documentTypes.appliesTo', 'Applies to')} value={v.applies_to}
            onChange={(applies_to) => setV((c) => ({ ...c, applies_to: applies_to as SubjectKind, is_medical: canMedical && applies_to === 'person' && c.is_medical, notify_roles: DEFAULT_NOTIFY_ROLES[applies_to as SubjectKind] }))}
            options={appliesOptions} />
        )}
        {!type && v.applies_to === 'person' && canMedical && (
          <Checkbox checked={v.is_medical} onChange={(is_medical) => setV((c) => ({ ...c, is_medical }))}
            label={t('documentTypes.medical', 'Medical document (status and date only, visible to Admin and HR)')}>
            {t('documentTypes.medical', 'Medical document (status and date only, visible to Admin and HR)')}
          </Checkbox>
        )}
        {v.is_medical && <p className="text-control text-muted-foreground">{t('documentTypes.medicalNotice', 'Expiry warnings go to the people team and direct manager. The worker is told after release is approved.')}</p>}
        <fieldset className="space-y-1">
          <legend className="text-control font-semibold">{t('documentTypes.roles', 'Roles notified')}</legend>
          <p className="text-control text-muted-foreground">{t('documentTypes.rolesHelp', "Tick the roles to warn before a document of this type expires. A person's direct manager is always warned too.")}</p>
          {(type ? type.applies_to : v.applies_to) === 'person' && !v.is_medical && (
            <Checkbox checked={v.notify_person} onChange={(notify_person) => setV((c) => ({ ...c, notify_person }))}
              label={t('documentTypes.notifyPerson', 'Also tell the person')}>{t('documentTypes.notifyPerson', 'Also tell the person')}</Checkbox>
          )}
          {NOTIFY_ROLES.map((role) => (
            <Checkbox key={role} checked={v.notify_roles.includes(role)} onChange={(on) => toggleRole(role, on)} label={roles.label(role)}>{roles.label(role)}</Checkbox>
          ))}
        </fieldset>
      </FormGrid>
    </EntityFormModal>
  );
};

const WarningDays: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const section = useContext(SettingsSaveContext);
  const q = useDocumentWarningDays();
  const save = useSetDocumentWarningDays();
  const [draft, setDraft] = useState<string | null>(null);
  const [confirmedDays, setConfirmedDays] = useState<number[] | null>(null);
  const [error, setError] = useState<string>();
  const saved = (confirmedDays ?? q.data ?? []).join(', ');
  React.useEffect(() => { if (confirmedDays && q.data && JSON.stringify(confirmedDays) === JSON.stringify(q.data)) setConfirmedDays(null); }, [q.data, confirmedDays]);
  const value = draft ?? saved;
  const changed = draft !== null && value !== saved;

  const parsed = parseWarningDays(value);
  useSettingsSaveEntry(draft !== null && value !== saved ? {
    dirty: true, invalid: !canManage || !parsed || q.isError || !q.data,
    reset: () => { setDraft(null); setError(undefined); },
    save: async () => {
      if (!parsed || !canManage) throw new Error('Invalid warning days');
      try { await save.mutateAsync(parsed); setConfirmedDays(parsed); setDraft(null); setError(undefined); }
      catch (err) { const c = classifyMutationError(err); setError(c.detail || c.headline); throw err; }
    },
  } : null);

  const title = t('documentTypes.daysTitle', 'Expiry warning days');
  if (q.isError && !q.data && draft === null) {
    return <SettingsSection title={title} notice={<ListState variant="error" title={t('documentTypes.daysLoadError', 'The warning days could not be loaded.')} onRetry={() => void q.refetch()} />} />;
  }
  if (!q.data && draft === null) return <SettingsSection title={title} notice={<ListState variant="loading" rows={1} />} />;
  const notice = q.isError ? <ListState variant="error" title={t('documentTypes.daysLoadError', 'The warning days could not be loaded.')} onRetry={() => void q.refetch()} /> : undefined;
  if (!canManage) {
    return (
      <SettingsSection title={title} notice={notice}>
        <SettingRow label={t('documentTypes.daysLabel', 'Warn this many days before expiry')}>
          <p className="text-control"><span className="font-semibold">{draft ?? saved}</span></p>
          <SettingsChangedMark changed={section !== null && changed} />
        </SettingRow>
      </SettingsSection>
    );
  }
  return (
    <SettingsSection title={title} notice={notice}>
      <SettingRow label={t('documentTypes.daysLabel', 'Warn this many days before expiry')} help={t('documentTypes.daysHelp', 'Up to 5 values, for example 30, 14, 7.')}>
        <form className="w-full max-w-md space-y-3" onSubmit={(e) => {
          e.preventDefault();
          if (section) return;
          const days = parseWarningDays(value);
          if (!days) { setError(t('documentTypes.daysInvalid', 'Enter 1 to 5 whole numbers of days, from 1 to 365, separated by commas.')); return; }
          setError(undefined);
          save.mutate(days, {
            onSuccess: () => { setDraft(null); toast(t('documentTypes.daysSaved', 'Warning days saved'), undefined, 'success'); },
            onError: (err) => { const c = classifyMutationError(err); setError(c.detail || c.headline); },
          });
        }}>
          <TextField id="document-warning-days" label={t('documentTypes.daysLabel', 'Warn this many days before expiry')} hideLabel value={value}
            onChange={(next) => { setDraft(next); setError(undefined); }} disabled={save.isPending || section?.saving} />
          <SettingsChangedMark changed={section !== null && changed} />
          {(error || (section && draft !== null && !parsed)) && <FieldError>{error || t('documentTypes.daysInvalid', 'Enter 1 to 5 whole numbers of days, from 1 to 365, separated by commas.')}</FieldError>}
          {!section && <Button type="submit" variant="primary" disabled={save.isPending || value === saved}>{t('documentTypes.daysSave', 'Save warning days')}</Button>}
        </form>
      </SettingRow>
    </SettingsSection>
  );
};

/**
 * Administration › Document types (#2614): the types people and equipment documents are filed under, who is notified, and the
 * warning days. An Admin, or the HR Manager for person types that are not medical, via `can('manage', 'documentType')` (UX); RLS,
 * the column grants and set_document_warning_days enforce it (ADR-0016).
 */
const DocumentTypes: React.FC = () => {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const roleNames = useRoleLabels();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  // An Admin manages every type; the HR Manager job role manages person types that are not medical, and the warning days (2042).
  const canManage = may('manage', 'documentType', useMemo(() => ({ record: { viewOnly, applies_to: 'person', medical: false } }), [viewOnly]));
  const canManageRow = (r: AdminDocumentTypeRow) => may('manage', 'documentType', { record: { viewOnly, applies_to: r.applies_to, medical: r.is_medical } });
  const q = useAdminDocumentTypes();
  const { create, update, archive } = useDocumentTypeMutations();
  const section = useContext(SettingsSaveContext);
  const sequence = useRef(0);
  type Change = { kind: 'create' | 'edit' | 'archive'; row: AdminDocumentTypeRow; error?: string };
  const [changes, setChanges] = useState<Map<string, Change>>(new Map());
  const [confirmed, setConfirmed] = useState<Map<string, AdminDocumentTypeRow | null>>(new Map());
  const [editing, setEditing] = useState<AdminDocumentTypeRow | 'new' | null>(null);
  const [archiving, setArchiving] = useState<AdminDocumentTypeRow | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useSettingsSaveEntry(section && (editing || archiving) ? { dirty: true, invalid: true, reset: () => { setEditing(null); setArchiving(null); }, save: async () => { throw new Error('Finish editing first'); } } : null);
  const persisted = q.data ?? [];
  const pending = [...changes.values()];
  const rows = [...persisted.map(row => changes.get(row.id)?.row ?? confirmed.get(row.id) ?? row).filter(row => confirmed.get(row.id) !== null || changes.has(row.id)), ...pending.filter(change => !persisted.some(row => row.id === change.row.id)).map(change => change.row), ...[...confirmed.values()].filter((row): row is AdminDocumentTypeRow => !!row && !persisted.some(item => item.id === row.id))];
  React.useEffect(() => {
    if (!q.data || q.isError) return;
    setConfirmed(previous => {
      const next = new Map(previous);
      for (const [id, row] of previous) {
        const actual = q.data?.find(item => item.id === id);
        if (row === null ? !actual : actual && JSON.stringify(actual) === JSON.stringify(row)) next.delete(id);
      }
      return next.size === previous.size ? previous : next;
    });
  }, [q.data, q.isError]);
  const remove = (id: string) => setChanges(previous => { const next = new Map(previous); next.delete(id); return next; });
  const stage = (change: Change) => setChanges(previous => new Map(previous).set(change.row.id, change));
  useSettingsSaveEntry(pending.length ? {
    dirty: true, count: pending.length, invalid: q.isError || !q.data || !pending.every(change => canManageRow(change.row)),
    reset: () => setChanges(new Map()),
    save: async () => {
      let failed = false;
      for (const change of pending) {
        try {
          if (!canManageRow(change.row)) throw new Error('Permission denied');
          const { row } = change;
          const input = { name: row.name, notify_roles: row.notify_roles, notify_person: row.notify_person };
          let saved: AdminDocumentTypeRow | null = row;
          if (change.kind === 'archive') { await archive.mutateAsync(row.id); saved = null; }
          else if (change.kind === 'edit') await update.mutateAsync({ id: row.id, input });
          else saved = await create.mutateAsync({ ...input, applies_to: row.applies_to, is_medical: row.is_medical });
          setConfirmed(previous => new Map(previous).set(change.kind === 'create' ? saved!.id : row.id, saved));
          remove(row.id);
        } catch (err) { failed = true; const c = classifyMutationError(err); stage({ ...change, error: joinSentences(c.headline, c.detail) }); }
      }
      if (failed) throw new Error('Document types could not be saved');
    },
  } : null);

  const doArchive = async () => {
    if (!archiving) return;
    setProblem(null);
    if (section) { if (changes.get(archiving.id)?.kind === 'create') remove(archiving.id); else stage({ kind: 'archive', row: archiving }); setArchiving(null); return; }
    try { await archive.mutateAsync(archiving.id); toast(t('documentTypes.archived', 'Document type archived'), undefined, 'success'); setArchiving(null); }
    catch (err) { const c = classifyMutationError(err); setProblem(joinSentences(c.headline, c.detail)); }
  };

  const columns: Column<AdminDocumentTypeRow>[] = [
    { key: 'name', header: t('documentTypes.name', 'Name'), kind: 'primary', rowHeader: true, cell: (r) => <span className="font-semibold">{r.name}{changes.has(r.id) && <span className="block text-muted-foreground">{changes.get(r.id)?.kind === 'archive' ? t('pageSave.pendingArchive', 'Will be archived') : t('pageSave.changed', 'Changed')}</span>}{changes.get(r.id)?.error && <span role="alert" className="block text-destructive-text">{changes.get(r.id)?.error}</span>}</span> },
    { key: 'kind', header: t('documentTypes.appliesTo', 'Applies to'),
      cell: (r) => <span>{r.applies_to === 'person' ? t('documentTypes.person', 'Person') : t('documentTypes.equipment', 'Equipment')}</span> },
    { key: 'medical', header: t('documentTypes.medicalCol', 'Medical'), cell: (r) => (r.is_medical ? <span>{t('documentTypes.yes', 'Yes')}</span> : null) },
    { key: 'roles', header: t('documentTypes.roles', 'Roles notified'), cell: (r) => {
      const who = [...(r.applies_to === 'person' ? [t('documentTypes.manager', 'Direct manager')] : []), ...r.notify_roles.map((role) => roleNames.label(role)), ...(r.applies_to === 'person' && !r.is_medical && r.notify_person ? [t('documentTypes.thePerson', 'The person')] : [])];
      return <span>{who.length ? who.join(', ') : t('documentTypes.noOne', 'No one is warned')}</span>;
    } },
    { key: 'actions', header: <span className="sr-only">{t('documentTypes.actions', 'Actions')}</span>,
      cell: (r) => canManageRow(r) ? (
        <span className="flex gap-1">
          <Button disabled={section?.saving} variant="ghost" size="sm" aria-label={t('documentTypes.editLabel', 'Edit {{name}}', { name: r.name })} onClick={() => setEditing(r)}>{t('documentTypes.edit', 'Edit')}</Button>
          <Button disabled={section?.saving} variant="ghost" size="sm" aria-label={t('documentTypes.archiveLabel', 'Archive {{name}}', { name: r.name })} onClick={() => setArchiving(r)}>{t('documentTypes.archive', 'Archive')}</Button>
        </span>) : null },
  ];

  const addButton = canManage ? <Button disabled={section?.saving} variant="primary" onClick={() => setEditing('new')}><Icon name="plus" />{t('documentTypes.add', 'Add document type')}</Button> : undefined;
  return (
    <section id="document-types" tabIndex={-1} className="scroll-mt-4 space-y-6" aria-label={t('documentTypes.title', 'Document types')}>
      {q.data && !q.isError && <AdministrationTitleAddon><span data-testid="list-page-count">{t('documentTypes.countLine', { count: rows.length, defaultValue: '{{count}} document types' })}</span></AdministrationTitleAddon>}
      {/* #2956: the empty state carries the one Add document type button. */}
      {addButton && (q.isPending || q.isError || rows.length > 0) && <AdministrationActions>{addButton}</AdministrationActions>}
      <ListPage title={t('documentTypes.title', 'Document types')} headingLevel={2} hideHeader banner={!canManage && <SettingsReadOnlyNotice>{t('documentTypes.adminOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice>}>
        {q.isPending && <ListState variant="loading" shape="table" rows={3} />}
        {!q.isPending && q.isError && <ListState variant="error" title={t('documentTypes.error', 'Document types could not be loaded.')}
          sub={t('documentTypes.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void q.refetch()} retryLabel={t('documentTypes.retry', 'Retry')} />}
        {!q.isPending && (!q.isError || rows.length > 0) && (rows.length === 0
          ? <ListState variant="empty" title={t('documentTypes.empty', 'No document types yet. Add one so documents can be recorded for people and equipment.')}
              action={canManage ? { label: t('documentTypes.add', 'Add document type'), onClick: () => setEditing('new') } : undefined} />
          : <DataTable<AdminDocumentTypeRow> rows={rows} columns={columns} rowKey={(r) => r.id} tableId="document-types" cardBelow={760} />)}
      </ListPage>
      <WarningDays canManage={canManage} />
      {editing && <TypeForm type={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onStage={section ? (value) => { const id = editing === 'new' ? 'draft-' + ++sequence.current : editing.id; const row = { ...(editing === 'new' ? {} : editing), ...value, id } as AdminDocumentTypeRow; stage({ kind: editing === 'new' || changes.get(id)?.kind === 'create' ? 'create' : 'edit', row }); } : undefined} />}
      <ConfirmDialog open={archiving !== null} tone="destructive" title={t('documentTypes.archiveTitle', 'Archive document type')}
        description={t('documentTypes.archiveBody', 'It can no longer be chosen for new documents. Documents already filed under it are kept.')}
        confirmLabel={t('documentTypes.archive', 'Archive')} loading={archive.isPending} error={problem}
        onConfirm={() => void doArchive()} onCancel={() => { setArchiving(null); setProblem(null); }} />
    </section>
  );
};
export default DocumentTypes;

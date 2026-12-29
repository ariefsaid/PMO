import { wholeCount } from '@/src/lib/stockFormat';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { CrewChoice } from '@/src/components/crews/CrewChoice';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { CardHead, CardPad } from '@/src/components/blocks/Card';
import { FormGrid } from '@/src/components/blocks/form';
import { Combobox, NumberField, SelectField, TextArea, TextField, personOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useProfileNames } from '@/src/hooks/useProfileNames';
import { useUsers } from '@/src/hooks/useUsers';
import { useCrews } from '@/src/hooks/useCrews';
import { useOpenToolReports, useToolKit, useToolLines, useToolMayManage, useToolMutations, useToolSettings } from '@/src/hooks/useCrewTools';
import type { KitItem, ToolLineRow, ToolReportRow } from '@/src/lib/repositories/crewTools';
import { crewToolRepository } from '@/src/lib/repositories/crewTools';
import { canReport, summariseLine, type ToolReport, type ToolReportKind, type ToolResolution } from '@/src/lib/crewToolQuantity';
import { FileInput } from '@/src/components/blocks/FileInput';
import { formatDay } from '@/src/lib/format';
import { orgDayNow } from '@/src/hooks/useOrgToday';
import { useCrewToolErrorText } from './crewErrors';

import { DataTable, type Column } from '@/src/components/templates/table';
const TASK_PILL: Record<string, 'open' | 'progress' | 'overdue'> = { 'To Do': 'open', 'In Progress': 'progress', Blocked: 'overdue', Done: 'open' };

const asReport = (r: ToolReportRow): ToolReport => ({ id: r.id, kind: r.kind, qty: r.qty, status: r.status, due_on: r.due_on });

/** The report sheet: kind, quantity, a photo, a note. Three taps from the crew's tools screen (NFR-CTR-001). */
const ReportSheet: React.FC<{ line: ToolLineRow; reportId: string; onSubmitted: () => void; onClose: () => void }> = ({
  line, reportId, onSubmitted, onClose,
}) => {
  const { t } = useTranslation('crewTools');
  const writeError = useCrewToolErrorText();
  const { toast } = useToast();
  const { report } = useToolMutations();
  const [kind, setKind] = useState<ToolReportKind>('damaged');
  const [qty, setQty] = useState('1');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const n = wholeCount(qty);
  const check = canReport(line.held_qty, [
    { id: 'open', kind: 'lost', qty: line.damaged_qty + line.lost_qty, status: 'open', due_on: null }], n);
  const qtyError = qty.trim() !== '' && !check.ok
    ? t('crewTools:errors.exceedsUsable', 'Only {{usable}} usable. Report that many or fewer.', { usable: check.usable }) : undefined;
  const photoError = kind === 'damaged' && !photo ? t('crewTools:photoRequired', 'Add a photo of the damaged tool') : undefined;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setProblem(null);
    void (async () => {
      try {
        await report.mutateAsync({ reportId, lineId: line.id, kind, qty: n, note: note.trim() || null, photos: photo ? [photo] : [] });
        onSubmitted();
        toast(t('crewTools:reported', 'Reported. The equipment coordinator has a task.'), undefined, 'success');
        onClose();
      } catch (err) { setProblem(writeError(err)); }
    })();
  };
  return (
    <EntityFormModal open title={t('crewTools:reportTitle', 'Report {{tool}}', { tool: line.name })} submitLabel={t('crewTools:send', 'Send report')}
      onSubmit={submit} onClose={onClose} loading={report.isPending} dirty={note !== '' || photo !== null}
      submitDisabled={!check.ok || photoError !== undefined} submitError={problem ? { headline: t('crewTools:notSent', 'Not sent'), detail: problem } : null}>
      <FormGrid>
        <SelectField label={t('crewTools:kind', 'What happened')} value={kind} onChange={(v) => setKind(v as ToolReportKind)}
          options={[{ value: 'damaged', label: t('crewTools:kindDamaged', 'Damaged') }, { value: 'lost', label: t('crewTools:kindLost', 'Lost') }]} />
        <NumberField label={t('crewTools:quantity', 'Quantity')} required value={qty} onChange={setQty} inputMode="numeric" error={qtyError}
          helper={t('crewTools:usableNow', '{{usable}} usable now', { usable: check.usable })} />
        <div className="flex flex-col gap-1">
          <label htmlFor="crew-tool-photo" className="text-control font-semibold text-foreground">
            {kind === 'damaged' ? t('crewTools:photoRequiredLabel', 'Photo (required)') : t('crewTools:photoOptional', 'Photo (optional)')}
          </label>
          <FileInput id="crew-tool-photo" accept="image/png,image/jpeg,image/webp" capture="environment"
            onChange={(e) => setPhoto(e.currentTarget.files?.[0] ?? null)} />
        </div>
        <TextArea label={t('crewTools:note', 'Note')} value={note} onChange={setNote} rows={2} maxLength={500} fullWidth />
      </FormGrid>
    </EntityFormModal>
  );
};

/** Add or edit a tool line (FR-CTR-001/003). */
const LineModal: React.FC<{ crewId: string; line: ToolLineRow | null; onClose: () => void }> = ({ crewId, line, onClose }) => {
  const { t } = useTranslation('crewTools');
  const writeError = useCrewToolErrorText('line');
  const { toast } = useToast();
  const crews = useCrews();
  const { addLine, updateLine } = useToolMutations();
  const [name, setName] = useState(line?.name ?? '');
  const [code, setCode] = useState(line?.code ?? '');
  const [serial, setSerial] = useState(line?.serial ?? '');
  const [held, setHeld] = useState(String(line?.held_qty ?? 1));
  const [note, setNote] = useState(line?.note ?? '');
  const [crew, setCrew] = useState(line?.crew_id ?? crewId);
  const [problem, setProblem] = useState<string | null>(null);
  const qty = serial.trim() ? 1 : wholeCount(held);
  const valid = name.trim() !== '' && Number.isInteger(qty) && qty >= 1;
  // A blank name or count keeps the primary off. A wrong count (0, 1.5, letters) keeps it on: the press shows the message at the field.
  const missing = name.trim() === '' || (!serial.trim() && held.trim() === '');
  const heldError = !serial.trim() && held.trim() !== '' && !(Number.isInteger(qty) && qty >= 1) ? t('crewTools:heldInvalid', 'Enter a whole number, 1 or more.') : undefined;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (missing) return;
    if (!valid) { focusFirstInvalid(); return; } // nothing is sent
    setProblem(null);
    void (async () => {
      const input = { crew_id: crew, name: name.trim(), code: code.trim() || null, serial: serial.trim() || null, held_qty: qty, note: note.trim() || null };
      try {
        if (line) await updateLine.mutateAsync({ id: line.id, patch: input });
        else await addLine.mutateAsync(input);
        toast(line ? t('crewTools:lineSaved', 'Tool saved') : t('crewTools:lineAdded', 'Tool added'), undefined, 'success');
        onClose();
      } catch (err) { setProblem(writeError(err)); }
    })();
  };
  return (
    <EntityFormModal open title={line ? t('crewTools:editTitle', 'Edit {{tool}}', { tool: line.name }) : t('crewTools:addTitle', 'Add a tool')}
      submitLabel={line ? t('crewTools:save', 'Save') : t('crewTools:add', 'Add tool')} onSubmit={submit} onClose={onClose}
      loading={addLine.isPending || updateLine.isPending} dirty submitDisabled={missing}
      submitError={problem ? { headline: t('crewTools:notSaved', 'Not saved'), detail: problem } : null}>
      <FormGrid>
        <TextField label={t('crewTools:name', 'Tool')} required value={name} onChange={setName} />
        <TextField label={t('crewTools:code', 'Code')} code value={code} onChange={setCode} />
        <TextField label={t('crewTools:serial', 'Serial number')} code value={serial} onChange={setSerial} helper={t('crewTools:serialHelp', 'A tool with a serial number counts as 1.')} />
        <NumberField label={t('crewTools:held', 'Held')} required value={serial.trim() ? '1' : held} onChange={setHeld} inputMode="numeric" disabled={Boolean(serial.trim())} error={heldError} />
        {line && (
          <CrewChoice label={t('crewTools:crew', 'Crew')} value={crew} onChange={setCrew} crews={crews.data ?? []} availableOn="today" />
        )}
        <TextField label={t('crewTools:note', 'Note')} value={note} onChange={setNote} fullWidth />
      </FormGrid>
    </EntityFormModal>
  );
};

/** Close a report with its resolution; this is also what sets the task Done (FR-CTR-014). */
const CloseModal: React.FC<{ report: ToolReportRow; onClose: () => void }> = ({ report, onClose }) => {
  const { t } = useTranslation('crewTools');
  const writeError = useCrewToolErrorText();
  const { toast } = useToast();
  const { close } = useToolMutations();
  const [resolution, setResolution] = useState<ToolResolution>('replaced');
  const [problem, setProblem] = useState<string | null>(null);
  const options = [
    { value: 'replaced', label: t('crewTools:resolution.replaced', 'Replaced') },
    ...(report.kind === 'damaged' ? [{ value: 'repaired', label: t('crewTools:resolution.repaired', 'Repaired') }] : []),
    { value: 'written_off', label: t('crewTools:resolution.writtenOff', 'Written off') },
  ];
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setProblem(null);
    void (async () => {
      try {
        await close.mutateAsync({ reportId: report.id, resolution });
        toast(t('crewTools:closed', 'Report closed'), undefined, 'success');
        onClose();
      } catch (err) { setProblem(writeError(err)); }
    })();
  };
  return (
    <EntityFormModal open title={t('crewTools:closeTitle', 'Close the report on {{tool}}', { tool: report.line_name })}
      submitLabel={t('crewTools:closeSubmit', 'Close report')} onSubmit={submit} onClose={onClose} loading={close.isPending}
      submitError={problem ? { headline: t('crewTools:notSaved', 'Not saved'), detail: problem } : null}>
      <SelectField label={t('crewTools:resolutionLabel', 'How was it resolved')} value={resolution} onChange={(v) => setResolution(v as ToolResolution)} options={options} />
      <p className="mt-2 text-control text-muted-foreground">
        {resolution === 'written_off'
          ? t('crewTools:writtenOffHelp', 'The crew now holds {{qty}} fewer.', { qty: report.qty })
          : t('crewTools:restoredHelp', 'The crew can use {{qty}} more again.', { qty: report.qty })}
      </p>
    </EntityFormModal>
  );
};

/** A crew manager corrects the kind or quantity of an open report, with a reason (FR-CTR-010). */
const CorrectModal: React.FC<{ report: ToolReportRow; onClose: () => void }> = ({ report, onClose }) => {
  const { t } = useTranslation('crewTools');
  const writeError = useCrewToolErrorText();
  const { toast } = useToast();
  const { correct } = useToolMutations();
  const [kind, setKind] = useState<ToolReportKind>(report.kind);
  const [qty, setQty] = useState(String(report.qty));
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const n = wholeCount(qty);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setProblem(null);
    void (async () => {
      try {
        await correct.mutateAsync({ reportId: report.id, kind, qty: n, reason: reason.trim() });
        toast(t('crewTools:corrected', 'Report corrected'), undefined, 'success');
        onClose();
      } catch (err) { setProblem(writeError(err)); }
    })();
  };
  return (
    <EntityFormModal open title={t('crewTools:correctTitle', 'Correct the report on {{tool}}', { tool: report.line_name })}
      submitLabel={t('crewTools:correctSubmit', 'Save correction')} onSubmit={submit} onClose={onClose} loading={correct.isPending}
      submitDisabled={reason.trim() === '' || !Number.isInteger(n) || n < 1}
      submitError={problem ? { headline: t('crewTools:notSaved', 'Not saved'), detail: problem } : null}>
      <FormGrid>
        <SelectField label={t('crewTools:kind', 'What happened')} value={kind} onChange={(v) => setKind(v as ToolReportKind)}
          options={[{ value: 'damaged', label: t('crewTools:kindDamaged', 'Damaged') }, { value: 'lost', label: t('crewTools:kindLost', 'Lost') }]} />
        <NumberField label={t('crewTools:quantity', 'Quantity')} required value={qty} onChange={setQty} inputMode="numeric" />
        <TextField label={t('crewTools:reason', 'Reason for the correction')} required value={reason} onChange={setReason} fullWidth />
      </FormGrid>
    </EntityFormModal>
  );
};

/** The equipment coordinator and the task's due days (FR-CTR-012): Admin and Project Manager. */
const UNRESOLVED = '__unresolved__';
const SettingsCard: React.FC = () => {
  const { t } = useTranslation('crewTools');
  const writeError = useCrewToolErrorText();
  const { toast } = useToast();
  const settings = useToolSettings();
  const users = useUsers();
  const { setSettings } = useToolMutations();
  const [coordinator, setCoordinator] = useState<string | null>(null);
  const [days, setDays] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Until the read succeeds nothing is a confirmed default: no days, no "unassigned" (a draft the user typed stays).
  const settled = settings.isSuccess;
  const coordValue = coordinator ?? (settled ? settings.data?.coordinator_id ?? '' : UNRESOLVED);
  const daysValue = days ?? (settled ? String(settings.data?.task_due_days ?? 3) : '');
  const all = users.data ?? [];
  const activeOptions = all.filter((u) => u.status === 'active').map((u) => personOption({ id: u.id, name: u.full_name, email: u.email }, t('crewTools:nameUnavailable', 'Name unavailable')));
  const options = (() => {
    if (coordValue === UNRESOLVED) {
      return [{ value: UNRESOLVED, label: settings.isError ? t('crewTools:settingsUnavailable', 'Unavailable') : t('crewTools:settingsLoading', 'Loading…') }];
    }
    const base = [{ value: '', label: t('crewTools:noCoordinator', 'No coordinator') }, ...activeOptions];
    if (coordValue === '' || activeOptions.some((o) => o.value === coordValue)) return base;
    const found = all.find((u) => u.id === coordValue);
    const label = found ? t('crewTools:coordinatorInactive', '{{name}} (inactive)', { name: found.full_name?.trim() || found.email || t('crewTools:nameUnavailable', 'Name unavailable') })
      : users.isPending ? t('crewTools:nameLoading', 'Loading name…')
      : users.isError ? t('crewTools:nameUnavailable', 'Name unavailable')
      : t('crewTools:personNotFound', 'Person not found');
    return [...base, { value: coordValue, label }];
  })();
  const settingsRetry = lookupRecovery(settings);
  const usersRetry = lookupRecovery(users);
  // Restore focus only when the retry button was removed while the user was still on it.
  const opener = useRef<Element | null>(null);
  const retry = (read: ReturnType<typeof lookupRecovery>) => () => {
    opener.current = document.activeElement;
    read.button.onClick();
  };
  useEffect(() => {
    if (!opener.current || opener.current.isConnected) return;
    if (document.activeElement === document.body) document.getElementById('crew-tool-coordinator')?.focus();
    opener.current = null;
  }, [settingsRetry.visible, usersRetry.visible]);
  const save = () => {
    if (!settings.isSuccess) return;
    setProblem(null);
    void (async () => {
      try {
        await setSettings.mutateAsync({ coordinatorId: coordValue || null, dueDays: wholeCount(daysValue) });
        setCoordinator(null); setDays(null);
        toast(t('crewTools:settingsSaved', 'Coordinator saved'), undefined, 'success');
      } catch (err) { setProblem(writeError(err)); }
    })();
  };
  return (
    <section className="mt-4 border-t border-border pt-4">
      <CardHead>{t('crewTools:settingsTitle', 'Equipment coordinator')}</CardHead>
      <CardPad>
        {settingsRetry.visible && <ListState variant="error" title={t('crewTools:settingsError', "Couldn't load coordinator settings")} retrying={settingsRetry.retrying} onRetry={retry(settingsRetry)} retryLabel={t('crewTools:retry', 'Retry')} />}
        {usersRetry.visible && <ListState variant="error" title={t('crewTools:peopleError', 'The people list could not be loaded.')} retrying={usersRetry.retrying} onRetry={retry(usersRetry)} retryLabel={t('crewTools:retry', 'Retry')} />}
        <div className="grid gap-3 sm:grid-cols-[1fr_160px_auto] sm:items-end">
          <Combobox searchSurface="person-picker" module="crews" id="crew-tool-coordinator" label={t('crewTools:coordinator', 'Gets the replacement task')} value={coordValue === '' ? null : coordValue}
            selectedOption={coordValue === '' ? null : options.find((o) => o.value === coordValue) ?? null}
            onChange={setCoordinator} clearable onClear={() => setCoordinator('')} noun="person"
            loadOptions={() => Promise.resolve(options.filter((o) => o.value !== '' && o.value !== UNRESOLVED))}
            placeholder={t('crewTools:noCoordinator', 'No coordinator')}
            disabled={coordValue === UNRESOLVED} aria-busy={settings.isPending || undefined}
            helper={coordValue === '' ? t('crewTools:noCoordinatorHelp', 'None: Admin and Project Manager users are told instead.') : undefined} />
          <NumberField label={t('crewTools:dueDays', 'Due in days')} value={daysValue} onChange={setDays} inputMode="numeric" />
          <Button variant="outline" onClick={save} disabled={!settings.isSuccess || setSettings.isPending || daysValue.trim() === '' || !Number.isInteger(wholeCount(daysValue))}>{t('crewTools:save', 'Save')}</Button>
        </div>
        {problem && <p role="alert" className="mt-2 text-sm text-destructive-text">{problem}</p>}
      </CardPad>
    </section>
  );
};

/** The organisation's standard kit: the list a crew's register starts from (#3101). Admin, Executive and Project Manager write it. */
const KitCard: React.FC = () => {
  const { t } = useTranslation('crewTools');
  const writeError = useCrewToolErrorText();
  const { toast } = useToast();
  const kit = useToolKit();
  const { addKitItem, archiveKitItem } = useToolMutations();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [qty, setQty] = useState('1');
  const [problem, setProblem] = useState<string | null>(null);
  const n = wholeCount(qty);
  const add = () => {
    setProblem(null);
    void (async () => {
      try {
        await addKitItem.mutateAsync({ name: name.trim(), code: code.trim() || null, qty: n });
        setName(''); setCode(''); setQty('1');
        toast(t('crewTools:kitItemAdded', 'Added to the kit'), undefined, 'success');
      } catch (err) { setProblem(writeError(err)); }
    })();
  };
  const remove = (id: string) => {
    setProblem(null);
    void (async () => {
      try {
        await archiveKitItem.mutateAsync(id);
        toast(t('crewTools:kitRemoved', 'Removed from the kit'), undefined, 'success');
      } catch (err) { setProblem(writeError(err)); }
    })();
  };
  const columns: Column<KitItem>[] = [
    { key: 'name', header: t('crewTools:kitName', 'Tool'), kind: 'primary', rowHeader: true, cell: (k) => <span>{k.name}{k.code && <span className="ml-2 record-id text-muted-foreground">{k.code}</span>}</span> },
    { key: 'qty', header: t('crewTools:kitQty', 'Quantity'), align: 'num', cell: (k) => k.qty },
    { key: 'rm', header: '', cell: (k) => <Button variant="ghost" size="sm" onClick={() => remove(k.id)}>{t('crewTools:kitRemove', 'Remove')}</Button> },
  ];
  return (
    <section className="mt-4 border-t border-border pt-4">
      <CardHead>{t('crewTools:kitTitle', 'Standard tool kit')}</CardHead>
      {kit.isPending ? <CardPad><ListState variant="loading" shape="table" rows={2} /></CardPad> : kit.isError ? (
        <CardPad><ListState variant="error" title={t('crewTools:kitError', 'The kit could not be loaded.')} onRetry={() => void kit.refetch()} retryLabel={t('crewTools:retry', 'Retry')} /></CardPad>
      ) : (
        <DataTable<KitItem> embedded rows={kit.data} columns={columns} rowKey={(k) => k.id} tableId="crew-tool-kit-table"
          state={kit.data.length === 0 ? 'empty' : undefined} emptyTitle={t('crewTools:kitEmpty', 'No standard kit yet')} />
      )}
      <CardPad>
        <div className="grid gap-3 sm:grid-cols-[1fr_140px_120px_auto] sm:items-end">
          <TextField label={t('crewTools:kitName', 'Tool')} value={name} onChange={setName} />
          <TextField label={t('crewTools:kitCode', 'Code')} code value={code} onChange={setCode} />
          <NumberField label={t('crewTools:kitQty', 'Quantity')} value={qty} onChange={setQty} inputMode="numeric" />
          <Button variant="outline" onClick={add} disabled={name.trim() === '' || !Number.isInteger(n) || n < 1 || addKitItem.isPending}>{t('crewTools:kitAdd', 'Add to kit')}</Button>
        </div>
        {problem && <p role="alert" className="mt-2 text-sm text-destructive-text">{problem}</p>}
      </CardPad>
    </section>
  );
};

/** Photos of one report, opened through short-lived links (the bucket is private). */
const ReportPhotos: React.FC<{ reportId: string }> = ({ reportId }) => {
  const { t } = useTranslation('crewTools');
  const [links, setLinks] = useState<{ id: string; title: string; url: string }[] | null>(null);
  const [problem, setProblem] = useState(false);
  const load = () => {
    setProblem(false);
    void (async () => {
      try {
        const photos = await crewToolRepository.photos(reportId);
        setLinks(await Promise.all(photos.map(async (p) => ({ id: p.id, title: p.title ?? t('crewTools:photo', 'Photo'), url: await crewToolRepository.photoUrl(p.file_path) }))));
      } catch { setProblem(true); }
    })();
  };
  if (links === null) {
    return <Button variant="ghost" size="sm" onClick={load}>{problem ? t('crewTools:photosRetry', 'Photos did not load. Retry') : t('crewTools:photos', 'Photos')}</Button>;
  }
  if (links.length === 0) return <span className="text-control text-muted-foreground">{t('crewTools:noPhotos', 'No photo')}</span>;
  return (
    <span className="flex flex-wrap gap-2">
      {links.map((l) => <a key={l.id} href={l.url} target="_blank" rel="noreferrer" className="text-control text-primary-text underline">{l.title}</a>)}
    </span>
  );
};

/** Crews → Tools: each crew's counted hand tools, the report sheet and the crew's open reports (#2581). */
export const CrewTools: React.FC = () => {
  const { t } = useTranslation('crewTools');
  const writeError = useCrewToolErrorText();
  const { toast } = useToast();
  const may = usePermission();
  const { currentUser } = useAuth();
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  const crews = useCrews();
  const users = useProfileNames();
  const [crewId, setCrewId] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ToolLineRow | null>(null);
  const [draftReportIds, setDraftReportIds] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<ToolLineRow | 'new' | null>(null);
  const [closing, setClosing] = useState<ToolReportRow | null>(null);
  const [correcting, setCorrecting] = useState<ToolReportRow | null>(null);
  const [archiving, setArchiving] = useState<ToolLineRow | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { updateLine, applyKit } = useToolMutations();
  const kitItems = useToolKit();

  const openReport = (l: ToolLineRow) => {
    setDraftReportIds((prev) => (prev[l.id] ? prev : { ...prev, [l.id]: crypto.randomUUID() }));
    setReporting(l);
  };

  const crewRows = useMemo(() => crews.data ?? [], [crews.data]);
  useEffect(() => {
    if (crewId !== null || crewRows.length === 0) return;
    // A field controller lands on their own crew; everyone else on the first.
    setCrewId((crewRows.find((c) => c.field_controller_id === currentUser?.id) ?? crewRows[0]).id);
  }, [crewId, crewRows, currentUser?.id]);
  const crew = crewRows.find((c) => c.id === crewId) ?? null;
  const isMine = (c: { field_controller_id: string | null } | null) => Boolean(currentUser?.id) && c?.field_controller_id === currentUser?.id;
  const lines = useToolLines(crewId);
  const reports = useOpenToolReports(crewId);

  const keepsCrewSite = useToolMayManage(crewId);
  const canManage = may('manage', 'crewTool', { record: { viewOnly, keepsCrewSite } });
  const canConfigure = may('configure', 'crewTool', { record: { viewOnly } });
  const canReportHere = may('report', 'crewTool', { currentUserId: currentUser?.id, record: { field_controller_id: crew?.field_controller_id ?? null, viewOnly, keepsCrewSite } });
  const canCloseReport = (r: ToolReportRow) => may('close', 'crewTool', { currentUserId: currentUser?.id, record: { assignee_id: r.assignee_id, viewOnly } });
  const today = orgDayNow();
  const nameOf = (id: string | null) => (id ? users.data?.find((u) => u.id === id)?.full_name ?? '—' : '—');
  const lineRows = useMemo(() => lines.data ?? [], [lines.data]);
  const reportRows = useMemo(() => reports.data ?? [], [reports.data]);
  const overdue = useMemo(() => new Set(summariseLine(0, reportRows.map(asReport), today).overdueIds), [reportRows, today]);

  const archive = () => {
    const l = archiving;
    if (!l) return;
    setArchiving(null);
    setProblem(null);
    void (async () => {
      try {
        await updateLine.mutateAsync({ id: l.id, patch: { archived_at: new Date().toISOString() } });
        toast(t('crewTools:lineArchived', 'Tool archived'), undefined, 'success');
      } catch (err) { setProblem(writeError(err)); }
    })();
  };

  const applyStandardKit = () => {
    if (!crewId) return;
    setProblem(null);
    void (async () => {
      try {
        const added = await applyKit.mutateAsync(crewId);
        toast(added > 0 ? t('crewTools:kitApplied', '{{count}} tools added from the kit', { count: added })
          : t('crewTools:kitNothing', 'This crew already has every tool in the kit'), undefined, 'success');
      } catch (err) { setProblem(writeError(err)); }
    })();
  };

  const taskStatusLabel = (st: string | null) => {
    switch (st) {
      case 'In Progress': return t('crewTools:taskStatus.progress', 'In progress');
      case 'Done': return t('crewTools:taskStatus.done', 'Done');
      case 'Blocked': return t('crewTools:taskStatus.blocked', 'Blocked');
      default: return t('crewTools:taskStatus.todo', 'To do');
    }
  };
  /** What happens next on a report: who has the task, or why nobody has. The cell is never empty. */
  const nextStep = (r: ToolReportRow) => {
    const warn = (text: string) => <span className="text-warning-foreground">{text}</span>;
    if (!r.task_id) return warn(t('crewTools:step.noTask', 'No task was made. Ask a Project Manager.'));
    if (!r.task_name) return warn(t('crewTools:step.hidden', 'You cannot see this task. Ask a Project Manager.'));
    if (!r.assignee_id) return warn(t('crewTools:step.nobody', 'Nobody has this task yet. Ask a Project Manager.'));
    const name = users.data?.find((u) => u.id === r.assignee_id)?.full_name;
    return <span className="text-muted-foreground">{name ? t('crewTools:step.with', 'With {{name}}', { name })
      : users.isPending ? t('crewTools:nameLoading', 'Loading name…') : t('crewTools:step.someone', 'Someone has this task')}</span>;
  };
  const kindLabel = (r: ToolReportRow) => (r.kind === 'damaged' ? t('crewTools:kindDamaged', 'Damaged') : t('crewTools:kindLost', 'Lost'));
  const replacementCell = (r: ToolReportRow) => (r.task_name
    ? (<span className="flex flex-wrap items-center gap-2">{r.task_name}<StatusPill variant={TASK_PILL[r.task_status ?? ''] ?? 'open'}>{taskStatusLabel(r.task_status)}</StatusPill></span>)
    : <span className="text-muted-foreground">{t('crewTools:noReplacement', 'No task')}</span>);
  const dueCell = (r: ToolReportRow) => (<span>{formatDay(r.due_on)}{overdue.has(r.id) && <StatusPill variant="overdue" className="ml-2">{t('crewTools:overdue', 'Overdue')}</StatusPill>}</span>);
  const actionsCell = (r: ToolReportRow) => (
    <span className="flex flex-wrap items-center gap-2 whitespace-normal">
      {nextStep(r)}
      {canCloseReport(r) && <Button variant="outline" size="sm" className="max-sm:min-h-11" onClick={() => setClosing(r)}>{t('crewTools:close', 'Close')}</Button>}
      {canManage && <Button variant="ghost" size="sm" className="max-sm:min-h-11" onClick={() => setCorrecting(r)}>{t('crewTools:correct', 'Correct')}</Button>}
    </span>
  );
  const reportButton = (l: ToolLineRow) => (canReportHere && l.usable_qty > 0
    ? <Button variant="outline" size="sm" className="whitespace-nowrap max-sm:min-h-11" onClick={() => openReport(l)}>{t('crewTools:reportProblem', 'Report a problem')}</Button> : null);
  const lineColumns: Column<ToolLineRow>[] = [
    { key: 'name', header: t('crewTools:name', 'Tool'), kind: 'primary', rowHeader: true,
      cell: (l) => <span>{l.name}{(l.code || l.serial) && <span className="ml-2 record-id text-muted-foreground">{l.serial ?? l.code}</span>}</span> },
    { key: 'held', header: t('crewTools:held', 'Held'), align: 'num', cell: (l) => l.held_qty },
    { key: 'damaged', header: t('crewTools:damaged', 'Damaged'), align: 'num', cell: (l) => l.damaged_qty },
    { key: 'lost', header: t('crewTools:lost', 'Lost'), align: 'num', cell: (l) => l.lost_qty },
    { key: 'usable', header: t('crewTools:usable', 'Usable'), align: 'num', cell: (l) => <strong>{l.usable_qty}</strong> },
    { key: 'report', header: t('crewTools:reportColumn', 'Report'),
      cell: reportButton },
  ];
  const reportColumns: Column<ToolReportRow>[] = [
    { key: 'tool', header: t('crewTools:name', 'Tool'), kind: 'primary', rowHeader: true, cell: (r) => `${r.line_name} x${r.qty}` },
    { key: 'kind', header: t('crewTools:kindColumn', 'Type'), cell: kindLabel },
    { key: 'replacement', header: t('crewTools:replacement', 'Replacement'), cell: replacementCell },
    { key: 'due', header: t('crewTools:due', 'Due'), cell: dueCell },
    { key: 'by', header: t('crewTools:reportedBy', 'Reported by'), cell: (r) => nameOf(r.reported_by) },
    { key: 'photos', header: t('crewTools:photos', 'Photos'), cell: (r) => <ReportPhotos reportId={r.id} /> },
    { key: 'act', header: t('crewTools:actions', 'Actions'), minSize: 200, cell: actionsCell },
  ];

  if (crews.isPending) return <ListState variant="loading" shape="table" rows={4} />;
  if (crews.isError) return <ListState variant="error" title={t('crewTools:error', 'Crews could not be loaded.')} onRetry={() => void crews.refetch()} retryLabel={t('crewTools:retry', 'Retry')} />;
  if (crewRows.length === 0) return <ListState variant="empty" title={t('crewTools:noCrews', 'No crews yet. Add a crew first.')} />;

  return (
    <div className="py-4">
      {crew && crew === crewRows[0] && !crewRows.some(isMine) && (
        <StatusNotice tone="neutral" role="status" className="mb-3 max-w-sm">{t('crewTools:noOwnCrew', 'No crew is yours yet. Showing {{crew}}.', { crew: crew.name })}</StatusNotice>
      )}
      <div className="mb-4 max-w-sm">
        <CrewChoice label={t('crewTools:crew', 'Crew')} value={crewId ?? ''} onChange={setCrewId} crews={crewRows} availableOn="today"
          valueTag={isMine(crew) ? <StatusPill variant="open">{t('crewTools:yourCrew', 'Your crew')}</StatusPill> : undefined} />
      </div>
      {problem && <p role="alert" className="mb-3 text-sm text-destructive-text">{problem}</p>}
      <section>
        <CardHead>
          {t('crewTools:openReports', 'Open reports')}
          {reportRows.length > 0 && <span className="text-control font-medium tabular-nums text-destructive-text">{reportRows.length}</span>}
        </CardHead>
          {reports.isPending ? <CardPad><ListState variant="loading" shape="table" rows={2} /></CardPad> : reports.isError ? (
            <CardPad><ListState variant="error" title={t('crewTools:reportsError', 'The open reports could not be loaded.')} onRetry={() => void reports.refetch()} retryLabel={t('crewTools:retry', 'Retry')} /></CardPad>
          ) : (
            <DataTable<ToolReportRow> embedded rows={reportRows} columns={reportColumns} rowKey={(r) => r.id} tableId="crew-tool-reports-table"
              mobileCardTitle={(r) => <span className="flex items-start justify-between gap-2"><span>{r.line_name} x{r.qty}</span><StatusPill variant="neutral">{kindLabel(r)}</StatusPill></span>}
              mobileCardDetails={(r) => (
                <div className="space-y-1">
                  <div className="text-muted-foreground">{replacementCell(r)}</div>
                  <div>{t('crewTools:due', 'Due')} {dueCell(r)}</div>
                  <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">{t('crewTools:reportedBy', 'Reported by')} {nameOf(r.reported_by)}<span aria-hidden="true">·</span><ReportPhotos reportId={r.id} /></div>
                  {actionsCell(r)}
                </div>
              )}
              state={reportRows.length === 0 ? 'empty' : undefined} emptyTitle={t('crewTools:noReports', 'Nothing damaged or lost right now')} />
          )}
      </section>
      <section className="mt-4 border-t border-border pt-4">
        <CardHead actions={canManage ? (
          <span className="flex gap-2">
            <Button variant="outline" size="sm" onClick={applyStandardKit} disabled={applyKit.isPending || (kitItems.data?.length ?? 0) === 0}>{t('crewTools:kitApply', 'Add standard kit')}</Button>
            {/* #2956: the empty state carries the one Add tool button. */}
            {(lines.isPending || lines.isError || lineRows.length > 0) && <Button variant="outline" size="sm" onClick={() => setEditing('new')}><Icon name="plus" />{t('crewTools:add', 'Add tool')}</Button>}
          </span>) : undefined}>
          {t('crewTools:linesTitle', 'Tools of {{crew}}', { crew: crew?.name ?? '' })}
        </CardHead>
          {lines.isPending ? <CardPad><ListState variant="loading" shape="table" rows={3} /></CardPad> : lines.isError ? (
            <CardPad><ListState variant="error" title={t('crewTools:linesError', "This crew's tools could not be loaded.")} onRetry={() => void lines.refetch()} retryLabel={t('crewTools:retry', 'Retry')} /></CardPad>
          ) : (
            <DataTable<ToolLineRow> embedded rows={lineRows} columns={lineColumns} rowKey={(l) => l.id} tableId="crew-tools-table"
              mobileCardDetails={(l) => (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{t('crewTools:usableOf', '{{usable}} usable of {{held}}', { usable: l.usable_qty, held: l.held_qty })}</span>
                  {reportButton(l)}
                </div>
              )}
              rowMenu={(l) => (canManage
                ? [{ label: t('crewTools:edit', 'Edit'), onClick: () => setEditing(l) }, { label: t('crewTools:archive', 'Archive'), onClick: () => setArchiving(l) }] : [])}
              state={lineRows.length === 0 ? 'empty' : undefined} emptyTitle={t('crewTools:noTools', 'No tools registered for this crew')}
              emptyAction={canManage ? { label: t('crewTools:add', 'Add tool'), onClick: () => setEditing('new') } : undefined} emptyActionVariant="outline" />
          )}
      </section>
      {canConfigure && <KitCard />}
      {canConfigure && <SettingsCard />}
      {reporting && (
        <ReportSheet
          line={reporting}
          reportId={draftReportIds[reporting.id] ?? crypto.randomUUID()}
          onSubmitted={() => {
            const lineId = reporting.id;
            setDraftReportIds((prev) => {
              const next = { ...prev };
              delete next[lineId];
              return next;
            });
          }}
          onClose={() => setReporting(null)}
        />
      )}
      {editing && crewId && <LineModal crewId={crewId} line={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {closing && <CloseModal report={closing} onClose={() => setClosing(null)} />}
      {correcting && <CorrectModal report={correcting} onClose={() => setCorrecting(null)} />}
      <ConfirmDialog open={archiving !== null} title={t('crewTools:archiveTitle', 'Archive this tool?')}
        description={t('crewTools:archiveBody', '{{name}} leaves the crew\'s list. Its history stays.', { name: archiving?.name ?? '' })}
        confirmLabel={t('crewTools:archive', 'Archive')} onCancel={() => setArchiving(null)} onConfirm={archive} />
    </div>
  );
};

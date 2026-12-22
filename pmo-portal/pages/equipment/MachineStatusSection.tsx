import React, { useEffect, useMemo, useRef, useState } from 'react';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import { DateField } from '@/src/components/blocks/fields';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { FileInput } from '@/src/components/blocks/FileInput';
import { FileCell } from '@/src/components/FileCell';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { GroupLabel } from '@/src/components/blocks/GroupLabel';
import { WaitsOnYou, type WaitRow } from '@/src/components/dashboard/DashParts';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { formatDay } from '@/src/lib/format';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import {
  useAttachProof, useDowntimeFlags, useEquipmentProofs, useLatestStatusDays, useSetStatusBulk,
} from '@/src/hooks/useEquipmentAvailability';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useOrgBusinessTimezone } from '@/src/hooks/useResolvedLocale';
import { useExpiringDocuments } from '@/src/hooks/useDocumentExpiry';
import { useEquipmentTargetValues } from '@/src/hooks/useEquipmentTargets';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { isDownStatus, type EquipmentStatus } from '@/src/lib/equipmentMetrics';
import type { EquipmentAssetRow } from '@/src/lib/db/equipment';
import { statusEffect, statusLabel, STATUSES } from './equipmentStatusLabels';

import type { Column } from '@/src/components/templates/table';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { DataTable } from '@/src/components/templates/table/DataTable';
/**
 * The status write's refusals (1032 `equipment_set_status_core`) carry no refusal code, so they are read by their sentence.
 * ponytail: matched on the database's wording; move to coded refusals (`src/lib/refusals.ts`) when that function is next restated.
 */
const STATUS_REFUSALS: Array<[RegExp, string, string]> = [
  [/precedes the asset's in-service date/, 'equipment:availability.refusal.beforeInService', 'This date is before the machine went into service. Pick a date on or after its in-service date.'],
  [/status date is in the future/, 'equipment:availability.refusal.future', 'The status date cannot be in the future.'],
  [/note is at most 500 characters/, 'equipment:availability.refusal.noteLength', 'Keep the note to 500 characters or fewer.'],
  [/status must be ready, standby/, 'equipment:availability.refusal.status', 'Choose one of the listed statuses.'],
  [/asset not found/, 'equipment:availability.refusal.assetGone', 'One of these machines is no longer available. Reload the page.'],
];

function ProofUpload({ code, onFile }: { code: string; onFile: (file: File | undefined) => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  return <span className="[&_button]:text-control [&_svg]:size-4">
    <FileCell status="Draft" filePath={null} title={code} onUpload={() => input.current?.click()} />
    <FileInput ref={input} tabIndex={-1} className="sr-only" aria-label={t('equipment:availability.proofFor', 'Attach proof for {{code}}', { code })} accept="image/*,application/pdf" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; onFile(file); }} />
  </span>;
}

type Read = { data?: unknown; isError: boolean; refetch: () => unknown };

/**
 * What waits on the person on the Equipment home, in the tinted waiting block: only a figure above zero is a row.
 * A failed read keeps its label with Retry; a read still running holds the block; nothing waiting is one calm line.
 */
function EquipmentWaits({ flags, latest, proofStates, flagged, missingProof, partial, escalationLimit }: {
  flags: Read; latest: Read; proofStates: Read & { isFetching: boolean }; flagged: number; missingProof: number; partial: boolean; escalationLimit: number;
}) {
  const { t } = useTranslation();
  const may = usePermission();
  const canSeeExpiry = may('view', 'expiryDocument');
  const documents = useExpiringDocuments(undefined, canSeeExpiry);
  const proofFailed = latest.isError || proofStates.isError;
  const proofKnown = Boolean(latest.data) && !latest.isError && Boolean(proofStates.data) && !proofStates.isFetching && !proofStates.isError;
  const downLabel = t('equipment:home.waitDown', 'Machines down more than {{days}} days', { days: escalationLimit });
  const proofLabel = t('equipment:home.waitNoProof', 'Machines without proof');
  const expiringLabel = t('equipment:home.waitExpiring', 'Expiring equipment documents');
  const expiring = documents.data?.filter((d) => d.subject_kind === 'equipment').length ?? 0;
  const gridHref = '#eav-status-h';
  const expiringHref = '/expiring-documents?kind=equipment';
  const rows: WaitRow[] = [
    ...(flags.isError ? [{ id: 'down', count: '', label: downLabel, href: gridHref, tone: 'lost' as const, failed: true }]
      : flags.data && flagged > 0 ? [{ id: 'down', count: flagged, label: downLabel, href: gridHref, tone: 'lost' as const }] : []),
    ...(proofFailed ? [{ id: 'proof', count: '', label: proofLabel, href: gridHref, tone: 'warn' as const, failed: true }]
      : proofKnown && missingProof > 0 ? [{ id: 'proof', count: `${missingProof}${partial ? '+' : ''}`, label: proofLabel, href: gridHref, tone: 'warn' as const }] : []),
    ...(canSeeExpiry
      ? documents.isError ? [{ id: 'expiring', count: '', label: expiringLabel, href: expiringHref, tone: 'warn' as const, failed: true }]
        : expiring > 0 ? [{ id: 'expiring', count: expiring, label: expiringLabel, href: expiringHref, tone: 'warn' as const }] : []
      : []),
  ];
  const pending = (!flags.data && !flags.isError) || (!proofFailed && !proofKnown) || (canSeeExpiry && !documents.data && !documents.isError);
  const retry = () => {
    if (flags.isError) void flags.refetch();
    if (latest.isError) void latest.refetch();
    if (proofStates.isError) void proofStates.refetch();
    if (documents.isError) void documents.refetch();
  };
  return <WaitsOnYou band testId="equipment-waits" rows={rows} pending={pending} onRetry={retry} />;
}

type Props = {
  rows: EquipmentAssetRow[];
  embedded?: boolean;
  partial?: boolean;
  /** The status date is fixed to today unless the screen lets the person pick a day. */
  allowDate?: boolean;
  /** The parent already owns the server page and its footer. */
  externallyPaged?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onProblem: (message: string | null) => void;
  /** The pager of an externally paged list: it belongs under the table, inside the section's border. */
  footer?: React.ReactNode;
};

/**
 * The machines and their status for a day, with a status, a note and the proof photo set in ONE step (camera first on a
 * phone). Used by the Equipment home and by Availability. UX only: `set_equipment_status_bulk` and the proof RPC enforce.
 */
export const MachineStatusSection: React.FC<Props> = ({ rows, embedded = false, partial = false, allowDate = false, externallyPaged = false, onDirtyChange, onProblem, footer }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const writeCtx = { record: { viewOnly: realRole !== effectiveRole } };
  const timezone = useOrgBusinessTimezone();
  const today = useOrgToday(timezone);
  const [pendingDate, setPendingDate] = useState<{value: string} | null>(null);
  const [chosenStatusDate, setStatusDate] = useState<string | null>(null);
  const statusDate = chosenStatusDate ?? today;
  const queryDate = statusDate || today;
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [draft, setDraft] = useState<Record<string, EquipmentStatus>>({});
  const [uploadedProofs, setUploadedProofs] = useState<Set<string>>(() => new Set());
  const [showReady, setShowReady] = useState(false);
  const [justBroken, setJustBroken] = useState<string[]>([]);
  const ids = rows.map((a) => a.id);
  // One read: each machine's latest status on or before the day. A status set ON the day is that latest row (one per machine
  // per day), so the day's own statuses come from it too.
  const latest = useLatestStatusDays(ids, queryDate);
  const proofStates = useEquipmentProofs(ids, statusDate);
  const provenAssets = new Set((proofStates.data ?? []).filter((p) => p.proven).map((p) => p.asset_id));
  const flags = useDowntimeFlags();
  const flagged = new Set((flags.data ?? []).map((f) => f.asset_id));
  const { escalation_down_days: escalationLimit } = useEquipmentTargetValues();
  const lastStatus = useMemo(() => {
    const m = new Map<string, EquipmentStatus>();
    for (const s of latest.data ?? []) m.set(s.asset_id, s.status);
    return m;
  }, [latest.data]);
  const todays = useMemo(() => new Map((latest.data ?? []).filter((s) => s.status_date === statusDate).map((s) => [s.asset_id, s.status])), [latest.data, statusDate]);
  const bulk = useSetStatusBulk();
  // CF-EQ-1 starts once, at the first status pick.
  const jobStarted = useRef(false);
  const proof = useAttachProof();
  const dirty = Object.keys(draft).length > 0;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const reset = () => { setDraft({}); setNotes({}); setFiles({}); };

  const save = async () => {
    onProblem(null);
    const items = Object.entries(draft).map(([asset_id, st]) => ({ asset_id, status: st, ...(notes[asset_id]?.trim() ? { note: notes[asset_id].trim() } : {}) }));
    if (items.length === 0) return;
    try {
      await bulk.mutateAsync({ date: statusDate, items });
    } catch (err) {
      const message = (err as { message?: unknown } | null)?.message;
      const known = typeof message === 'string' ? STATUS_REFUSALS.find(([re]) => re.test(message)) : undefined;
      onProblem(known ? t(known[1], known[2]) : classifyMutationError(err).headline);
      return;
    }
    safeTrack(() => trackJobDone('CF-EQ-1'));
    jobStarted.current = false;
    // The proof goes up with the status: a photo that fails to upload does not undo the saved status.
    const failedProofs: string[] = [];
    for (const item of items) {
      const file = files[item.asset_id];
      if (!file || !isDownStatus(item.status)) continue;
      try {
        await proof.mutateAsync({ assetId: item.asset_id, date: statusDate, file, ...(item.note ? { note: item.note } : {}) });
        setUploadedProofs((prior) => new Set(prior).add(`${item.asset_id}:${statusDate}`));
      } catch { failedProofs.push(rows.find((a) => a.id === item.asset_id)?.code ?? item.asset_id); }
    }
    setJustBroken(items.filter((i) => i.status === 'broken').map((i) => rows.find((a) => a.id === i.asset_id)?.code ?? i.asset_id));
    reset();
    toast(t('equipment:availability.saved', 'Status saved'), undefined, 'success');
    if (failedProofs.length > 0) {
      onProblem(t('equipment:availability.proofFailed', 'Status saved, but the photo for {{codes}} did not upload. Attach it again from the row.', { codes: failedProofs.join(', ') }));
    }
  };
  const attach = async (assetId: string, file: File | undefined) => {
    if (!file) return;
    onProblem(null);
    try {
      await proof.mutateAsync({ assetId, date: statusDate, file });
      setUploadedProofs((prior) => new Set(prior).add(`${assetId}:${statusDate}`));
      toast(t('equipment:availability.proofSaved', 'Proof attached'), undefined, 'success');
    } catch (err) { onProblem(classifyMutationError(err).headline); }
  };

  const priority = (a: EquipmentAssetRow) => {
    const status = lastStatus.get(a.id);
    if (flagged.has(a.id) || (status && isDownStatus(status))) return 0;
    if (!status) return 1;
    if (status === 'standby') return 2;
    return 3;
  };
  const readyRows = rows.filter((a) => lastStatus.get(a.id) === 'ready' && !flagged.has(a.id));
  const orderedRows = [...rows].filter((a) => !embedded || showReady || !readyRows.includes(a) || Boolean(draft[a.id]))
    .sort((a, b) => priority(a) - priority(b));
  const canSet = may('create', 'equipmentAvailability', writeCtx);
  const proven = (a: EquipmentAssetRow) => uploadedProofs.has(`${a.id}:${statusDate}`) || (!proofStates.isFetching && provenAssets.has(a.id));
  const columns: Column<EquipmentAssetRow>[] = [
    { key: 'machine', header: t('equipment:availability.machine', 'Machine'), kind: 'primary', rowHeader: true,
      cell: (a) => <Link to={`/equipment/assets/${a.id}`} className="touch-target inline-flex items-center font-medium text-primary-text hover:underline">{a.code}</Link>,
      secondaryCell: (a) => a.name },
    // What is on record for the day: the saved status, else the last one before it, else nothing yet.
    { key: 'recorded', header: t('equipment:availability.recorded', 'Recorded'), keepWhenBlank: true,
      cell: (a) => {
        const saved = todays.get(a.id);
        if (saved) return <span data-testid={`today-status-${a.code}`}>{statusLabel(t, saved)}</span>;
        const prev = lastStatus.get(a.id);
        return <span className="text-muted-foreground">{prev ? t('equipment:availability.last', 'Last: {{status}}', { status: statusLabel(t, prev) }) : t('equipment:availability.unrecorded', 'Not recorded')}</span>;
      } },
    { key: 'proof', header: t('equipment:availability.proof', 'Proof'),
      cell: (a) => {
        const saved = todays.get(a.id);
        if (!saved || !isDownStatus(saved) || draft[a.id]) return null;
        if (proven(a)) return <StatusPill variant="won">{t('equipment:availability.proven', 'Proven')}</StatusPill>;
        return <span className="inline-flex items-center gap-2">
          {proofStates.data && !proofStates.isFetching && !proofStates.isError && <StatusPill variant="warn">{t('equipment:availability.noProof', 'No proof')}</StatusPill>}
          {canSet && <ProofUpload code={a.code} onFile={(file) => void attach(a.id, file)} />}
        </span>;
      } },
    { key: 'flag', header: t('equipment:availability.downLong', 'Escalation'),
      cell: (a) => flagged.has(a.id) ? <span role="status" className="text-destructive-text">{t('equipment:availability.flagged', 'Down more than {{n}} days', { n: escalationLimit })}</span> : null },
    ...(canSet ? [{ key: 'set', header: t('equipment:availability.setStatus', 'Set status'),
      cell: (a: EquipmentAssetRow) => {
        const current = draft[a.id] ?? todays.get(a.id);
        return <div className="flex min-w-0 w-full flex-col gap-2">
          <SelectField hideLabel label={t('equipment:availability.statusFor', 'Status of {{code}}', { code: a.code })} value={current ?? ''}
            onChange={(v) => {
              if (v && !jobStarted.current) { jobStarted.current = true; safeTrack(() => trackJobStarted('CF-EQ-1')); }
              setDraft((d) => ({ ...d, [a.id]: v as EquipmentStatus }));
            }}
            options={[{ value: '', label: t('equipment:availability.choose', 'Choose…') }, ...STATUSES.map((st) => ({ value: st, label: statusLabel(t, st) }))]} />
          {draft[a.id] && <>
            <p className="text-muted-foreground">{statusEffect(t, draft[a.id])}</p>
            <TextField label={t('equipment:availability.noteFor', 'Note for {{code}}', { code: a.code })} value={notes[a.id] ?? ''} onChange={(v) => setNotes((n) => ({ ...n, [a.id]: v }))} />
            {isDownStatus(draft[a.id]) && <label className="flex flex-col gap-1">
              <span>{t('equipment:availability.photoFor', 'Photo or document for {{code}} (optional)', { code: a.code })}</span>
              <FileInput accept="image/*,application/pdf" capture="environment" aria-label={t('equipment:availability.photoInputFor', 'Photo for {{code}}', { code: a.code })}
                onChange={(e) => { const file = e.target.files?.[0]; setFiles((prior) => ({ ...prior, [a.id]: file })); }} />
              {files[a.id] && <span className="text-muted-foreground">{files[a.id]!.name}</span>}
            </label>}
          </>}
        </div>;
      } }] : []),
  ];
  const col = (k: string) => columns.find((c) => c.key === k);
  // Phone card: the name as the title, "code · recorded" under it, then the select without its visible label.
  const mobileCardTitle = (a: EquipmentAssetRow) => <div className="min-w-0">
    <Link to={`/equipment/assets/${a.id}`} className="font-medium text-primary-text hover:underline">{a.name}</Link>
    <p className="text-control text-muted-foreground">{a.code} · {col('recorded')?.cell(a)}</p>
  </div>;
  const mobileCardDetails = (a: EquipmentAssetRow) => {
    const rest = ['proof', 'flag', 'set'].map((k) => col(k)?.cell(a)).filter((c) => c != null && c !== false);
    return rest.length === 0 ? null : <div className="flex flex-col gap-2">{rest.map((c, i) => <div key={i}>{c}</div>)}</div>;
  };
  const missingProof = rows.filter((a) => {
    const saved = todays.get(a.id);
    return saved && isDownStatus(saved) && !proven(a);
  }).length;
  return (
    <>
    {embedded && <>
      <div><EquipmentWaits flags={flags} latest={latest} proofStates={proofStates} flagged={flagged.size} missingProof={missingProof} partial={partial} escalationLimit={escalationLimit} /></div>
      <div className="mt-[var(--space-panel-gap)]"><GroupLabel id="off-track">{t('equipment:home.groupOffTrack', 'Off track')}</GroupLabel></div>
    </>}
    {latest.isError ? <p role="alert">{t('equipment:availability.statusError', 'Statuses could not be loaded.')} <Button onClick={() => void latest.refetch()}>{t('common:ui.retry', 'Retry')}</Button></p> : !latest.data ? <p>{t('equipment:home.statusUnknown', 'Equipment status: — Unknown')}</p> : <RecordSection headingId="eav-status-h" title={t('equipment:availability.statusHeading', 'Equipment status')} flush footer={footer}
      actions={<>
        {!allowDate && <span className="text-muted-foreground">{formatDay(statusDate)}</span>}
        {canSet && <Button variant="primary" disabled={!statusDate || !dirty || bulk.isPending || proof.isPending} onClick={() => void save()}>
          {t('equipment:availability.saveStatuses', 'Save statuses')}
        </Button>}
      </>}>
      <UnsavedChangesDialog open={pendingDate !== null} onDiscard={() => { if (pendingDate) { setStatusDate(pendingDate.value); reset(); } setPendingDate(null); }} onKeepEditing={() => setPendingDate(null)} />
      {allowDate && <div className="px-[var(--space-content-inset)] pb-4"><div className="w-44"><DateField label={t('equipment:availability.statusDate', 'Status date')} value={statusDate} onChange={(v) => { if (dirty || Object.keys(notes).length || Object.values(files).some(Boolean)) setPendingDate({value: v}); else { setStatusDate(v); reset(); } }} /></div></div>}
      {(proofStates.isError || justBroken.length > 0) && <div className="flex flex-col gap-2 px-[var(--space-content-inset)] pb-3">
        {proofStates.isError && <p role="alert">{t('equipment:availability.proofsError', 'Evidence status could not be loaded.')}</p>}
        {justBroken.length > 0 && <p role="status" className="rounded-card bg-waiting-surface p-3">
          {t('equipment:availability.notifiedBroken', 'Marked broken: {{codes}}. Nobody is messaged right away. Admin and Project Manager users are told if it stays down more than {{n}} days; the machine shows as down on this page now.', { codes: justBroken.join(', '), n: escalationLimit })}
        </p>}
      </div>}
      {embedded && readyRows.length > 0 && <div className="px-[var(--space-content-inset)] pb-3"><Button variant="outline" aria-expanded={showReady} onClick={() => setShowReady((v) => !v)}>{showReady ? t('equipment:home.hideReady', 'Hide ready machines') : t('equipment:home.showReady', 'Show ready machines ({{count}})', { count: readyRows.length })}</Button></div>}
      {externallyPaged
        ? <DataTable<EquipmentAssetRow> embedded rows={orderedRows} columns={columns} rowKey={(a) => a.id} tableId="equipment-status" mobileCardTitle={mobileCardTitle} mobileCardDetails={mobileCardDetails}
          accessibleName={t('equipment:availability.statusHeading', 'Equipment status')} />
        : <AutoPagedDataTable<EquipmentAssetRow> embedded rows={orderedRows} columns={columns} rowKey={(a) => a.id} tableId="equipment-status" mobileCardTitle={mobileCardTitle} mobileCardDetails={mobileCardDetails}
          accessibleName={t('equipment:availability.statusHeading', 'Equipment status')} />}
    </RecordSection>}
    </>
  );
};

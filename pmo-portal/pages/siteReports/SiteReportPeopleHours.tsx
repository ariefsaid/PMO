import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EllipsisIcon } from 'lucide-react';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { NumberField, SelectField, TextArea } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { Button as LibButton } from '@/src/components/shadcn/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/src/components/shadcn/dropdown-menu';
import { hoursFieldText, parseHours } from '@/src/lib/attendanceTick';
import { formatDay, formatNumberMax2 } from '@/src/lib/format';
import { useRefusalLine } from '@/src/lib/refusals';
import { standingTotal, type ReportDayWorker } from '@/src/lib/db/attendanceSecondRecords';
import type { Standing } from '@/src/lib/repositories/attendanceSecondRecords';
import { useReportDayHours, useSecondRecordMutations } from '@/src/hooks/useAttendanceSecondRecords';

import { DataTable, type Column } from '@/src/components/templates/table';
/**
 * The day's hours on a site report, person by person (pay-time, FR-PAY-007). The figure that stands is the one that is paid and
 * costed; a second record (a surveyor's or timekeeper's) sits beside it until a person the organisation names decides. UI only:
 * the database decides who may enter and who may decide (ADR-0016), and refuses a person who recorded one of the figures.
 * Only people who record or decide time get rows; everyone else keeps the total above.
 * One compact table (name, hours, source) folded under its total; a row menu holds "Add second record".
 */
const NO_HIDDEN_COLUMNS: ReadonlySet<string> = new Set();

type Dialog = { kind: 'enter'; worker: ReportDayWorker } | { kind: 'decide'; worker: ReportDayWorker } | null;

export const SiteReportPeopleHours: React.FC<{ reportId: string; workOrderId: string; workDate: string }> = ({ reportId, workOrderId, workDate }) => {
  const { t } = useTranslation('siteReport');
  const { toast } = useToast();
  const refusal = useRefusalLine();
  const q = useReportDayHours(reportId);
  const m = useSecondRecordMutations();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [status, setStatus] = useState<'present' | 'absent'>('present');
  const [hours, setHours] = useState('');
  const [overtime, setOvertime] = useState('');
  const [note, setNote] = useState('');
  const [stand, setStand] = useState<Standing | ''>('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [badField, setBadField] = useState<{ hours?: boolean; overtime?: boolean }>({});
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const [openedForDecision, setOpenedForDecision] = useState(false);

  if (q.isPending || (q.data && !q.data.detail)) return null;
  const close = () => { setDialog(null); setError(null); };
  const open = (next: Dialog) => {
    setError(null); setBadField({}); setStatus('present'); setHours(''); setOvertime(''); setNote(''); setStand(''); setReason('');
    setDialog(next);
  };
  const fail = (e: unknown) => setError(refusal(e));

  const submitEnter = (w: ReportDayWorker) => {
    // Typed hours are read in the viewer's number convention; text in the other one is refused at its field.
    const h = parseHours(hours);
    const ot = parseHours(overtime);
    if (status === 'present') {
      const hoursBad = h === null || h === 'bad';
      const overtimeBad = ot === 'bad';
      setBadField({ hours: hoursBad, overtime: overtimeBad });
      if (hoursBad || overtimeBad) return;
    }
    const row = status === 'present'
      ? { worker_id: w.workerId, status, hours: h as number, overtime_hours: ot as number | null, note: note.trim() || null }
      : { worker_id: w.workerId, status, note: note.trim() || null };
    m.enter.mutate({ workOrderId, workDate, rows: [row] }, {
      onSuccess: () => { toast(t('people.savedSecond', 'Second record saved'), 'success'); close(); },
      onError: fail,
    });
  };
  const submitDecide = (w: ReportDayWorker) => {
    if (stand === '') { setError(t('people.chooseRequired', 'Choose which figure stands.')); return; }
    if (reason.trim() === '') { setError(t('people.reasonRequired', 'Say why this figure stands.')); return; }
    m.decide.mutate({ workerId: w.workerId, workOrderId, workDate, stand, reason }, {
      onSuccess: () => { toast(t('people.decidedToast', 'Decision saved'), 'success'); close(); },
      onError: fail,
    });
  };

  const figureText = (f: { status: string; hours: number | null; overtimeHours: number | null } | null) =>
    f && f.status === 'present' ? t('people.hours', '{{hours}} h', { hours: formatNumberMax2(standingTotal(f)) }) : t('people.absent', 'Absent');
  const sourceText = (source: string): string =>
    source === 'roster_tick' ? t('people.source.roster_tick', 'Site report')
      : source === 'phone_check_in' ? t('people.source.phone_check_in', 'Clock-in')
      : t('people.source.manual_correction', 'Office correction');
  const decideWhy = (w: ReportDayWorker, mayDecide: boolean): string | null =>
    !mayDecide ? t('people.cannotDecideRole', 'Your role does not decide which hours stand.')
      : w.own ? t('people.cannotDecideOwn', 'This is your own working day. Someone else decides.')
      : w.mine ? t('people.cannotDecideMine', 'You recorded one of these figures. Someone else decides.')
      : !w.day ? t('people.cannotDecideNoDay', 'The site report figure for this day is not recorded yet.')
      : null;

  const data = q.data;
  const workers = data?.workers ?? [];
  const anyUndecided = workers.some((w) => w.undecided);
  // A day that needs a decision opens by itself; otherwise the table stays folded under its total.
  // Once open, it stays open after the decision is saved, so the manager sees which hours now stand.
  if (anyUndecided && !openedForDecision) setOpenedForDecision(true);
  const expanded = userOpen ?? (anyUndecided || openedForDecision);
  const totalHours = workers.reduce((sum, w) => (w.day && w.day.status === 'present' ? sum + standingTotal(w.day) : sum), 0);

  const columns: Column<ReportDayWorker>[] = data ? [
    { key: 'name', header: t('people.nameColumn', 'Name'), cell: (w) => <span data-testid={`dsr-people-row-${w.workerId}`}>{w.name}</span>, exportValue: (w) => w.name },
    {
      key: 'hours', header: t('people.hoursColumn', 'Hours'), kind: 'number',
      cell: (w) => w.day ? <span className="tabular-nums">{figureText(w.day)}</span> : <span className="text-muted-foreground">{t('people.noHours', 'No hours recorded')}</span>,
      exportValue: (w) => (w.day ? figureText(w.day) : ''),
    },
    { key: 'source', header: t('people.sourceColumn', 'Source'), cell: (w) => (w.day ? sourceText(w.day.source) : '—'), exportValue: (w) => (w.day ? sourceText(w.day.source) : '') },
    {
      key: 'second', header: t('people.secondColumn', 'Second record'),
      cell: (w) => {
        const why = w.undecided ? decideWhy(w, data.mayDecide) : null;
        if (!w.second && !w.undecided) return null;
        return (
          <div className="space-y-1">
            {w.second ? (
              <div className="text-muted-foreground">
                <span className="tabular-nums">{figureText(w.second)}</span>
                {w.second.note ? ` · ${w.second.note}` : ''}
                {w.second.standing ? ` · ${w.second.standing === 'second' ? t('people.decided.second', 'Second record stands') : t('people.decided.day', 'Site report figure stands')}${w.second.decisionReason ? ` (${w.second.decisionReason})` : ''}${w.second.decidedByName ? ` · ${w.second.decidedByName}` : ''}${w.second.decidedAt ? ` · ${formatDay(w.second.decidedAt)}` : ''}` : ''}
              </div>
            ) : null}
            {w.undecided ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-foreground" role="status">{t('people.needsDecision', 'The two records differ. Decide which hours stand.')}</span>
                <Button variant="primary" size="sm" disabled={why !== null} aria-describedby={why ? `why-${w.workerId}` : undefined} onClick={() => open({ kind: 'decide', worker: w })}>
                  {t('people.decide', 'Decide')}
                </Button>
                {why ? <span id={`why-${w.workerId}`} className="text-muted-foreground">{why}</span> : null}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'actions', header: <span className="sr-only">{t('people.rowActions', 'Actions')}</span>, label: t('people.rowActions', 'Actions'), kind: 'actions', hideable: false,
      cell: (w) => (data.mayEnter && !w.own && !(w.second?.decidedAt)) ? (
        <DropdownMenu>
          <DropdownMenuTrigger render={<LibButton variant="ghost" size="icon-sm" aria-label={t('people.rowMenu', { defaultValue: 'Actions for {{name}}', name: w.name })} />}>
            <EllipsisIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-40">
            <DropdownMenuItem onClick={() => open({ kind: 'enter', worker: w })}>{t('people.addSecond', 'Add second record')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null,
    },
  ] : [];

  return (
    <RecordSection
      title={t('people.byPerson', 'Hours by person')}
      data-testid="dsr-people-hours"
      subline={data && workers.length > 0 ? <span className="tabular-nums" data-testid="dsr-people-total">{t('people.total', { defaultValue: 'Total {{hours}} h, {{count}} people', hours: formatNumberMax2(totalHours), count: workers.length })}</span> : undefined}
      actions={data && workers.length > 0 ? (
        <Button variant="outline" size="sm" aria-expanded={expanded} onClick={() => setUserOpen(!expanded)}>
          {expanded ? t('people.hide', 'Hide') : t('people.show', 'Show')}
        </Button>
      ) : undefined}
    >
      {q.isError ? <ListState variant="error" section={t('people.byPerson', 'Hours by person')} onRetry={() => void q.refetch()} /> : null}
      {data ? (
        workers.length === 0 ? (
          <p className="text-muted-foreground">{t('people.empty', 'No one is rostered on this work order for this day. Roster a crew on the Crews page.')}</p>
        ) : expanded ? (
          <>
            <p className="mb-3 text-control text-muted-foreground">{t('people.intro', 'The standing figure is the one paid and costed. A second record is kept beside it as evidence.')}</p>
            <DataTable
              tableId="site-report-people-hours"
              embedded
              compactRows
              sortable={false}
              hiddenColumns={NO_HIDDEN_COLUMNS}
              accessibleName={t('people.byPerson', 'Hours by person')}
              rows={workers}
              rowKey={(w) => w.workerId}
              columns={columns}
            />
          </>
        ) : null
      ) : null}

      {dialog?.kind === 'enter' ? (
        <ConfirmDialog
          open title={t('people.addSecondFor', 'Second record for {{name}}', { name: dialog.worker.name })} confirmLabel={t('people.saveSecond', 'Save second record')}
          loading={m.enter.isPending} error={error} onCancel={close} onConfirm={() => submitEnter(dialog.worker)}
          description={(
            <div className="space-y-3">
              <SelectField label={t('people.field.status', 'Was this person present?')} fullWidth value={status} onChange={(v) => setStatus(v === 'absent' ? 'absent' : 'present')}
                options={[{ value: 'present', label: t('people.present', 'Present') }, { value: 'absent', label: t('people.absent', 'Absent') }]} />
              {status === 'present' ? (
                <div className="grid grid-cols-2 gap-3">
                  <NumberField label={t('people.field.hours', 'Hours')} required fullWidth value={hours} onChange={setHours} onBlur={() => setHours(hoursFieldText(hours))} error={badField.hours ? t('people.hoursRange', 'Enter hours from 0 to 24.') : undefined} />
                  <NumberField label={t('people.field.overtime', 'Overtime hours')} fullWidth value={overtime} onChange={setOvertime} onBlur={() => setOvertime(hoursFieldText(overtime))} error={badField.overtime ? t('people.hoursRange', 'Enter hours from 0 to 24.') : undefined} />
                </div>
              ) : null}
              <TextArea label={t('people.field.note', 'Note (optional)')} fullWidth rows={2} maxLength={500} value={note} onChange={setNote} />
            </div>
          )}
        />
      ) : null}

      {dialog?.kind === 'decide' ? (
        <ConfirmDialog
          open title={t('people.decideFor', 'Which hours stand for {{name}}', { name: dialog.worker.name })} confirmLabel={t('people.confirmDecide', 'Confirm')}
          loading={m.decide.isPending} error={error} onCancel={close} onConfirm={() => submitDecide(dialog.worker)}
          description={(
            <div className="space-y-3">
              <SelectField label={t('people.choose', 'Which figure stands (paid and costed). The other is kept as evidence.')} fullWidth value={stand}
                onChange={(v) => setStand(v === 'second' ? 'second' : v === 'day' ? 'day' : '')}
                placeholder={t('people.chooseFigure', 'Choose a figure')}
                options={[
                  { value: 'day', label: t('people.chooseDay', 'Site report: {{figure}}', { figure: figureText(dialog.worker.day) }) },
                  { value: 'second', label: t('people.chooseSecond', 'Second record: {{figure}}', { figure: figureText(dialog.worker.second) }) },
                ]} />
              <TextArea label={t('people.field.reason', 'Why this figure stands')} required fullWidth rows={2} maxLength={500} value={reason} onChange={setReason} />
            </div>
          )}
        />
      ) : null}
    </RecordSection>
  );
};

export default SiteReportPeopleHours;

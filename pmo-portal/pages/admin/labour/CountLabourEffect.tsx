import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button } from '@/src/components/blocks/ActionButton';
import { DateField } from '@/src/components/blocks/fields';
import { FormBar } from '@/src/components/blocks/form';
import { ListState } from '@/src/components/blocks/ListState';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useToast } from '@/src/components/blocks/Toast';
import { TwoLineCell } from '@/src/components/blocks/TwoLineCell';
import { VarianceCell } from '@/src/components/blocks/VarianceCell';
import { Breadcrumb } from '@/src/components/shell/Breadcrumb';
import { FigureBandPanel, ListFigureBand } from '@/src/components/templates/ListFigureBand';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import type { Column } from '@/src/components/templates/table';
import { countLabourAddress, readCountLabourView, useApplyLabourCount, useLabourCountReview, useLabourCountState } from '@/src/hooks/useLabourInProjectCost';
import { classifyMutationError, isNoReplyError } from '@/src/lib/classifyMutationError';
import type { LabourCountChange, LabourCountProject, LabourCountRecord } from '@/src/lib/db/labourInProjectCost';
import { sumDecimal } from '@/src/lib/exactDecimal';
import { formatDay, formatDecimalString, formatTableMoney } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import CountLabourSetting from './CountLabourSetting';

const isOver = (p: LabourCountProject) => Number(p.leftAfter) < 0;
/** An unknown change comes after every known one. */
const sizeOfChange = (p: LabourCountProject) => (p.labour === null ? -1 : Math.abs(Number(p.labour)));
const byUrgency = (a: LabourCountProject, b: LabourCountProject) => Number(isOver(b)) - Number(isOver(a)) || sizeOfChange(b) - sizeOfChange(a);
/** One unknown amount makes the total unknown. It is never left out of a sum. */
const total = (values: (string | null)[]) => (values.includes(null) ? null : sumDecimal(values, 2));
const signed = (amount: string | null, currency: string, code = false) => {
  const text = formatTableMoney(amount, currency, { code });
  return text !== null && Number(amount) > 0 ? `+${text}` : text;
};
/** A failed save is announced and brought into view: the button that sent it stands at the foot of a long page. */
const focusNotice = (notice: HTMLDivElement | null) => notice?.focus();
const Notice = ({ title, children, ...props }: React.ComponentProps<typeof StatusNotice>) => (
  <StatusNotice density="roomy" {...props}><p className="font-semibold">{title}</p>{children}</StatusNotice>
);

/**
 * The effect of counting labour in project cost, before anyone confirms. The same page starts, moves the date and stops.
 * The address holds what it shows (`readCountLabourView`). `canManage` is for Admin and Finance.
 */
export default function CountLabourEffect({ canManage }: { canManage: boolean }) {
  const { t } = useTranslation(['labourCost', 'workOrderPva']);
  const navigate = useNavigate();
  const { toast } = useToast();
  const [params] = useSearchParams();
  const view = readCountLabourView(params);
  const [dateChanged, setDateChanged] = useState(false);
  const state = useLabourCountState();
  const save = useApplyLabourCount();

  const stopping = view?.kind === 'stop';
  const counted = state.data?.state === 'counted';
  const change: LabourCountChange = {
    mode: stopping ? 'off' : counted ? 'move' : 'on',
    from: (stopping ? state.data?.from : view?.from) ?? '', moneyOff: view?.moneyOff ?? false,
  };
  const possible = canManage && (counted || (state.data?.state === 'off' && !stopping));
  // The figures stand still from the save until the person asks for new ones, so the page never changes under an error.
  const review = useLabourCountReview(change, possible && change.from !== '' && save.isIdle);

  const leave = () => navigate(countLabourAddress(null, params));
  const title = stopping ? t('counting.titleStop', 'Stop counting labour in project cost')
    : counted ? t('counting.titleMove', 'Change the start date of labour in project cost') : t('counting.title', 'Count labour in project cost');
  // The key on the last part keeps the way back visible on a phone.
  const crumbs = <Breadcrumb parts={[{ label: t('counting.labourCost', 'Labour cost'), onClick: leave }, { label: t('counting.projectCost', 'Project cost'), i18nKey: 'labourCost:counting.projectCost' }]} />;

  if (!canManage || (state.data && !possible)) {
    return <div className="space-y-4">{crumbs}<SettingsSection title={title} hideTitle><CountLabourSetting canManage={canManage} /></SettingsSection></div>;
  }

  const failed = state.isError ? state : review.isError ? review : null;
  const loading = !failed && (!state.data || (change.from !== '' && (review.isFetching || !review.data)));
  const figures = failed || loading ? undefined : review.data;
  const currency = figures?.currency ?? '';
  const rows = [...(figures?.projects ?? [])].sort(byUrgency);
  const own = rows.filter((p) => p.currency === currency);
  const changedCount = rows.filter((p) => Number(p.labour) !== 0).length;
  const over = rows.filter(isOver).length;
  const day = formatDay(change.from);
  const costAfter = formatTableMoney(total(own.map((p) => p.costAfter)), currency);
  const labour = signed(total(own.map((p) => p.labour)), currency);
  const unknown = t('counting.unknown', 'Unknown');
  const money = (amount: string | null, of: string) => formatTableMoney(amount, of, { code: of !== currency }) ?? <span className="text-muted-foreground">{unknown}</span>;

  const conflict = (save.error as { code?: unknown } | null)?.code === '40001';
  const sameDate = change.mode === 'move' && change.from === state.data?.from;
  const inactive = failed ? t('counting.why.failed', 'The figures could not be read')
    : loading ? t('counting.why.loading', 'The figures are being calculated')
      : !change.from ? t('counting.fromMissing', 'Choose a start date')
        : sameDate ? t('counting.fromSame', 'Choose a different start date')
          : conflict ? t('counting.why.changed', 'Calculate the figures again first') : undefined;
  const confirmLabel = stopping
    ? changedCount === 0 ? t('counting.stop', 'Stop counting') : t('counting.confirm.stop', { count: changedCount, defaultValue_one: 'Stop counting in {{count}} project', defaultValue_other: 'Stop counting in {{count}} projects' })
    : counted
      ? changedCount === 0 ? t('counting.confirm.moveNone', 'Change the date') : t('counting.confirm.move', { count: changedCount, defaultValue_one: 'Change the date in {{count}} project', defaultValue_other: 'Change the date in {{count}} projects' })
      : changedCount === 0 ? t('counting.title', 'Count labour in project cost') : t('counting.confirm.start', { count: changedCount, defaultValue_one: 'Count labour in {{count}} project', defaultValue_other: 'Count labour in {{count}} projects' });

  const confirm = () => {
    if (!figures) return;
    save.mutate({ ...change, fingerprint: figures.fingerprint, ...(isNoReplyError(save.error) ? { afterLostReply: true } : {}) }, {
      onSuccess: () => {
        toast(stopping ? t('counting.savedStopped', 'Labour is no longer counted in project cost') : t('counting.savedCounted', 'Labour is counted in project cost'), undefined, 'success');
        navigate(countLabourAddress(null, params), { replace: true });
      },
    });
  };
  const calculateAgain = () => { save.reset(); void state.refetch(); void review.refetch(); };

  const projectColumns: Column<LabourCountProject>[] = [
    { key: 'name', header: t('counting.projects.project', 'Project'), kind: 'primary', rowHeader: true, size: 240, primaryTitle: (p) => p.name, cell: (p) => <span className="inline-flex flex-wrap items-center gap-2"><span>{p.name}</span>
      {(p.archived || p.closed) && <StatusPill variant="neutral">{p.archived ? t('counting.archived', 'Archived') : t('counting.closed', 'Closed')}</StatusPill>}</span> },
    { key: 'now', header: t('counting.projects.now', 'Cost now'), kind: 'money', cell: (p) => money(p.costNow, p.currency) },
    { key: 'labour', header: t('counting.projects.labour', 'Labour'), kind: 'money', cell: (p) => signed(p.labour, p.currency, p.currency !== currency) ?? money(null, p.currency) },
    { key: 'after', header: t('counting.projects.after', 'Cost after'), kind: 'money', cell: (p) => <span className="font-semibold">{money(p.costAfter, p.currency)}</span> },
    { key: 'left', header: t('counting.projects.left', 'Budget left after'), kind: 'money', size: 150, cell: (p) => p.leftAfter === null && p.costAfter !== null && p.currency === currency
      ? <span className="text-muted-foreground">{t('counting.projects.noBudget', 'No budget')}</span>
      : <VarianceCell value={p.leftAfter === null ? null : Number(p.leftAfter)} className="px-0 data-negative:px-1.5">{money(p.leftAfter, p.currency)}</VarianceCell> },
    { key: 'unpriced', header: t('counting.projects.unpriced', 'Hours without a rate'), kind: 'number', cell: (p) => <span className={Number(p.unpricedHours) > 0 ? 'text-warning-foreground' : 'text-muted-foreground'}>
      {t('counting.projects.hours', { count: Number(p.unpricedHours), hours: formatDecimalString(p.unpricedHours, getNumberLocale(), 2), defaultValue_one: '{{hours}} hour', defaultValue_other: '{{hours}} hours' })}</span> },
  ];
  const recordColumns: Column<LabourCountRecord>[] = [
    { key: 'title', header: t('counting.check.record', 'Record'), kind: 'primary', rowHeader: true, size: 280, primaryTitle: (r) => r.title, cell: (r) => <TwoLineCell title={r.title} subtitle={[r.party,
      r.kind === 'purchase' ? t('counting.check.purchase', 'Purchase paid {{date}}', { date: formatDay(r.paidOn) }) : t('counting.check.claim', 'Claim paid {{date}}', { date: formatDay(r.paidOn) }),
      r.countedWithPurchase && t('workOrderPva:reason.countedWithPurchase', 'Counted with its purchase')].filter(Boolean).join(' · ')} /> },
    { key: 'project', header: t('counting.projects.project', 'Project'), kind: 'text', cell: (r) => r.projectName },
    { key: 'amount', header: t('counting.amount', 'Amount'), kind: 'money', cell: (r) => r.countedWithPurchase ? '—' : money(r.amount, currency) },
    { key: 'open', header: <span className="sr-only">{t('counting.check.open', 'Open')}</span>, kind: 'actions', size: 80, cell: (r) => <Link to={r.kind === 'purchase' ? `/procurement/${r.id}` : `/expenses/${r.id}`}
      aria-label={t('counting.check.openLabel', 'Open {{title}}', { title: r.title })} className="touch-target text-primary-text hover:underline">{t('counting.check.open', 'Open')}</Link> },
  ];
  const records = figures?.records;

  return <div className="space-y-4 pb-28 sm:pb-20" data-testid="count-labour-effect">
    {crumbs}
    <PageHeader headingLevel={2} className="mb-0" title={title} action={stopping ? undefined : <DateField label={t('counting.from', 'Count hours from')} required value={change.from} disabled={save.isPending}
      onChange={(from) => { setDateChanged(true); save.reset(); navigate(countLabourAddress({ kind: 'change', from }, params), { replace: true }); }} />} />
    <p role="status" className="sr-only" data-testid="count-labour-announcement">
      {dateChanged && figures ? t('counting.announce', 'Project cost after: {{after}}. Labour: {{change}}.', { after: costAfter ?? unknown, change: labour ?? unknown }) : ''}
    </p>

    {save.isError && (conflict
      ? <Notice ref={focusNotice} tabIndex={-1} role="alert" tone="warning" title={t('counting.changedTitle', 'Not saved. The figures changed')}>
        <p>{t('counting.changedDetail', 'Hours, rates or costs changed since this page showed them. Look again before you save.')}</p>
        <Button variant="outline" size="sm" className="mt-2 self-start" onClick={calculateAgain}>{t('counting.calculateAgain', 'Calculate again')}</Button>
      </Notice>
      : <Notice ref={focusNotice} tabIndex={-1} role="alert" tone="warning" title={isNoReplyError(save.error) ? t('counting.noReply', 'The save is not confirmed') : t('counting.notSaved', 'The setting is not saved')}>
        <p>{isNoReplyError(save.error) ? t('counting.connectionLost', 'The connection was lost. PMO does not know if it was saved. Save again to be sure.') : classifyMutationError(save.error).detail}</p>
        <Button variant="outline" size="sm" className="mt-2 self-start" onClick={confirm}>{t('counting.saveAgain', 'Save again')}</Button>
      </Notice>)}

    {failed ? <ListState variant="error" title={t('counting.effectError', 'The effect could not be calculated.')} retryLabel={t('counting.retry', 'Try again')} onRetry={() => void failed.refetch()} />
      : (loading || figures) && <>
        <FigureBandPanel><ListFigureBand phoneRows items={[
          { key: 'now', label: t('counting.now', 'Project cost now'), loading, keepWhenUnknown: true, value: formatTableMoney(total(own.map((p) => p.costNow)), currency),
            sub: t('counting.projectsIn', { count: own.length, currency, defaultValue_one: '{{count}} project in {{currency}}', defaultValue_other: '{{count}} projects in {{currency}}' }) },
          { key: 'labour', label: stopping ? t('counting.removed', 'Labour removed') : counted ? t('counting.changed', 'Change in labour') : t('counting.added', 'Labour added'),
            loading, keepWhenUnknown: true, value: labour, sub: t('counting.hoursTimesRate', 'Approved hours times rate') },
          { key: 'after', label: t('counting.after', 'Project cost after'), loading, keepWhenUnknown: true, value: costAfter,
            sub: over === 0 ? t('counting.overNone', 'No project over budget')
              : <span className="text-warning-foreground">{t('counting.over', { count: over, defaultValue_one: '{{count}} project over budget', defaultValue_other: '{{count}} projects over budget' })}</span> },
        ]} /></FigureBandPanel>

        {figures && changedCount === 0 && rows.every((p) => p.labour !== null) && <ReasonLine>{t('counting.noPricedHours', 'No hours with a price since {{date}}', { date: day })}</ReasonLine>}
        {rows.some((p) => Number(p.labour) > 0) && <Notice tone="warning" title={t('counting.lessLeft', 'Less budget is left')}>
          <p>{t('counting.lessLeftDetail', 'The next purchase may need a higher approver.')}</p>
        </Notice>}
        {change.moneyOff && <Notice tone="warning" title={t('counting.moneyOffToo', 'Cost in money is turned off too')}>
          <p>{t('counting.moneyOffTooDetail', 'Approved hours then show as hours only.')}</p>
        </Notice>}

        {!stopping && <RecordSection title={t('counting.check.title', 'Check: maybe the same salaries')} flush={Boolean(records?.count)}
          badge={records && records.count > 0 && <span className="text-control text-muted-foreground">{t('counting.check.count', { count: records.count, total: money(records.total, currency), defaultValue_one: '{{count}} record, {{total}}', defaultValue_other: '{{count}} records, {{total}}' })}</span>}>
          {!records ? <ListState variant="loading" rows={3} />
            : records.count === 0 ? <p className="text-control">{t('counting.check.none', 'No paid purchases or claims in Labor since {{date}}.', { date: day })}</p>
              : <>
                <p className="px-4 pb-3 text-control">{t('counting.check.detail', 'These records are already paid in the category Labor since {{date}}. If the same people also enter hours, their cost counts twice.', { date: day })}</p>
                <AutoPagedDataTable<LabourCountRecord> embedded cardValuesEnd sortable={false} pageKey="count-records" accessibleName={t('counting.check.title', 'Check: maybe the same salaries')}
                  rows={records.rows} rowKey={(r) => `${r.kind}:${r.id}`} columns={recordColumns} />
                {records.count > records.rows.length && <p className="px-4 py-3 text-control text-muted-foreground">{t('counting.check.partial', 'The list shows the first {{shown}} of {{count}} records.', { shown: records.rows.length, count: records.count })}</p>}
              </>}
        </RecordSection>}

        {(loading || rows.length > 0) && <RecordSection flush title={t('counting.projects.title', 'Effect on each project')}>
          <AutoPagedDataTable<LabourCountProject> embedded cardValuesEnd sortable={false} pageKey="count-projects" accessibleName={t('counting.projects.title', 'Effect on each project')}
            state={loading ? 'loading' : undefined} rows={rows} rowKey={(p) => p.id} columns={projectColumns} />
        </RecordSection>}
      </>}

    <FormBar submitLabel={confirmLabel} onSubmit={confirm} onCancel={leave} loading={save.isPending} disabled={inactive !== undefined}
      reason={inactive ?? (stopping ? undefined : t('counting.why.nothingYet', 'Nothing has changed yet'))} />
  </div>;
}

import { Fragment } from 'react';
import type { TFunction } from 'i18next';
import { Link } from 'react-router';
import { INTERNAL_STATUSES } from '@/src/lib/db/projectTransitions';
import { ProgressBar, TaxBasisLabel, type ProgressTone } from '@/src/components/blocks/figures';
import { CompanyNameLink } from '@/src/components/blocks/CompanyNameLink';
import { withCurrencyColumn } from '@/src/components/export/withCurrencyColumn';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { RecordTransitionName } from '@/src/components/blocks/RecordTransitionName';
import { formatCurrency } from '@/src/lib/format';
import { deriveCollectionActual, formatExactMoney, projectBudgetUsedPercent } from '@/src/lib/projectFinances';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { useProjectsDeliverySummary } from '@/src/hooks/useProjectsDelivery';
import type { useProjectsMoneyCollection } from '@/src/hooks/useProjectsMoneyCollection';
import { projectIconColor } from '../../components/projects';
import { ProjectStatusCell } from './ProjectStatusCell';
import { projectManagerLabel } from '@/src/lib/projects/projectManagerLabel';

import { type Column } from '@/src/components/templates/table';
interface ProjectTableColumnInputs {
  filtered: ProjectWithRefs[];
  healthPending?: boolean;
  availability?: Record<string, { hasBudget: boolean; hasBudgetUsed: boolean; hasDelivery: boolean; hasActual: boolean; restricted: boolean }>;
  deliverySummary: ReturnType<typeof useProjectsDeliverySummary>['data'];
  deliveryPending: boolean;
  deliveryError: boolean;
  projectMoney: ReturnType<typeof useProjectsMoneyCollection>['data'];
  moneyPending: boolean;
  moneyError: boolean;
  canViewMoney: boolean;
  /** The signed-in user; a PM column that is only ever the viewer carries nothing and is dropped. */
  viewerId?: string | null;
  isAtRiskActual: (project: ProjectWithRefs) => boolean;
  /** Spending past the Active budget (the row's Budget used above 100%). */
  isOverBudget?: (project: ProjectWithRefs) => boolean;
  /** Whole days past the end date, or null (the record header's late rule). */
  lateDays?: (project: ProjectWithRefs) => number | null;
  onOpen: (project: ProjectWithRefs) => void;
  onPrefetch?: (id: string) => void;
  t: TFunction;
}

/** Two rupiah columns take the width at 1440, so the bars stay short and the percentages stay whole. */
const SHORT_BAR = 'min-w-0 [&_[data-slot=progress]]:min-w-7';

export function projectTableColumns({ filtered, availability, healthPending = false, deliverySummary, deliveryPending, deliveryError, projectMoney,
  moneyPending, moneyError, canViewMoney, isAtRiskActual, isOverBudget = () => false, lateDays = () => null,
  viewerId, onOpen, onPrefetch, t }: ProjectTableColumnInputs) {
  // An internal project has no customer contract: its Contract cell is absent (—), never a figure.
  /** #3708: a value a second person has not confirmed yet. */
  const awaitingLabel = t('projects:columns.valueAwaiting', 'Awaiting confirmation');
  const contractAbsent = (p: ProjectWithRefs) => INTERNAL_STATUSES.includes(p.status as string) || p.contract_value == null;
  // A failed money read, or one that never ran, still drops the column: the hidden-figures line says why.
  const budgetRead = !moneyError && projectMoney !== undefined;
  // #2060: the table renders the SAME Actual the Cards view does, from the same collection read.
  const actualPosition = (project: ProjectWithRefs) => deriveCollectionActual({
    projectCurrency: project.currency,
    money: projectMoney?.[project.id],
    moneyPending,
    moneyError,
  });
  // The Actual column drops itself when no row has a figure. Say why once, on the page's hidden-figures
  // line, instead of a sentence about a column that is not there. A role whose money read never runs
  // (no data, no error) has nothing to set up, so it gets no line.
  const actualHidden = !moneyPending && (moneyError || projectMoney !== undefined) && filtered.length > 0
    && filtered.every((project) => {
      const fact = availability?.[project.id];
      if (typeof fact?.hasActual === 'boolean') return !fact.hasActual && !fact.restricted;
      const position = actualPosition(project);
      return !position.text && !position.restricted;
    });
  const actualHiddenReason = !actualHidden ? null : moneyError
    ? t('projects:coverage.hiddenReadError', 'spending could not be read')
    : t('projects:coverage.hiddenNotLinked', 'spending is not linked');
  // One tax basis across the visible contracts is said once, in the note above the table; a mix keeps it on each figure.
  const bases = [...new Set(filtered.map((p) => p.tax_treatment).filter((x): x is NonNullable<typeof x> => x === 'inclusive' || x === 'exclusive'))];
  const sharedBasis = bases.length === 1
    ? bases[0] === 'inclusive' ? t('tax.basis.inclusive', 'incl. PPN') : t('tax.basis.exclusive', 'excl. PPN')
    : null;
  // The money-view-gated Contract column (see `canViewMoney`). A typed const — not an inline
  // conditional spread — so the surrounding array literal keeps its contextual `Column` typing.
  const contractColumn: Column<ProjectWithRefs> | null = canViewMoney ? {
    key: 'contract',
    // Short on purpose: with the basis inside, the Indonesian heading took 235 px and cut the last column at 1440.
    header: t('projects.columns.contract', 'Contract'),
    kind: 'money',
    size: 162,
    minSize: 132,
    maxSize: 320,
    align: 'num',
    sortValue: (p) => (contractAbsent(p) ? null : Number(p.contract_value)),
    exportValue: (p) => (contractAbsent(p) ? '' : p.contract_value),
    // FR-L10N-020: each row is one project, so the currency is that project's own (0187's
    // per-record column) — an org default would be wrong the moment two currencies coexist.
    // OD-TAX-1 §2: a contract figure carries its basis wherever it is rendered. A list is the
    // surface where two projects on OPPOSITE bases sit one row apart — a column of bare numbers
    // there reads as comparable when it is not.
    // Keep the visible basis concise; the record's full stored qualifier remains available to AT.
    cell: (p) => {
      if (contractAbsent(p)) return '—';
      const detailsId = `contract-tax-details-${p.id}`;
      return (
        <div className="flex min-w-0 flex-col items-end gap-0.5" aria-describedby={detailsId}>
          <span>{formatCurrency(p.contract_value, p.currency)}</span>
          {p.contract_value_awaiting && <span className="text-xs text-warning-foreground">{awaitingLabel}</span>}
          {!sharedBasis && (
            <TaxBasisLabel
              treatment={p.tax_treatment}
              showDetails={false}
              className="block max-w-full whitespace-normal break-words leading-tight"
            />
          )}
          <span id={detailsId} className="sr-only">
            <TaxBasisLabel
              treatment={p.tax_treatment}
              taxRate={p.tax_rate}
              taxBaseNumerator={p.tax_base_numerator}
              taxBaseDenominator={p.tax_base_denominator}
              className="block max-w-full whitespace-normal break-words"
              testId={`contract-tax-label-${p.id}`}
            />
          </span>
        </div>
      );
    },
  } : null;
  const contractBasisNote = contractColumn && sharedBasis
    ? t('projects:contractBasisNote', 'Contract {{basis}}', { basis: sharedBasis })
    : null;
  const actualProjection = (p: ProjectWithRefs) => {
    const position = actualPosition(p);
    // Restricted rows have a distinct row-level cause, so the export keeps the plain-language tag.
    if (position.amount === null) return position.restricted ? { text: t('projects:actual.restrictedTag', 'Restricted excluded') } : { text: '', exportText: '' };
    const exact = formatExactMoney(position.amount, position.currency, getNumberLocale());
    return { text: position.text ?? '', exportText: exact ? `${exact} ${position.currency}` : '' };
  };
  const budgetExport = (p: ProjectWithRefs): string | number => {
    const money = projectMoney?.[p.id];
    const activeBudget = money?.hasActiveBudget && money.activeBudgetAmount != null ? Number(money.activeBudgetAmount) : null;
    if (moneyPending || moneyError || !money) return '';
    if (!money.hasActiveBudget || activeBudget == null) {
      return t('uxs02.noActiveBudget', 'No active budget');
    }
    if (activeBudget === 0) {
      const reason = t('uxs02.zeroActiveBudget', '{{budget}} Active budget; usage unavailable', { budget: formatCurrency(activeBudget, money.activeBudgetCurrency ?? p.currency) });
      return reason;
    }
    if (money.budgetPosition?.budgetCurrency !== p.currency || money.budgetPosition?.currency !== p.currency) {
      return t('uxs02.currencyMismatch', 'Budget currency differs from Actual');
    }
    const percent = projectBudgetUsedPercent(money.budgetPosition, p.currency);
    return percent ?? '';
  };
  // The amounts behind a budget-used share, on hover: the table cell and the phone card say the same.
  const budgetTitle = (p: ProjectWithRefs) => {
    const reading = projectMoney![p.id]!.budgetPosition!;
    const amounts = t('projects:budgetConsumption', '{{used}} of {{budget}} Active budget before tax', {
      used: formatExactMoney(reading.spent, reading.currency ?? p.currency, getNumberLocale(), { wholeUnits: true }),
      budget: formatExactMoney(reading.activeBudgetAmount, reading.budgetCurrency ?? p.currency, getNumberLocale(), { wholeUnits: true }),
    });
    return `${amounts} · ${t('projects:budgetUsedHelp', 'Spent as a share of budget, before tax')}`;
  };
  const columns: Column<ProjectWithRefs>[] = [
    {
      key: 'project',
      label: t('projects.columns.project', 'Project'),
      header: t('projects.columns.project', 'Project'),
      kind: 'primary',
      size: 340,
      minSize: 200,
      maxSize: 640,
      sortValue: (p) => projectDisplayName(p),
      exportValue: (p) => p.name,
      primaryTitle: (p) => p.name,
      secondaryCell: (p) => {
        const ids = [p.pmo_project_number, p.code].filter(Boolean).join(' · ');
        const idPieces = [{ key: 'pmo', value: p.pmo_project_number }, { key: 'code', value: p.code }]
          .filter((piece): piece is { key: string; value: string } => Boolean(piece.value));
        const clientName = p.client ? companyDisplayName(p.client) : null;
        const endClientName = p.end_client ? companyDisplayName(p.end_client) : null;
        const metadata = [clientName, ids, endClientName].filter(Boolean).join(' · ');
        return (
          // A separator never ends a line: each "·" travels with the clause after it (nowrap to the clause's first word).
          <span className="block min-w-0" title={metadata} onClick={(event) => event.stopPropagation()}>
            {(clientName || endClientName) && <span className="line-clamp-1">
              {clientName && <span className="min-w-0"><CompanyNameLink companyId={p.client_id} name={clientName} className="inline" /></span>}
              {endClientName && <span className="min-w-0 text-muted-foreground">{clientName && <span aria-hidden> ·{'\u00a0'}</span>}{endClientName}</span>}
            </span>}
            {/* Each id is its own piece on its own line, so a code is never cut in the middle. */}
            {idPieces.length > 0 && <span className="line-clamp-1">
              {idPieces.map((piece, index) => (
                <Fragment key={piece.key}>
                  {index > 0 && <span aria-hidden> ·{'\u00a0'}</span>}
                  {piece.key === 'pmo' && <span className="sr-only">{t('projects.identifiers.pmo', 'PMO Project Number')}: </span>}
                  <span className="record-id" title={piece.value}>{piece.value}</span>
                </Fragment>
              ))}
            </span>}
          </span>
        );
      },
      // The tile sits beside the name and its second line, not above the second line.
      lead: (p) => (
        <span
          aria-hidden
          className="grid size-7 shrink-0 place-items-center rounded-md text-sm font-bold text-white"
          style={{ background: projectIconColor() }}
        >
          {(projectDisplayName(p).trim().charAt(0) || '•').toUpperCase()}
        </span>
      ),
      cell: (p) => {
        return (
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <RecordTransitionName record={`/projects/${p.id}`}><Link
                to={`/projects/${p.id}`}
                data-list-return-focus={`projects:${p.id}`}
                onPointerEnter={() => onPrefetch?.(p.id)}
                onFocus={() => onPrefetch?.(p.id)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (
                    e.defaultPrevented
                    || e.button !== 0
                    || e.metaKey
                    || e.ctrlKey
                    || e.shiftKey
                    || e.altKey
                  ) return;
                  e.preventDefault();
                  onOpen(p);
                }}
                className="line-clamp-1 min-w-0 flex-1 break-words text-left font-semibold hover:text-primary-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                title={p.name}
                aria-describedby={projectDisplayName(p) !== p.name ? `project-legal-${p.id}` : undefined}
              >
                {projectDisplayName(p)}
              </Link></RecordTransitionName>
              {projectDisplayName(p) !== p.name && <span id={`project-legal-${p.id}`} className="sr-only">{p.name}</span>}
            </div>
          </div>
        );
      },
    },
    {
      key: 'pm',
      label: t('projects.columns.pm', 'PM'),
      header: t('projects.columns.pm', 'PM'),
      kind: 'meta',
      sortable: true,
      size: 120,
      minSize: 112,
      maxSize: 320,
      // FR-PRJUX-004/005: an assigned blank-name profile exports its readable fallback,
      // and is never exported as "unassigned".
      exportValue: (p) =>
        projectManagerLabel({
          managerId: p.project_manager_id,
          fullName: p.pm?.full_name,
          unassignedLabel: t('projects.unassigned', 'Unassigned'),
          unnamedUserLabel: t('projects.unnamedUser', 'Unnamed user'),
        }),
      cell: (p) => {
        const label = p.project_manager_id == null
          ? t('projects.unassigned', 'Unassigned')
          : projectManagerLabel({
            managerId: p.project_manager_id,
            fullName: p.pm?.full_name,
            unassignedLabel: t('projects.unassigned', 'Unassigned'),
            unnamedUserLabel: t('projects.unnamedUser', 'Unnamed user'),
          });
        return <span className={p.project_manager_id == null ? 'text-muted-foreground' : undefined}>{label}</span>;
      },
    },
    {
      key: 'status',
      label: t('projects.columns.status', 'Status'),
      header: t('projects.columns.status', 'Status'),
      kind: 'status',
      sortable: true,
      size: 180,
      minSize: 160,
      maxSize: 320,
      exportValue: (p) => String(p.status),
      // ONE status mark per row (#design-1115): the lifecycle pill, coloured by the row's exception —
      // red over budget, amber at risk — and named in the pill; lateness is a plain line beneath it.
      cell: (p) => (
        <ProjectStatusCell
          state={p.status as string}
          healthPending={healthPending}
          exception={isOverBudget(p) ? 'overBudget' : isAtRiskActual(p) ? 'atRisk' : null}
          lateDays={lateDays(p)}
        />
      ),
    },
    // Contract figure is money-view-gated (see `canViewMoney`): roles without the shared
    // money-view permission get no Contract column — and, since `withCurrencyColumn` only
    // inserts next to this key, neither the export's Contract column nor its per-row Currency
    // column. Gating the column covers the desktop table AND the phone card reflow (the
    // DataTable renders both branches from this one array).
    ...(contractColumn ? [contractColumn] : []),
    {
      key: 'actual',
      // The same name the Budget tab and the record's budget card use for this figure.
      label: t('projects:columns.spent', 'Spent'),
      header: t('projects:columns.spent', 'Spent'),
      kind: 'money',
      size: 120,
      minSize: 112,
      maxSize: 320,
      align: 'num',
      sortValue: (p) => actualPosition(p).amount,
      exportValue: (p) => {
        const { text, exportText } = actualProjection(p);
        return exportText ?? text;
      },
      // RF-008 / S-02: canonical ERP-mapped Actual, never the legacy stored project.spent value.
      // #2060: the figure is the collection read's own verdict (deriveCollectionActual), the same
      // one the Cards view renders; where it is withheld the cell says so — the em dash — instead
      // of a blank that reads as broken data. The table caveat carries the reason, once.
      cell: (p) => {
        if (moneyPending) return <span aria-label={t('common:ui.listState.loading', 'Loading…')} className="text-sm text-muted-foreground">…</span>;
        const position = actualPosition(p);
        if (position.text) return <span className="text-muted-foreground">{position.text}</span>;
        // Restricted rows have a distinct row-level cause, so the tag names it and the numeric slot is omitted.
        if (position.restricted) return <span className="text-muted-foreground text-sm">{t('projects:actual.restrictedTag', 'Restricted excluded')}</span>;
        return '—';
      },
    },
    {
      key: 'progress',
      label: t('projects.columns.progress', 'Progress'),
      header: t('projects.columns.progress', 'Progress'),
      keepWhenBlank: true,
      kind: 'percent',
      size: 132,
      minSize: 96,
      maxSize: 160,
      sortValue: (p) => (deliveryError || deliveryPending ? null : deliverySummary?.[p.id]?.deliveryPct ?? null),
      exportValue: (p) => deliveryError || deliveryPending || deliverySummary?.[p.id]?.deliveryPct == null ? '' : Math.round(deliverySummary[p.id].deliveryPct!),
      cell: (p) => {
        // I7: defer while delivery summary is loading to prevent flash of false empty state.
        // A failed read keeps the column (an element, not the bare marker) so it is not read as "no phases".
        if (deliveryError) return <span className="text-muted-foreground">—</span>;
        if (deliveryPending) {
          return <span aria-label={t('common:ui.listState.loading', 'Loading…')} className="text-sm text-muted-foreground">…</span>;
        }
        const summary = deliverySummary?.[p.id];
        if (summary?.deliveryPct == null) {
          const noPhases = t('projects.noPhasesYet', 'No phases yet');
          return <span role="img" aria-label={noPhases} title={noPhases} className="text-muted-foreground">—</span>;
        }
        const roundedDelivery = Math.round(summary.deliveryPct);
        return (
          <div className="flex flex-col gap-0.5">
            <ProgressBar value={roundedDelivery} showValue compact className={SHORT_BAR} tone={roundedDelivery >= 100 ? 'success' : 'primary'} aria-label={t('projects.card.deliveryPercent', 'Delivery {{percent}}%', { percent: roundedDelivery })} />
          </div>
        );
      },
    },
    {
      key: 'budget-used',
      label: t('projects:columns.budgetUsedShare', 'Budget used'),
      sortValue: (p) => {
        const value = budgetExport(p);
        return typeof value === 'number' ? value : null;
      },
      exportValue: budgetExport,
      // The header names the denominator: a share of budget, not of the Contract beside it.
      keepWhenBlank: budgetRead,
      header: <span tabIndex={0} className="whitespace-nowrap" title={t('projects:budgetUsedHelp', 'Spent as a share of budget, before tax')}>{t('projects:columns.budgetUsedShare', 'Budget used')}</span>,
      kind: 'percent',
      size: 176,
      minSize: 96,
      maxSize: 320,
      cell: (p) => {
        if (moneyPending) return <span aria-label={t('common:ui.listState.loading', 'Loading…')} className="text-sm text-muted-foreground">…</span>;
        const percent = budgetExport(p);
        // Absent is one mark in every column: the dash, with its reason for assistive tech and on hover.
        if (typeof percent === 'string') {
          return percent
            ? <span role="img" aria-label={percent} title={percent} className="text-muted-foreground">—</span>
            : '—';
        }
        const atRisk = isAtRiskActual(p);
        return (
          <div title={budgetTitle(p)}>

            <ProgressBar value={percent} showValue compact className={SHORT_BAR} tone={atRisk ? 'destructive' : percent >= 70 ? 'warning' : undefined} aria-label={t('uxs02.budgetUsed', '{{percent}}% of Active budget before tax', { percent })} />
          </div>
        );
      },
    },
  ];
  // #3710: the columns depend on the role only, never on whether figures have arrived, so nothing moves when they do.
  // Budget used needs the money read, which runs for the same roles as the Contract column.
  const visibleColumns = columns.filter((column) => column.key !== 'budget-used' || canViewMoney);

  // AC-L10N-052: the download carries each row's own ISO code beside contract (export-only).
  // Money-view-gated roles have no `contract` column at all, so this inserts no Currency column
  // either — their export carries neither the contract figure nor its currency qualifier.
  const exportColumns = withCurrencyColumn(visibleColumns.map((column) => column.key === 'budget-used'
    ? { ...column, header: t('projects.columns.budgetUsed', 'Budget used') }
    : column.key === 'contract' && sharedBasis
      ? { ...column, header: t('projects:columns.contractWithBasis', 'Contract ({{basis}})', { basis: sharedBasis }) }
      : column), 'contract', (r) => r.currency);
  const pmIsViewer = viewerId != null && filtered.length > 0 && filtered.every((p) => p.project_manager_id === viewerId);
  const pmOf = (p: ProjectWithRefs) => projectManagerLabel({
    managerId: p.project_manager_id,
    fullName: p.pm?.full_name,
    unassignedLabel: t('projects.unassigned', 'Unassigned'),
    unnamedUserLabel: t('projects.unnamedUser', 'Unnamed user'),
  });
  const onlyManagerId = filtered.length > 1 && filtered[0].project_manager_id != null && filtered.every((p) => p.project_manager_id === filtered[0].project_manager_id)
    ? filtered[0].project_manager_id : null;
  const sharedManager = !pmIsViewer && onlyManagerId != null ? pmOf(filtered[0]) : null;
  const keptColumns = pmIsViewer || sharedManager ? visibleColumns.filter((column) => column.key !== 'pm') : visibleColumns;
  // The project name takes the spare width: its preferred size is what the 1440 content track
  // (1068px of columns: the 1108px the table measures at 1440 minus the 40px row menu, measured on the built app) leaves after the other columns, never below its minimum.
  // The status column keeps room for two lines while leaving the row menu inside the 1440 card.
  const squeezed: Record<string, number> = keptColumns.some((column) => column.key === 'pm') ? { pm: 112, contract: 154, progress: 126 } : {};
  const sized = keptColumns.map((column) => squeezed[column.key] ? { ...column, size: squeezed[column.key] } : column);
  const otherWidth = sized.filter((column) => column.key !== 'project').reduce((sum, column) => sum + (column.size ?? 0), 0);
  const tableColumns = sized.map((column) => column.key === 'project'
    ? { ...column, size: Math.max(column.minSize ?? 200, Math.min(column.maxSize ?? 640, 1068 - otherWidth)) }
    : column);

  // Absence is one mark (—) in every column, explained once beneath the table with the reasons present.
  const shown = (key: string) => keptColumns.some((column) => column.key === key);
  const reasons: string[] = [];
  // Contract and Spent leave the table when every row is blank, so their reason needs a row with a figure.
  // Progress and Budget used always stay, so one dash is enough.
  const mixed = (absent: (p: ProjectWithRefs) => boolean) => filtered.some(absent) && filtered.some((p) => !absent(p));
  if (shown('contract') && mixed(contractAbsent)) reasons.push(t('projects:absence.internal', 'internal project'));
  if (shown('actual') && !moneyPending && !moneyError && mixed((p) => { const fact = availability?.[p.id]; if (typeof fact?.hasActual === 'boolean') return !fact.hasActual && !fact.restricted; const position = actualPosition(p); return !position.text && !position.restricted; })) {
    reasons.push(t('projects:absence.noSpending', 'no spending linked'));
  }
  if (shown('progress') && !deliveryPending && !deliveryError && filtered.some((p) => !(availability?.[p.id]?.hasDelivery ?? (deliverySummary?.[p.id]?.deliveryPct != null)))) {
    reasons.push(t('projects:absence.noPhases', 'no phases'));
  }
  if (shown('budget-used') && !moneyPending && budgetRead && filtered.some((p) => !(availability?.[p.id]?.hasBudgetUsed ?? (typeof budgetExport(p) !== 'string')))) {
    reasons.push(t('projects:absence.noBudget', 'no budget'));
  }
  const reasonWords = reasons.length > 1
    ? t('projects:absence.either', '{{first}} or {{last}}', { first: reasons.slice(0, -1).join(', '), last: reasons[reasons.length - 1] })
    : reasons[0];
  const absenceNote = reasonWords ? t('projects:absence.note', '— means {{reasons}}', { reasons: reasonWords }) : null;

  // Phone cards: name; client · reference; status and progress; money. No repeated field labels.
  const cellOf = (key: string, p: ProjectWithRefs) => visibleColumns.find((column) => column.key === key)?.cell(p);
  const mobileCardTitle = (p: ProjectWithRefs) => {
    const ids = [p.pmo_project_number, p.code].filter(Boolean).join(' · ');
    return (
      <div className="min-w-0">
        {cellOf('project', p)}
        {(p.client || ids || p.end_client) && (
          <div className="mt-1 flex min-w-0 flex-wrap gap-x-3 break-words text-sm font-normal text-muted-foreground" onClick={(event) => event.stopPropagation()}>
            {p.client && <CompanyNameLink companyId={p.client_id} name={companyDisplayName(p.client)} className="inline font-normal text-muted-foreground" />}
            {ids && <span className="record-id whitespace-normal wrap-anywhere overflow-visible text-clip" title={ids}>{ids}</span>}
            {p.end_client && <span>{companyDisplayName(p.end_client)}</span>}
          </div>
        )}
      </div>
    );
  };
  const mobileCardDetails = (p: ProjectWithRefs) => {
    const deliveryPct = visibleColumns.some((column) => column.key === 'progress') && !deliveryPending && !deliveryError ? deliverySummary?.[p.id]?.deliveryPct : null;
    const progress = deliveryPct == null ? null : Math.round(deliveryPct);
    const actual = visibleColumns.some((column) => column.key === 'actual') ? actualPosition(p).text : null;
    const used = visibleColumns.some((column) => column.key === 'budget-used') && !moneyPending ? budgetExport(p) : null;
    const budgetUsed = typeof used === 'number' ? used : null;
    // Phone: each percentage names what it is a share of, and the bars share one fixed width so the figures sit in one column.
    const share = (value: number, label: string, tone: ProgressTone | undefined, aria: string, title?: string) => (
      <span className="flex items-center gap-2" title={title}>
        <ProgressBar value={value} tone={tone} widthless className="w-16 shrink-0" aria-label={aria} />
        <span className="whitespace-nowrap tabular-nums text-control">{label}</span>
      </span>
    );
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        {!pmIsViewer && !sharedManager && <div>{t('projects.columns.pm', 'PM')}: {pmOf(p)}</div>}
        <div>{cellOf('status', p)}</div>
        {(progress !== null || budgetUsed !== null || deliveryPending || moneyPending) && (
          <div className="flex flex-col gap-1">
            {progress !== null && share(progress, t('projects:card.progressShare', '{{percent}}% done', { percent: progress }), progress >= 100 ? 'success' : 'primary', t('projects.card.deliveryPercent', 'Delivery {{percent}}%', { percent: progress }))}
            {deliveryPending && <span aria-label={t('common:ui.listState.loading', 'Loading…')} className="text-control text-muted-foreground">…</span>}
            {budgetUsed !== null && share(budgetUsed, t('projects:card.budgetShare', '{{percent}}% of budget', { percent: budgetUsed }), isAtRiskActual(p) ? 'destructive' : budgetUsed >= 70 ? 'warning' : undefined, t('uxs02.budgetUsed', '{{percent}}% of Active budget before tax', { percent: budgetUsed }), budgetTitle(p))}
            {moneyPending && <span aria-label={t('common:ui.listState.loading', 'Loading…')} className="text-control text-muted-foreground">…</span>}
          </div>
        )}
        {canViewMoney && (
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="whitespace-nowrap tabular-nums">{contractAbsent(p) ? '—' : t('projects:card.contractInline', '{{amount}} contract', { amount: formatCurrency(p.contract_value, p.currency) })}</span>
            {p.contract_value_awaiting && <span className="text-warning-foreground">{awaitingLabel}</span>}
            {!contractAbsent(p) && !contractBasisNote && <TaxBasisLabel treatment={p.tax_treatment} showDetails={false} className="leading-tight" />}
            {actual && <span className="whitespace-nowrap tabular-nums text-muted-foreground">{t('projects:card.spentInline', '{{amount}} spent', { amount: actual })}</span>}
            {moneyPending && <span aria-label={t('common:ui.listState.loading', 'Loading…')} className="text-muted-foreground">…</span>}
          </div>
        )}
      </div>
    );
  };
  return { visibleColumns, tableColumns, exportColumns, actualHiddenReason, absenceNote, contractBasisNote, sharedManager, mobileCardTitle, mobileCardDetails };

}

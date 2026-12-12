import React, { useMemo, useState } from 'react';
import { FigureHiddenLine, FigureScope, useFigureReport, type HiddenFigure } from '@/src/components/blocks/figures';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListState } from '@/src/components/blocks/ListState';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';
import { AWARD_TYPES, BIDDING_ENTITIES, classificationValueOptions } from '@/src/lib/projectClassification';
import { FigureContent } from '@/src/components/blocks/figures';
import type { PipelineProject } from '@/src/lib/db/dashboard';
import { SalesKanbanBoardTaxBasisContext } from '../components/salesKanbanBoardTaxBasis';
import { PipelineFunnel } from './sales-pipeline/PipelineFunnel';
import { canSummarizeExclusiveTaxBasis } from '../components/salesPipeline';
import {
  DealPreview, DealResults, NeedsAttentionCard, NewProjectButton, PhoneFigures, PhoneStageSelect, SalesExport,
} from './sales/SalesParts';
import { useSalesModel } from './sales/useSalesModel';
import { useOpenParam } from '@/src/hooks/useOpenParam';
import { pipelineFigures, type FigureLines } from './sales/salesLogic';

import { cycleSort, useColumnVisibility, type SortState } from '@/src/components/templates/table';
/** One headline figure: the first line is the figure (short, exact on hover); other currencies sit under it. */
export const FigureLinesView: React.FC<{ figures: FigureLines; testId?: string }> = ({ figures, testId }) => (
  <span data-testid={testId} className="inline-flex flex-col">
    {figures.lines.map((line, i) => (
      <span key={line} className={i === 0 ? undefined : 'text-control font-normal text-muted-foreground'}>
        <FigureContent value={line} exactValue={figures.exact[i] ?? undefined} />
      </span>
    ))}
  </span>
);

const PipelineFigures: React.FC<{ figures: ReturnType<typeof pipelineFigures>; openCount: number; unavailable: string; t: ReturnType<typeof useSalesModel>['t'] }> = ({ figures, openCount, unavailable, t }) => {
  const hidden: HiddenFigure[] = figures.weighted === null
    ? [{ label: t('sales:options.weightedForecast', 'Weighted forecast'), reason: unavailable }]
    : [];
  if (figures.open === null) hidden.push({ label: t('sales:options.openValue', 'Open value'), reason: unavailable });
  useFigureReport(hidden);
  return (
    <dl className="grid min-w-0 grid-cols-2 gap-4">
      {figures.weighted !== null && (
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-control font-medium text-muted-foreground">{t('sales:options.weightedForecast', 'Weighted forecast')}</dt>
          {/* T5: short on the tile, exact on hover and for screen readers (the home "Contract on hand"
              contract, AC-701) — one figure mechanism, not a second money formatter. */}
          <dd className="text-metric font-semibold tabular"><FigureLinesView figures={figures.weighted} testId="pipeline-weighted-total" /></dd>
        </div>
      )}
      {figures.open !== null && <div data-testid="pipeline-open-value" className="flex min-w-0 flex-col gap-1">
        <dt className="text-control font-medium text-muted-foreground">{t('sales:options.openValue', 'Open value')}</dt>
        <dd data-testid="pipeline-open-value-figure" className="text-metric font-semibold tabular"><FigureLinesView figures={figures.open} /></dd>
        {/* Keep the population caption beside its open-value figure when the tile has room. */}
        <dd data-testid="pipeline-open-count" className="text-control text-muted-foreground">
          {t('sales:options.openCountShort', '{{n}} projects', { n: openCount })}
        </dd>
      </div>}
    </dl>
  );
};

/** The CRM pipeline: figures on top, the funnel as stage filter, a board or table, and a quick-view drawer. */
const SalesPipeline: React.FC = () => {
  const m = useSalesModel();
  const { t } = m;
  // The deal panel is addressable (map #3277 rule 8): `?open=<id>` is the panel, so a shared link or a
  // reload lands on the same deal, and Back closes the panel instead of leaving the pipeline. The deal
  // is looked up across ALL deals, not the filtered set, so an older link still opens its record.
  const [openDealId, setOpenDealId] = useOpenParam();
  const preview = useMemo(
    () => (openDealId ? m.allDeals.find((d) => d.id === openDealId) ?? null : null),
    [openDealId, m.allDeals],
  );
  const setPreview = (deal: PipelineProject | null) => setOpenDealId(deal?.id ?? null);
  const columnVisibility = useColumnVisibility('sales-pipeline', m.tableColumns);
  const [sort, setSort] = useState<SortState | undefined>(undefined);
  const [groupMode, setGroupMode] = useState<'none' | 'stage' | 'client' | 'sector'>('none');
  const { allDeals } = m;
  const filterDefs = useMemo<ListFilterDef[]>(() => {
    const distinct = (pick: (p: PipelineProject) => string | null | undefined) =>
      [...new Set(allDeals.map(pick).filter((v): v is string => Boolean(v)))].sort().map((value) => ({ value, label: value }));
    return [
      { key: 'serviceLine', label: t('projectClassification.serviceLine', 'Service line'), kind: 'select', options: distinct((p) => p.service_line) },
      { key: 'sector', label: t('projectClassification.sector', 'Sector'), kind: 'select', options: distinct((p) => p.sector) },
      { key: 'location', label: t('projectClassification.location', 'Location'), kind: 'text' },
      { key: 'awardType', label: t('projectClassification.awardType', 'Award type'), kind: 'select', options: classificationValueOptions(t, AWARD_TYPES) },
      { key: 'biddingEntity', label: t('projectClassification.biddingEntity', 'Bidding entity'), kind: 'select', options: classificationValueOptions(t, BIDDING_ENTITIES) },
    ];
  }, [allDeals, t]);
  const { stageName } = m;
  const groupBy = useMemo(() => {
    if (groupMode === 'none') return undefined;
    const none = t('projectClassification.notSet', 'Not set');
    return (p: PipelineProject) => groupMode === 'stage' ? stageName(p.status)
      : groupMode === 'client' ? p.client_name ?? none
      : p.sector ?? none;
  }, [groupMode, stageName, t]);
  if (!m.canViewSales) {
    return (
      <AccessDenied
        title={t('sales.accessDenied.title', "You don't have access to the Sales Pipeline")}
        sub={t('sales.accessDenied.sub', 'The Sales Pipeline is available to managers and finance. Your work lives on your dashboard, projects, and tasks.')}
        onBack={() => m.navigate('/')}
      />
    );
  }
  const pf = pipelineFigures(m);
  const ready = m.state === undefined;
  const unavailable = t('sales:funnel.unavailable', 'Not available');
  // The band sums open projects, so its summary condition also governs desktop card labels.
  const summarizesOpenExclusiveTaxBasis = canSummarizeExclusiveTaxBasis(m.openProjects);
  const boardCaption = summarizesOpenExclusiveTaxBasis
    ? t('sales:boardBasisAndChanceCaption', 'Amounts excl. PPN · % = chance to win')
    : t('sales:boardChanceCaption', '% = chance to win');
  const figures = <PipelineFigures figures={pf} openCount={m.openProjects.length} unavailable={unavailable} t={t} />;
  return (
    <FigureScope>
    <ListPage
      title={t('shell.nav.sales', 'Sales Pipeline')}
      help={t('sales:options.weightedNote', 'Value × chance of winning')}
      primaryAction={<NewProjectButton m={m} />}
      banner={m.state === 'loading' && m.isDesktop ? (
        <div className="panel-card mb-4 p-[var(--panel-inset)]"><ListState variant="loading" rows={2} /></div>
      ) : ready && m.isDesktop ? (
        <FigureHiddenLine className="mb-3 text-control text-muted-foreground" />
      ) : null}
      summary={ready && m.isDesktop ? (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <NeedsAttentionCard m={m} onOpen={setPreview} compact />
          <div className="min-w-0">
            <PipelineFunnel header={figures} projection={m.funnel} selectedIndex={m.stageIndex} stageLabel={m.stageLabel} onSelectStage={(s) => m.selectStage(s)} />
            {m.view === 'kanban' && <p className="mt-2 text-control text-muted-foreground">{boardCaption}</p>}
          </div>
        </div>
      ) : undefined}
      layouts={{
        options: [
          { value: 'kanban', label: t('sales.view.board', 'Board'), icon: 'cards' },
          { value: 'table', label: t('sales.view.table', 'Table'), icon: 'table' },
        ],
        value: m.view,
        onChange: (value) => m.setView(value as 'kanban' | 'table'),
        ariaLabel: t('sales.viewToggleLabel', 'Pipeline view'),
      }}
      exportImport={m.state !== 'loading' ? { content: <SalesExport m={m} /> } : undefined}
      searchConfig={m.state !== 'loading' ? {
        value: m.search,
        onChange: m.setSearch,
        placeholder: t('sales.search.placeholder', 'Search projects…'),
        ariaLabel: t('sales.search.label', 'Search projects'),
        searchSurface: 'sales-pipeline-list',
        module: 'sales',
        resultCount: m.filtered.length,
      } : undefined}
      viewsConfig={m.state !== 'loading' && (m.view === 'table' || !m.isDesktop) ? {
        options: m.DEAL_SCOPES.map((scope) => ({ value: scope, label: m.scopeLabels[scope] })),
        value: m.scope,
        onChange: (scope) => m.setScope(scope as typeof m.scope),
        ariaLabel: t('sales.scopeToggleLabel', 'Project scope'),
        semantics: 'tabs',
      } : undefined}
      filterBuilder={m.state !== 'loading' ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {m.hasClassification && <ListFilterChips
            defs={filterDefs}
            values={{
              serviceLine: m.workingSet.serviceLine ?? '', sector: m.workingSet.sector ?? '', location: m.workingSet.location ?? '',
              awardType: m.workingSet.awardType ?? '', biddingEntity: m.workingSet.biddingEntity ?? '',
            }}
            onChange={(next) => m.setWorkingSet((ws) => ({
              ...ws,
              serviceLine: next.serviceLine ?? '', sector: next.sector ?? '', location: next.location ?? '',
              awardType: (next.awardType ?? '') as typeof ws.awardType, biddingEntity: (next.biddingEntity ?? '') as typeof ws.biddingEntity,
            }))}
            testId="sales-filters"
          />}
          {!m.isDesktop && m.scope !== 'Lost' && m.scope !== 'Won' && <PhoneStageSelect m={m} />}
        </div>
      ) : undefined}
      groupConfig={m.state !== 'loading' && m.view === 'table' ? {
        label: t('sales:group.label', 'Group by'),
        value: groupMode,
        onChange: (next) => setGroupMode(next as typeof groupMode),
        options: [
          { value: 'none', label: t('sales:group.noneOption', 'Group: None') },
          { value: 'stage', label: t('sales:group.stage', 'Group: Stage') },
          { value: 'client', label: t('sales:group.client', 'Group: Client') },
          { value: 'sector', label: t('sales:group.sector', 'Group: Sector') },
        ],
      } : undefined}
      columnsConfig={m.state !== 'loading' && m.view === 'table' ? columnVisibility.columnsConfig : undefined}
      showing={m.state !== 'loading' ? { shown: m.filtered.length, total: m.allDeals.length } : undefined}
    >
      <SalesKanbanBoardTaxBasisContext.Provider value={summarizesOpenExclusiveTaxBasis}>
        <DealResults
          m={m}
          onOpen={m.isDesktop ? setPreview : m.onOpen}
          hiddenColumns={columnVisibility.hiddenColumns}
          sort={sort}
          onSort={(key) => setSort((current) => cycleSort(current, key))}
          groupBy={groupBy}
        />
      </SalesKanbanBoardTaxBasisContext.Provider>
      {!m.isDesktop && ready && (
        <details data-testid="sales-phone-summary-details" className="mt-4 rounded-lg border border-border bg-card px-4 py-3">
          <summary className="min-h-11 cursor-pointer py-2 text-control font-semibold">
            {t('sales:options.figuresLabel', 'Pipeline figures')}
          </summary>
          <div className="mt-3 space-y-3">
            <PhoneFigures m={m} />
            <NeedsAttentionCard m={m} onOpen={setPreview} compact />
          </div>
        </details>
      )}
      <DealPreview m={m} deal={preview} onClose={() => setPreview(null)} />
    </ListPage>
    </FigureScope>
  );
};

export default SalesPipeline;

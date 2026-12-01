import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import type { PipelineProject } from '@/src/lib/db/dashboard';
import { AWARD_TYPES, BIDDING_ENTITIES, CLASSIFICATION_FILTER_KEYS, classificationValueLabel, type ProjectClassificationFilters } from '@/src/lib/projectClassification';
import { weightedValue } from '../../components/salesPipeline';
import { DEAL_SCOPES, matchesPipelineSearch, type DealScope } from './pipelineListModel';
import { compareListBlockNumber, compareListBlockText, type ListBlockConfig } from '@/src/lib/listBlock/listBlockConfig';

export interface PipelineListBlockInput {
  t: TFunction;
  /** The loaded deal sets (open ∪ won ∪ lost), for the block's own search/group/filter work. */
  allDeals: PipelineProject[];
  /** Rows as the page shows them now (the model already applied scope, stage and classification). */
  filtered: PipelineProject[];
  /** Rows the board shows (the board spans open ∪ won ∪ lost). */
  boardRows: PipelineProject[];
  columns: Column<PipelineProject>[];
  exportColumns: Column<PipelineProject>[];
  scope: DealScope;
  scopeLabels: Record<DealScope, string>;
  classification: ProjectClassificationFilters;
  view: 'board' | 'table';
  stageLabel: (status: PipelineProject['status']) => string;
  /** The four layouts the pipeline offers: the board (grouped by stage) and the table. */
  views: { value: 'board' | 'table'; label: string; icon?: string }[];
}

/**
 * The Sales pipeline's half of the list block (#3286). Every control the pipeline has today keeps its
 * place: the scope segment, the classification filters, search over the eight deal fields, board/table,
 * and an export of exactly the rows on screen.
 */
export function pipelineListBlockConfig(input: PipelineListBlockInput): ListBlockConfig<PipelineProject> {
  const { t, filtered, boardRows, exportColumns, scope, scopeLabels, classification, view, stageLabel } = input;
  return {
    viewKey: 'sales',
    title: t('shell.nav.sales', 'Sales Pipeline'),
    search: {
      placeholder: t('sales.search.placeholder', 'Search projects…'),
      ariaLabel: t('sales.search.label', 'Search projects'),
      surface: 'sales-pipeline-list',
      module: 'sales',
      // The deal sets are read whole and searched in the browser; the keys below are the eight fields a
      // server search would have to index if this list ever moves server-side.
      server: false,
      keys: ['name', 'short_name', 'pmo_project_number', 'code', 'client_name', 'end_client_name', 'client_legal_name', 'end_client_legal_name'],
      matches: (deal, query) => matchesPipelineSearch(deal, query),
    },
    filters: [
      {
        key: 'scope',
        label: t('sales.scopeToggleLabel', 'Project scope'),
        kind: 'segment',
        options: DEAL_SCOPES.map((value) => ({ value, label: scopeLabels[value] })),
        value: scope,
      },
      ...CLASSIFICATION_FILTER_KEYS.map((key) => ({
        key,
        label: t(`projectClassification.${key}`, key),
        kind: 'reference' as const,
        // The list model applies the classification to the rows it hands over, so the block only shows
        // the control — re-filtering here would run the same rule twice.
        server: true,
        value: (classification[key] ?? '') as string,
        ...(key === 'awardType' || key === 'biddingEntity'
          ? { options: ((key === 'awardType' ? AWARD_TYPES : BIDDING_ENTITIES) as readonly string[]).map((value) => ({ value, label: classificationValueLabel(t, value) })) }
          : {}),
      })),
    ],
    sorts: [
      { key: 'deal', label: t('sales.column.project', 'Project'), compare: (a, b) => compareListBlockText(a.name, b.name) },
      { key: 'customer', label: t('sales.column.customer', 'Customer'), compare: (a, b) => compareListBlockText(a.client_name, b.client_name) },
      { key: 'stage', label: t('sales.column.stage', 'Stage'), compare: (a, b) => compareListBlockText(stageLabel(a.status), stageLabel(b.status)) },
      { key: 'value', label: t('sales.column.value', 'Value'), compare: (a, b) => compareListBlockNumber(a.contract_value, b.contract_value) },
      { key: 'weighted', label: t('projectDetail.pipeline.stat.weighted', 'Weighted'), compare: (a, b) => compareListBlockNumber(weightedValue(a), weightedValue(b)) },
      { key: 'probability', label: t('sales.column.probability', 'Chance'), compare: (a, b) => compareListBlockNumber(goProbability(a), goProbability(b)) },
      { key: 'owner', label: t('projectDetail.pipeline.stat.owner', 'Owner'), compare: (a, b) => compareListBlockText(a.pm_name, b.pm_name) },
      { key: 'updated', label: t('sales.column.lastUpdate', 'Last update'), compare: (a, b) => compareListBlockText(a.last_update, b.last_update) },
    ],
    groups: [
      { value: 'none', label: t('sales.group.none', 'None') },
      { value: 'stage', label: t('sales.column.stage', 'Stage'), groupBy: (deal) => stageLabel(deal.status) },
      { value: 'customer', label: t('sales.column.customer', 'Customer'), groupBy: (deal) => deal.client_name ?? t('sales.group.noCustomer', 'Customer not recorded') },
      { value: 'owner', label: t('projectDetail.pipeline.stat.owner', 'Owner'), groupBy: (deal) => deal.pm_name ?? t('projects.noOwner', 'Owner not set') },
    ],
    layouts: input.views,
    columns: input.columns,
    export: {
      entity: 'Pipeline',
      columns: exportColumns,
      // A board's rows are the deals it draws, not a column set: export what the layout shows.
      rows: view === 'board' ? boardRows : filtered,
    },
    exceptions: [
      { control: 'import', reason: 'Deals are created with New project, which validates the client, project number and money fields; a spreadsheet cannot carry them.' },
      { control: 'savedViews', reason: 'Shared views are out of the map; personal saved views arrive with the list block (#3278) and key on viewKey "sales".' },
    ],
    imports: [],
  };
}

/** The chance-to-win the pipeline sorts on (the same figure the board prints). */
export function goProbability(deal: PipelineProject): number | null {
  const value = deal.go_probability ?? deal.win_probability;
  return value == null || !Number.isFinite(value) ? null : value;
}

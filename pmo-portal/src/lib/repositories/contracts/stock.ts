/** Stock repository contract (#1512 S1). */
import type { CostAttribution } from '@/src/lib/db/workOrderCosts';
import type {
  ReadStockItemTags, StockItemTagName, StockItemFilters, StockItemInput, StockItemRow, StockKeeperRow, StockUnitInput, StockUnitRow, StockWarehouseInput, StockWarehouseRow,
  StockItemPage, StockItemPageFilter, StockMaterialCategoryRow,
} from '@/src/lib/db/stockMaster';
import type {
  IssuableWorkItem, IssueLineRow, IssueLinePage, IssueLinePageFilter, StockDocumentDetail, StockErpState, StockDocumentFilters, StockDocumentInput, StockDocumentListRow, StockLineCost,
} from '@/src/lib/db/stockDocuments';
import type { ProjectConsumption, StockOnHandPage, StockOnHandPageFilter, StockAtRiskRow, StockLedgerFilters, StockLedgerPage, StockLedgerRow, StockOnHandRow } from '@/src/lib/db/stockReports';
import type { MaterialAllowance, MaterialAllowanceInput } from '@/src/lib/db/stockAllowances';
import type { BelowReorderRow, ReorderSuggestion } from '@/src/lib/db/stockReorder';

/** Stock master data (#1512 S1): units, items, warehouses and keepers.  */
export interface StockMasterRepository {
  listUnits(includeArchived?: boolean): Promise<StockUnitRow[]>;
  listItemTagNames(): Promise<StockItemTagName[]>;
  /** #3564: tell the catalogue maintainers a material is missing; creates no item. Resolves with how many people were told. */
  answerMissingMaterial(i: { requestId: string; itemId: string }): Promise<number>;
  requestMissingMaterial(i: { requestId: string; name: string; detail?: string | null; context?: string | null; returnPath?: string | null }): Promise<number>;
  listItems(filters?: boolean | StockItemFilters): Promise<StockItemRow[]>;
  /** One server page of the material master list (#3275), filtered and searched server-side. */
  listItemsPage(filters?: StockItemPageFilter): Promise<StockItemPage>;
  /** The material categories an item can carry (#3275). */
  listMaterialCategories(): Promise<StockMaterialCategoryRow[]>;
  listWarehouses(includeArchived?: boolean): Promise<StockWarehouseRow[]>;
  listKeepers(): Promise<StockKeeperRow[]>;
  listMyDefaultKept(): Promise<string[]>;
  listMySupervisedSites(): Promise<string[]>;
  /** 2886: the organisation's locations that have a keeper. */
  listKeptLocations(): Promise<string[]>;
  createUnit(input: StockUnitInput): Promise<StockUnitRow>;
  updateUnit(id: string, input: StockUnitInput): Promise<void>;
  createItem(input: StockItemInput): Promise<StockItemRow>;
  updateItem(id: string, input: StockItemInput): Promise<void>;
  createWarehouse(input: StockWarehouseInput): Promise<StockWarehouseRow>;
  updateWarehouse(id: string, input: StockWarehouseInput): Promise<void>;
  archive(table: 'stock_units' | 'stock_items' | 'stock_warehouses', id: string, archived: boolean): Promise<void>;
  /** Admin only (`set_stock_warehouse_keeper`); the keeper table has no client write grant. */
  setKeeper(a: { warehouseId: string; userId: string; assigned: boolean }): Promise<void>;
}

/** Stock documents (#1512 S3): the posting RPCs and the document reads. No client write grant exists; every write is an RPC. */
export interface StockDocumentsRepository {
  list(f?: StockDocumentFilters): Promise<StockDocumentListRow[]>;
  count(f?: StockDocumentFilters): Promise<number | undefined>;
  get(id: string): Promise<StockDocumentDetail | null>;
  /** `attribution` (#2517): the movement's work order and discipline, set right after it is saved and before a connected post. */
  create(input: StockDocumentInput, opts: { post: boolean; clientRequestId: string; attribution?: CostAttribution }): Promise<string>;
  saveDraft(id: string, input: StockDocumentInput): Promise<void>;
  /** `revision`: the one the approver reviewed (FR-STK-062). */
  post(id: string, revision?: number): Promise<void>;
  /** Line unit costs, the cost itself only at rank >= 20 (FR-STK-063). */
  costs(id: string): Promise<StockLineCost[]>;
  cancel(id: string): Promise<void>;
  /** Connected posting: where the Odoo command stands and what Odoo reported (null reads are an absent command or mirror). */
  erpState(id: string): Promise<StockErpState>;
  /** Admin releases a held Odoo command after checking the transfer in Odoo; the database decides who may. */
  releaseHold(commandId: string): Promise<void>;
  issuableWorkItems(projectId: string): Promise<IssuableWorkItem[]>;
  /** Posted issue lines of a project: what a Return may cite. */
  issueLines(projectId: string): Promise<IssueLineRow[]>;
  issueLinesPage(filters: IssueLinePageFilter): Promise<IssueLinePage>;
}

/** Stock reads (#1512 S3): cost keys are absent from the data below Project Manager rank. */
export interface StockReportsRepository {
  onHand(f: { warehouseId?: string; itemId?: string; includeZero?: boolean }, readTags?: ReadStockItemTags): Promise<StockOnHandRow[]>;
  /** One server page of the on-hand list with the whole filtered set's summary (2879). */
  /** Quantity per material over all locations, by item id. */
  itemQuantities(): Promise<Record<string, string>>;
  onHandPage(f: StockOnHandPageFilter): Promise<StockOnHandPage>;
  ledgerPage(f: StockLedgerFilters & { beforeSeq?: number; limit?: number }, readTags?: ReadStockItemTags): Promise<StockLedgerPage>;
  ledgerAll(f: StockLedgerFilters): Promise<StockLedgerRow[]>;
  atRisk(): Promise<StockAtRiskRow[]>;
}

/** Project consumption vs allowance (#1512 S5): aggregated in SQL; value keys absent below Project Manager rank. */
export interface StockConsumptionRepository {
  report(projectId: string, from: string, to: string): Promise<ProjectConsumption>;
}

/** Material allowances on BoQ lines (#1512 S5). RLS decides who writes (PQ-7). */
export interface StockAllowancesRepository {
  list(projectId: string): Promise<MaterialAllowance[]>;
  set(input: MaterialAllowanceInput): Promise<void>;
  clear(id: string): Promise<void>;
}

/** Reorder levels (#1512 S6): the suggestion changes nothing; `setLevel` with a null level clears (FR-STK-051/053/054). */
export interface StockReorderRepository {
  suggestion(warehouseId: string, itemId: string): Promise<ReorderSuggestion>;
  worklist(readTags?: ReadStockItemTags): Promise<BelowReorderRow[]>;
  setLevel(a: { warehouseId: string; itemId: string; level: string | null; quantity?: string | null }): Promise<void>;
}

export interface StockRepository {
  master: StockMasterRepository;
  documents: StockDocumentsRepository;
  reports: StockReportsRepository;
  consumption: StockConsumptionRepository;
  allowances: StockAllowancesRepository;
  reorder: StockReorderRepository;
}

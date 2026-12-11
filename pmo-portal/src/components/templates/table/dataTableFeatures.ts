import { columnResizingFeature, columnSizingFeature, rowSelectionFeature, rowSortingFeature, tableFeatures, type RowData } from '@tanstack/react-table';

/** The v9 features the shared DataTable uses: sorting state (manual), column sizing/resizing, row selection. */
export const dataTableFeatures = tableFeatures({ columnSizingFeature, columnResizingFeature, rowSortingFeature, rowSelectionFeature });
export type DataTableFeatures = typeof dataTableFeatures;
/** v9 requires rows to be RowData; DataTable's `Row` is unconstrained, so the table sees the intersection. */
export type GridRow<Row> = Row & RowData;

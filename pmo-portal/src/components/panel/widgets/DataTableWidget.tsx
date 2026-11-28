/** Backward-compatible wrapper; legacy data_table widgets use the RecordsTable renderer. */
import React from 'react';
import type { DataTableWidget as DataTableWidgetPayload } from '@/src/lib/agent/widgets/schema';
import { RecordsTable } from './RecordsTable';

export function DataTableWidget({ widget }: { widget: DataTableWidgetPayload }): React.ReactElement {
  return <RecordsTable widget={{ ...widget, kind: 'records_table' }} />;
}

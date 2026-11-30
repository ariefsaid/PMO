import { createContext } from 'react';
import type { useFinancialStatementCatalogue } from '@/src/hooks/useFinancialStatements';
import type { useOdooLedgerMode } from '@/src/hooks/useOdooLedger';

export interface ProjectStatementCatalogueValue {
  projectId: string;
  mode: ReturnType<typeof useOdooLedgerMode>;
  catalogue: ReturnType<typeof useFinancialStatementCatalogue>;
}

export const ProjectStatementCatalogueContext = createContext<ProjectStatementCatalogueValue | null>(null);


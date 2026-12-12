import { ProjectStatementCatalogueContext } from './ProjectStatementCatalogueContext';
import { type ReactNode } from 'react';
import { useFinancialStatementCatalogue } from '@/src/hooks/useFinancialStatements';
import { useOdooLedgerMode } from '@/src/hooks/useOdooLedger';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

/** The authorized catalogue is independent of the overview snapshot; one observer owns it across the loading gate. */
export function ProjectStatementCatalogueProvider({ projectId, enabled, children }: { projectId: string; enabled: boolean; children: ReactNode }) {
  const afterFirstData = useAfterFirstData();
  const start = enabled && afterFirstData;
  const mode = useOdooLedgerMode(start);
  const catalogue = useFinancialStatementCatalogue({ kind: 'project', projectId }, start && !mode.odoo);
  return <ProjectStatementCatalogueContext.Provider value={{ projectId, mode, catalogue }}>{children}</ProjectStatementCatalogueContext.Provider>;
}

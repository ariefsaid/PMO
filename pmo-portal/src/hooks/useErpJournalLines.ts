import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import type { ErpJournalAttachRow } from '@/src/lib/repositories/erpJournalLines';
import { procurementKeys } from './procurementQueryKeys';
import { useOrgReadsErpLedger } from './useOrgReadsErpLedger';

/** FR-JEC-001 — a project's journal cost lines (ERP-purchase audience; the RPC returns none to other roles). */
export function useProjectJournalLines(projectId: string | null | undefined, opts?: { enabled?: boolean }) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['erp-journal-lines', orgId, projectId],
    queryFn: () => repositories.erpJournalLines.listProject(projectId as string),
    enabled: Boolean(orgId && projectId) && opts?.enabled !== false,
  });
}

/** FR-JEC-016 — the lines attached to one purchase: a filter of its project's lines, so every purchase of one project shares that one read (#2107). */
export function usePurchaseJournalLines(procurementId: string | null | undefined, projectId: string | null | undefined, opts?: { enabled?: boolean }) {
  const orgId = useAuth().currentUser?.org_id;
  // The server returns lines only for an organisation that reads its ledger from the ERP, so the read starts only for one.
  const readsErpLedger = useOrgReadsErpLedger().data === true;
  return useQuery({
    queryKey: ['erp-journal-lines', orgId, projectId],
    queryFn: () => repositories.erpJournalLines.listProject(projectId as string),
    select: (lines) => lines.filter((l) => l.procurementId === procurementId),
    enabled: Boolean(orgId && procurementId && projectId) && readsErpLedger && opts?.enabled !== false,
  });
}

/** Attach / detach move the lists, the purchase's open commitment and the project's committed spend. */
function useInvalidateJournal() {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  return () => Promise.all(
    ['erp-journal-lines', 'procurement', 'project-committed-spend']
      .map((root) => qc.invalidateQueries({ queryKey: [root, orgId] }))
      .concat(qc.invalidateQueries({ queryKey: procurementKeys.all(orgId) })),
  );
}

/** FR-JEC-013 — a dry run changes nothing, so it refreshes nothing. */
export function useAttachJournalLines() {
  const invalidate = useInvalidateJournal();
  return useMutation({
    mutationFn: (args: { rows: ErpJournalAttachRow[]; dryRun?: boolean }) => repositories.erpJournalLines.attach(args.rows, args.dryRun),
    onSuccess: (res) => { if (!res.dry_run) void invalidate(); },
  });
}

/** FR-JEC-014 — Admin/Finance; the RPC is the authority. */
export function useDetachJournalLine() {
  const invalidate = useInvalidateJournal();
  return useMutation({
    mutationFn: (linkId: string) => repositories.erpJournalLines.detach(linkId),
    onSuccess: () => { void invalidate(); },
  });
}

import { useStockDocument } from '@/src/hooks/useStock';
import type { MaterialRequestDetail } from '@/src/lib/repositories/materialRequests';
import type { TraceDocument } from './traceRules';

/** The request's transfer document as the trace reads it: undefined while loading, null when there is none or it cannot be read. */
export function useRequestDocument(req: Pick<MaterialRequestDetail, 'transferDocumentId'>) {
  const q = useStockDocument(req.transferDocumentId ?? undefined);
  const doc: TraceDocument | null | undefined = !req.transferDocumentId ? null : q.isPending ? undefined : (q.data as TraceDocument | null | undefined) ?? null;
  return { doc, unreadable: Boolean(req.transferDocumentId) && !q.isPending && !q.data };
}

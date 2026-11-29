import type { DeputyContext } from '../../../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { asRpc } from '../../looseClient.ts';

type Values = Record<string, unknown>;
const compact = (value: Values) => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined));
export async function runStockDraft(args: Values, ctx: DeputyContext, requestId: string) {
  const rpc = asRpc(ctx.supabase);
  if (!rpc) return { error: 'Stock drafts are unavailable.' };
  const header = compact({ kind: args.kind, warehouse_id: args.warehouseId, to_warehouse_id: args.toWarehouseId, project_id: args.projectId, work_order_id: args.workOrderId, procurement_id: args.procurementId, reason: args.reason, note: args.note, occurred_on: args.occurredOn });
  const lines = (args.lines as Values[]).map((line) => compact({ item_id: line.itemId, quantity: line.quantity, unit_cost: line.unitCost, boq_item_id: line.boqItemId, source_line_id: line.sourceLineId, counted_quantity: line.countedQuantity, direction: line.direction, rejected: line.rejected, reject_note: line.rejectNote }));
  const document = args.document;
  const { data, error } = await rpc.rpc(document ? 'save_stock_draft' : 'create_stock_document', document
    ? { p_document_id: document, p_header: header, p_lines: lines }
    : { p_header: header, p_lines: lines, p_post: false, p_client_request_id: requestId });
  if (error) return { refused: true, message: error.message ?? 'The database refused this change.', code: error.code };
  return { ok: true, id: document ?? data, link: '/stock/:id' };
}

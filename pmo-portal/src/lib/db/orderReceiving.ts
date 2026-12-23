import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import type { Database } from '@/src/lib/supabase/database.types';
import { nullableArg } from './nullableArg';

export interface ReceivingLine {
  id: string; name: string; stock_item_id: string | null; stock_name: string | null; unit: string | null;
  /** The stock item is flagged for a quality check: the receiver says how many passed and how many were rejected. */
  needs_quality_check?: boolean;
  ordered?: string; received?: string; outstanding?: string;
  status?: 'not_received' | 'partly_received' | 'fully_received';
}
export interface ReceiptCount {
  id: string; receiver_id: string; warehouse_id: string; date: string;
  lines: { item_id: string; quantity: number | string; rejected?: number | string; reject_note?: string | null }[];
  approved: boolean; document_id: string | null; reversed: boolean;
}
export interface OrderReceiving { purchaser: boolean; lines: ReceivingLine[]; requests: ReceiptCount[] }
export interface CountInput { orderId: string; warehouseId: string; date: string; lines: { item_id: string; quantity: string; rejected?: number | string; reject_note?: string | null }[]; requestId: string }
async function resolve<T>(request: PromiseLike<{ data: unknown; error: Parameters<typeof toAppError>[0] }>): Promise<T> {
  const result = await request;
  if (result.error) throw toAppError(result.error);
  return result.data as T;
}
export const getReceivingEnabled = () => resolve<boolean>(supabase.rpc('get_order_receiving_enabled'));
export const setReceivingEnabled = (enabled: boolean) => resolve<void>(supabase.rpc('set_order_receiving_enabled', { p_enabled: enabled }));
export type ReceivingOrderChoice = Database['public']['Functions']['search_receiving_orders']['Returns'][number];
const RECEIVING_ORDER_PAGE_SIZE = 25;

export async function searchReceivingOrders({ query, offset }: { query: string; offset: number }) {
  // The RPC matches literal text and returns at most one row beyond the page.
  const { data, error } = await supabase.rpc('search_receiving_orders', { p_query: query, p_offset: offset });
  if (error) throw toAppError(error);
  const rows = data ?? [];
  return { rows: rows.slice(0, RECEIVING_ORDER_PAGE_SIZE), hasMore: rows.length > RECEIVING_ORDER_PAGE_SIZE };
}

export type OrderToReceive = Omit<Database['public']['Functions']['list_orders_to_receive']['Returns'][number], 'total_count'>;
/** Orders with quantity left to receive: the newest few and the total. An empty answer means none, receiving off or no right to receive. */
export async function listOrdersToReceive(limit: number): Promise<{ rows: OrderToReceive[]; total: number }> {
  const { data, error } = await supabase.rpc('list_orders_to_receive', { p_limit: limit });
  if (error) throw toAppError(error);
  const found = data ?? [];
  return { rows: found.map(({ total_count: _total, ...row }) => row), total: Number(found[0]?.total_count ?? 0) };
}

export async function getReceivingOrderById(orderId: string): Promise<ReceivingOrderChoice | null> {
  const { data, error } = await supabase.rpc('search_receiving_orders', { p_order_id: orderId });
  if (error) throw toAppError(error);
  return data?.[0] ?? null;
}

export const readOrderReceiving = (orderId: string) => resolve<OrderReceiving | null>(supabase.rpc('read_order_receiving', { p_po: orderId }));
export const mapOrderStock = (lineId: string, itemId: string | null) => resolve<void>(supabase.rpc('map_order_stock', { p_item: lineId, p_stock_item: nullableArg(itemId) }));
export const receiveOrderGoods = (input: CountInput) => resolve<{ id: string; status: 'posted' | 'awaiting_approval'; document_id?: string }>(supabase.rpc('receive_order_goods', {
  p_po: input.orderId, p_warehouse: input.warehouseId, p_date: input.date, p_lines: input.lines, p_request: input.requestId,
}));
export const approveOrderReceipt = (id: string, reason: string) => resolve<void>(supabase.rpc('approve_order_receiving', { p_request: id, p_reason: reason }));
export const reverseOrderReceipt = (id: string, reason: string) => resolve<string>(supabase.rpc('reverse_order_receiving', { p_request: id, p_reason: reason }));

import { answerOf, done, idOf } from '@/src/lib/paymentRequests/answer';
import { PAYMENT_LIST_PAGE_SIZE, type PaymentListRepository } from '@/src/lib/paymentRequests/contract';
import { supabase } from '@/src/lib/supabase/client';

/** Payment lists: one call for each database function (migration 3249 states who may call it and what it refuses). org_id is never sent. */
type Lists = PaymentListRepository;

export const createList: Lists['create'] = (title, plannedDate) => idOf(supabase.rpc('payment_list_create', { p_title: title, p_planned_date: plannedDate ?? undefined }));
export const addFromPurchases: Lists['addFromPurchases'] = (listId, purchaseIds) => answerOf(
  supabase.rpc('payment_list_add_from_purchases', { p_list_id: listId, p_purchase_ids: [...purchaseIds] }), ['added', 'skipped']);
export const addItems: Lists['addItems'] = (listId, items) => answerOf(supabase.rpc('payment_list_add_items', { p_list_id: listId, p_items: [...items] }), ['added', 'skipped']);
export const removeLine: Lists['remove'] = (lineId, comment) => done(supabase.rpc('payment_list_remove', { p_line_id: lineId, p_comment: comment ?? undefined }));
export const moveLine: Lists['move'] = (lineId, position) => done(supabase.rpc('payment_list_move', { p_line_id: lineId, p_position: position }));
/** The function takes null to clear the date. The generated types do not say that an argument may be null. */
export const setLineDate: Lists['setDate'] = (lineId, plannedDate) => done(supabase.rpc('payment_list_set_date', { p_line_id: lineId, p_planned_date: plannedDate as string }));
export const setListDate: Lists['setPlannedDate'] = (listId, plannedDate) => done(supabase.rpc('payment_list_set_planned_date', { p_list_id: listId, p_planned_date: plannedDate as string }));
export const sendList: Lists['send'] = (listId, deciderId) => answerOf(supabase.rpc('payment_list_send', { p_list_id: listId, p_decider_id: deciderId }), ['list_id', 'status']);
export const recallList: Lists['recall'] = (listId) => answerOf(supabase.rpc('payment_list_recall', { p_list_id: listId }), ['list_id', 'status']);
export const decideLine: Lists['decide'] = (lineId, decision, comment) => answerOf(
  supabase.rpc('payment_list_decide', { p_line_id: lineId, p_decision: decision, p_comment: comment ?? undefined }), ['line_id', 'list_id', 'status']);
export const markRestPay: Lists['markRestPay'] = (listId) => answerOf(supabase.rpc('payment_list_mark_rest_pay', { p_list_id: listId }), ['list_id', 'status', 'marked']);
export const recordListPayment: Lists['recordPayment'] = (input) => answerOf(supabase.rpc('payment_list_record_payment', {
  p_line_id: input.lineId, p_date: input.date, p_reference: input.reference, p_amount: input.amount, p_open_amount: input.openAmount,
}), ['payment_id', 'line_open_amount', 'list_status']);
export const listCandidates: Lists['candidates'] = (listId, search, cursor) => answerOf(
  supabase.rpc('payment_list_candidates', { p_list_id: listId, p_search: search ?? undefined, p_cursor: cursor ?? undefined }), ['rows']);
export const listLists: Lists['list'] = (cursor = null, limit = PAYMENT_LIST_PAGE_SIZE) => answerOf(
  supabase.rpc('payment_list_index', { p_cursor: cursor ?? undefined, p_limit: limit }), ['rows', 'paused']);
export const getList: Lists['get'] = (id) => answerOf(supabase.rpc('payment_list_detail', { p_list_id: id }), ['list', 'lines', 'totals', 'may']);

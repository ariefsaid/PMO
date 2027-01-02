/** The database facts that only the tests compare with the contract and the repositories. */
/** The form of `payment_request_settings` for an organisation that has no row yet. The column defaults of 3230 are the same. */
export const DEFAULT_NUMBER_WIDTH = 4;
export const DEFAULT_NEXT_NUMBER = 1;

/** The functions a signed-in person may call, by the repository method that calls each. */
export const CLIENT_FUNCTIONS = {
  paymentRequests: {
    saveSettings: 'set_payment_request_settings', readSettings: 'payment_request_settings_read',
    saveRequiredDocument: 'payment_required_document_save', archiveRequiredDocument: 'payment_required_document_archive',
    list: 'payment_requests_list', get: 'payment_request_detail', context: 'payment_request_context',
    saveDraft: 'payment_request_save_draft', attach: 'payment_request_attach', detach: 'payment_request_detach_from_document',
    send: 'payment_request_send', cancel: 'payment_request_cancel',
    decide: 'payment_request_decide', recordMatchLines: 'payment_request_record_match_lines',
    saveStepPeople: 'payment_request_step_people_save', refreshHolders: 'payment_request_refresh_holders',
    takeOver: 'payment_request_take_over', linkOrder: 'payment_request_link_order', moveRoute: 'payment_request_move_route',
    setFirstPaymentTax: 'payment_request_set_first_payment_tax', fastTrackBills: 'payment_request_fast_track_bills',
    billFiles: 'payment_request_bill_files', erpBillFacts: 'payment_request_erp_bill_facts',
    importPreview: 'payment_request_import_preview', importSave: 'payment_request_import_save', importResult: 'payment_request_import_result',
  },
  paymentLists: {
    create: 'payment_list_create', addFromPurchases: 'payment_list_add_from_purchases', addItems: 'payment_list_add_items',
    remove: 'payment_list_remove', move: 'payment_list_move', setDate: 'payment_list_set_date', setPlannedDate: 'payment_list_set_planned_date', send: 'payment_list_send',
    recall: 'payment_list_recall', decide: 'payment_list_decide', markRestPay: 'payment_list_mark_rest_pay',
    recordPayment: 'payment_list_record_payment', candidates: 'payment_list_candidates', list: 'payment_list_index', get: 'payment_list_detail',
  },
  accountingReferences: {
    set: 'accounting_reference_set', importPreview: 'accounting_reference_import_preview', importSave: 'accounting_reference_import_save',
    exportRows: 'payment_export_rows', krCounts: 'payment_request_kr_counts',
  },
} as const;
/** The functions only the service role may call: the ERP dispatch and the operator. */
export const SERVICE_FUNCTIONS = {
  payerRefusal: 'payment_request_payer_refusal', erpBillRefusal: 'payment_request_erp_bill_refusal', linkErpBill: 'payment_request_link_erp_bill', setErpReady: 'operator_set_payment_request_erp_ready',
} as const;

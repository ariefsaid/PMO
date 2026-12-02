/**
 * Shared body-mapping helpers (FR-ENA-042). Every submittable procurement doctype crashes ERPNext
 * with a raw, unhandled `500 TypeError` on empty/missing `items` (R9 §1 "Missing/empty items on PI
 * crashes 500 ... the client must pre-validate"); `requireItems` is the client-side pre-validation
 * guard shared by every `toBody` below, turning that crash into a clean `commit-rejected` BEFORE the
 * request is ever sent.
 *
 * `requireCompany` is the same pre-validation for the OTHER thing the binding must supply: every
 * company-scoped ERP document STATES its company (ERPNext would otherwise file it under the
 * integration user's default company, which the sweep's company-scoped mirror feeds never read).
 */
import { AdapterError } from '../../contract.ts';
import type { PmoRecord } from '../../contract.ts';

/** A PMO-shaped procurement line item — the fields the R9-frozen bodies below read. Optional fields
 *  are doctype-specific (`schedule_date` for PO/MR, `po_item_child_name` for GR). */
export interface PmoLineItem {
  item_code: string;
  description?: string;
  qty: number | string;
  rate?: number | string;
  schedule_date?: string;
  po_item_child_name?: string;
}

/** Reads `rec.items`, rejecting an empty/missing array as `commit-rejected` (never a blind POST that
 *  would crash ERPNext with a raw 500). */
export function requireItems(rec: PmoRecord, doctypeLabel: string): PmoLineItem[] {
  const items = rec.items;
  if (!Array.isArray(items) || items.length === 0) {
    throw new AdapterError('commit-rejected', `${doctypeLabel} requires at least one line item`);
  }
  return items as PmoLineItem[];
}

/**
 * The org binding's configured ERP company (`external_org_bindings.config.company`), or the dedicated
 * `erp-company-unset` refusal naming the setting.
 *
 * Every company-scoped ERP document must STATE its company: ERPNext otherwise files the document under
 * the integration user's default company, which on a multi-company ERP is the wrong company — and the
 * sweep's mirror feeds read under this same company, so a misfiled document never comes back. The value
 * is passed through EXACTLY (an ERPNext Company's name IS its primary key; trimming or casefolding would
 * name a different, non-existent company). A blank or whitespace-only value is UNSET. Same fail-closed discipline as `paymentEntry`'s account
 * defaults: never send a body that cannot state its company.
 *
 * ⚑ The code is `erp-company-unset`, NOT `commit-rejected` (review r8 M-1): nothing is sent, and a retry
 * cannot succeed — so the push surfaces must name the remedy (choose the ERPNext company in
 * Administration → Integrations) instead of offering a Retry that can only fail.
 */
export function requireCompany(config: Record<string, unknown>, doctypeLabel: string): string {
  const value = config.company;
  if (typeof value === 'string' && value.trim() !== '') return value; // blank = unset; a set value passes through exactly
  throw new AdapterError('erp-company-unset',
    `${doctypeLabel}: set the ERP company in Administration → Integrations before sending this document`);
}

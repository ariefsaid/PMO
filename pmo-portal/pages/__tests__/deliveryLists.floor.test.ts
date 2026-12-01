import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { siteReportListConfig, SITE_REPORT_STATUSES } from '../siteReports/list/siteReportListConfig';
import { procurementListConfig, procurementExportColumns, PROCUREMENT_STATUS_FILTERS } from '../procurement/list/procurementListConfig';
import { quantityChangeListConfig, QCR_STATUSES } from '../quantityChanges/list/quantityChangeListConfig';
import { certificateListConfig } from '../subcontractCertificates/list/certificateListConfig';
import { incidentListConfig, INCIDENT_STATUSES } from '../incidents/list/incidentListConfig';
import { meetingListConfig } from '../meetings/list/meetingListConfig';

/**
 * #3284 phase A floor: each Delivery list hands the block ONE description of its collection, and that
 * description carries everything the page does today (#3277 rule 3). These assertions are the mechanical
 * "nothing is dropped" check — a filter, a view or a column that leaves the config without a stated exception
 * fails here, before the block is wired in phase B.
 */
const t = ((key: string, second?: unknown) => {
  if (typeof second === 'string') return second;
  if (second && typeof second === 'object' && 'defaultValue' in (second as Record<string, unknown>)) {
    return String((second as Record<string, unknown>).defaultValue);
  }
  return key;
}) as unknown as TFunction;

const statusName = (status: string) => status;

const procurementRows = [
  {
    id: 'p1', title: 'Pumps', status: 'Ordered', total_value: 100, currency: 'USD', project_id: 'pr1',
    requested_by_id: 'u1', vendor_id: 'v1', created_at: '2026-03-01', updated_at: '2026-03-02',
    budget_category: null, project: { name: 'Project One' }, vendor: { name: 'Vendor One' },
    requested_by: { full_name: 'Buyer One' }, purchase_requests: [], purchase_orders: [], procurement_invoices: [], payments: [],
  },
] as never[];

describe('#3284 each delivery list states its whole floor in one config', () => {
  it('/site-reports keeps its status pills, crew filter, views and loaded export', () => {
    const config = siteReportListConfig(t, undefined, [{ value: 'c1', label: 'Crew one' }]);
    expect(config.columns.map((c) => c.key)).toEqual(['workOrder', 'date', 'crew', 'author', 'status']);
    expect(config.filters.map((f) => f.key)).toEqual(['status', 'crew']);
    expect(config.filters[0].options.map((o) => o.value)).toEqual(SITE_REPORT_STATUSES);
    expect(config.views.map((v) => v.key)).toContain('submitted');
    expect(config.sortKeys.map((s) => s.key)).toEqual(['date', 'workOrder', 'crew', 'author', 'status']);
    expect(config.groupBy.map((g) => g.key)).toEqual(['crew', 'status', 'workOrder']);
    expect(config.export.scope).toBe('loaded');
    expect(config.search.server).toBe(false);
    expect(config.exceptions.length).toBeGreaterThan(0);
  });

  it('/procurement keeps its status segments, four data filters, three layouts of grouping and its complete export', () => {
    const config = procurementListConfig({
      t, tProcurement: t, statusName, rows: procurementRows, canApprove: true, maySeePrices: true, currentUserId: 'u1',
    });
    expect(config.filters.map((f) => f.key)).toEqual(['status', 'project', 'supplier', 'raisedBy']);
    expect(config.filters[0].options.map((o) => o.value)).toEqual(PROCUREMENT_STATUS_FILTERS.filter((f) => f !== 'All'));
    expect(config.groupBy.map((g) => g.key)).toEqual(['stage', 'vendor', 'project', 'category']);
    expect(config.views.map((v) => v.key)).toEqual(['all', 'needs-you', 'my-requests']);
    // The whole list is loaded, so its export already covers every matching row.
    expect(config.export.scope).toBe('all');
    expect(config.search.server).toBe(false);
    expect(procurementExportColumns(t, statusName, true).map((c) => c.key)).toEqual(['request', 'project', 'requester', 'value', 'value-currency', 'lifecycle', 'status', 'external-refs']);
  });

  it('/procurement hides the approver-only segment and the money column from a role that may not see them', () => {
    const config = procurementListConfig({
      t, tProcurement: t, statusName, rows: procurementRows, canApprove: false, maySeePrices: false, currentUserId: null,
    });
    expect(config.filters[0].options.map((o) => o.value)).not.toContain('Needs approval');
    expect(config.views.map((v) => v.key)).toEqual(['all', 'needs-you']);
    expect(procurementExportColumns(t, statusName, false).map((c) => c.key)).not.toContain('value');
  });

  it('/quantity-changes keeps all eight states, the project filter and the paged export', () => {
    const config = quantityChangeListConfig({ t, projectOptions: [{ value: 'pr1', label: 'Project One' }] });
    expect(config.columns.map((c) => c.key)).toEqual(['workOrder', 'date', 'lines', 'author', 'status']);
    expect(config.filters.map((f) => f.key)).toEqual(['status', 'project']);
    expect(config.filters[0].options.map((o) => o.value)).toEqual(QCR_STATUSES);
    expect(config.groupBy.map((g) => g.key)).toEqual(['status', 'workOrder', 'author']);
    expect(config.export.scope).toBe('loaded');
    expect(config.search.server).toBe(false);
    // The Over-contract table is a line list (rule 1) and the two Admin sections are settings, both stated.
    expect(config.exceptions.join(' ')).toContain('line list');
    expect(config.exceptions.join(' ')).toContain('settings');
  });

  it('/subcontract-certificates keeps the six columns and its seven states', () => {
    const vendorName = new Map([['v1', 'Sub One']]);
    const config = certificateListConfig(t, vendorName);
    expect(config.columns.map((c) => c.key)).toEqual(['period', 'vendor', 'status', 'gross', 'backcharge', 'net']);
    expect(config.filters.map((f) => f.key)).toEqual(['status']);
    expect(config.groupBy.map((g) => g.key)).toEqual(['status', 'vendor']);
    expect(config.views.map((v) => v.key)).toEqual(['all', 'to-prepare', 'waiting-approval']);
    expect(config.export.scope).toBe('loaded');
    expect(config.exceptions.join(' ')).toContain('rate card is a line list');
  });

  it('/incidents keeps server search and the export of every matching row', () => {
    const config = incidentListConfig({ t, tStatus: t, assigneeName: new Map([['u1', 'Ana']]), currentUserId: 'u1' });
    expect(config.columns.map((c) => c.key)).toEqual(['type', 'severity', 'status', 'assignee', 'incident_date', 'location']);
    expect(config.filters.map((f) => f.key)).toEqual(['status', 'due', 'project']);
    expect(config.filters[0].options.map((o) => o.value)).toEqual(INCIDENT_STATUSES);
    expect(config.views.map((v) => v.key)).toEqual(['all', 'mine', 'overdue', 'closed']);
    expect(config.search.server).toBe(true);
    expect(config.export.scope).toBe('all');
  });

  it('/meetings keeps its server search, the archived dataset switch and the loaded export', () => {
    const config = meetingListConfig({
      t, tMeetings: t, projectOptions: [{ value: 'pr1', label: 'Project One' }], currentUserId: 'u1',
    });
    expect(config.columns.map((c) => c.key)).toEqual(['title', 'occurred_at', 'project', 'location']);
    expect(config.filters.map((f) => f.key)).toEqual(['project', 'archived']);
    expect(config.filters[1].options.map((o) => o.value)).toEqual(['1']);
    expect(config.groupBy.map((g) => g.key)).toEqual(['project', 'month']);
    expect(config.views.map((v) => v.key)).toEqual(['all', 'mine', 'archived']);
    expect(config.search.server).toBe(true);
    // The read is cursor-paged: export covers the rows loaded, and that is stated.
    expect(config.export.scope).toBe('loaded');
    expect(config.exceptions.join(' ')).toContain('cursor-paged');
  });
});

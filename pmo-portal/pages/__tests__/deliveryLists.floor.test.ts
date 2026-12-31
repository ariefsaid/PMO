import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import {
  siteReportColumns, siteReportFilterDefs, siteReportGroupOptions, siteReportViewOptions, SITE_REPORT_STATUSES,
} from '../siteReports/list/siteReportListConfig';
import { procurementExportColumns, procurementFilterDefs, PROCUREMENT_STATUS_FILTERS } from '../procurement/list/procurementListConfig';
import {
  quantityChangeColumns, quantityChangeFilterDefs, quantityChangeGroupOptions, quantityChangeViewOptions, QCR_STATUSES,
} from '../quantityChanges/list/quantityChangeListConfig';
import {
  certificateColumns, certificateGroupOptions, certificateViewOptions,
} from '../subcontractCertificates/list/certificateListConfig';
import { STATUSES as CERTIFICATE_STATUSES } from '../subcontractCertificates/certificateUi';
import {
  incidentColumns, incidentFilterDefs, incidentGroupOptions, incidentViewOptions, INCIDENT_STATUSES,
} from '../incidents/list/incidentListConfig';
import {
  meetingColumns, meetingFilterDefs, meetingGroupOptions, meetingViewOptions,
} from '../meetings/list/meetingListConfig';

/**
 * #3284 phase B floor: each Delivery list hands the block ONE description of its collection, and that
 * description carries everything the page does today (#3277 rule 3). These assertions are the mechanical
 * "nothing is dropped" check — a view pill, a chip field or a column that leaves the page's builders without
 * a home fails here. (Phase A asserted the same floor against the provisional `DeliveryListConfig`; phase B
 * holds it against the block's own prop shapes.)
 */
const t = ((key: string, second?: unknown) => {
  if (typeof second === 'string') return second;
  if (second && typeof second === 'object' && 'defaultValue' in (second as Record<string, unknown>)) {
    return String((second as Record<string, unknown>).defaultValue);
  }
  return key;
}) as unknown as TFunction;

const statusName = (status: string) => status;

const keys = (columns: Array<{ key: string }>) => columns.map((c) => c.key);

describe('#3284 each delivery list states its whole floor in one set of builders', () => {
  it('/site-reports keeps its status pills, crew chip, group options and loaded export columns', () => {
    expect(keys(siteReportColumns(t, undefined))).toEqual(['workOrder', 'date', 'crew', 'foreman', 'author', 'status', 'waiting']);
    const viewOptions = siteReportViewOptions(t);
    expect(viewOptions.map((v) => v.value)).toEqual(['', 'submitted', 'draft', 'returned', 'validated']);
    expect(viewOptions[0]?.label).toBe('All reports');
    const defs = siteReportFilterDefs(t, [{ value: 'c1', label: 'Crew one' }]);
    expect(defs.map((f) => f.key)).toEqual(['crew']);
    expect(defs[0]?.options?.map((o) => o.value)).toEqual(['c1']);
    expect(siteReportGroupOptions(t).map((g) => g.value)).toEqual(['none', 'crew', 'status', 'workOrder']);
    // An organisation with no crews offers no crew chip.
    expect(siteReportFilterDefs(t, [])).toEqual([]);
    expect(SITE_REPORT_STATUSES).toEqual(['draft', 'waiting_check', 'submitted', 'returned', 'validated']);
  });

  it('/procurement keeps its five chip fields, the segment-gated status options and its complete export', () => {
    const defs = procurementFilterDefs({
      t, tProcurement: t,
      statusOptions: PROCUREMENT_STATUS_FILTERS.filter((f) => f !== 'All').map((value) => ({ value, label: value })),
      projectOptions: [{ value: 'pr1', label: 'Project One' }],
      supplierOptions: [{ value: 'v1', label: 'Vendor One' }],
      raisedByOptions: [{ value: 'u1', label: 'Buyer One' }],
      categoryOptions: [{ value: 'materials', label: 'Materials' }],
    });
    expect(defs.map((f) => f.key)).toEqual(['status', 'project', 'supplier', 'raisedBy', 'category']);
    expect(defs[0]?.options?.map((o) => o.value)).toEqual(PROCUREMENT_STATUS_FILTERS.filter((f) => f !== 'All'));
    // The whole list is loaded, so its export already covers every matching row.
    expect(keys(procurementExportColumns(t, statusName, true))).toEqual(['request', 'project', 'requester', 'value', 'value-currency', 'lifecycle', 'status', 'external-refs']);
  });

  it('/procurement hides the money column from a role that may not see it, and an empty category set adds no field', () => {
    const defs = procurementFilterDefs({
      t, tProcurement: t,
      statusOptions: [{ value: 'Open', label: 'Open' }],
      projectOptions: [], supplierOptions: [], raisedByOptions: [], categoryOptions: [],
    });
    expect(defs.map((f) => f.key)).toEqual(['status', 'project', 'supplier', 'raisedBy']);
    expect(keys(procurementExportColumns(t, statusName, false))).not.toContain('value');
  });

  it('/quantity-changes keeps all eight states, the project chip, the groups and the loaded export', () => {
    expect(keys(quantityChangeColumns(t))).toEqual(['workOrder', 'date', 'lines', 'author', 'status']);
    const viewOptions = quantityChangeViewOptions(t);
    expect(viewOptions.map((v) => v.value)).toEqual(['', 'pending_approval', ...QCR_STATUSES.filter((s) => s !== 'pending_approval')]);
    expect(viewOptions[1]?.value).toBe('pending_approval');
    expect(quantityChangeFilterDefs(t, [{ value: 'pr1', label: 'Project One' }]).map((f) => f.key)).toEqual(['project']);
    expect(quantityChangeGroupOptions(t).map((g) => g.value)).toEqual(['none', 'status', 'workOrder', 'author']);
  });

  it('/subcontract-certificates keeps the six columns, its six states and the two groups', () => {
    const vendorName = new Map([['v1', 'Sub One']]);
    expect(keys(certificateColumns(t, vendorName))).toEqual(['period', 'vendor', 'status', 'gross', 'backcharge', 'net']);
    const viewOptions = certificateViewOptions(t);
    expect(viewOptions.map((v) => v.value)).toEqual(['', ...CERTIFICATE_STATUSES]);
    expect(viewOptions[1]?.label).toBe('Draft');
    expect(certificateGroupOptions(t).map((g) => g.value)).toEqual(['none', 'status', 'vendor']);
  });

  it('/incidents keeps the server search surface, the overdue pill, the project chip and the workflow-order sorts', () => {
    const assigneeName = new Map([['u1', 'Ana']]);
    expect(keys(incidentColumns({ t, tStatus: t, assigneeName }))).toEqual(['type', 'severity', 'status', 'assignee', 'incident_date', 'location']);
    const viewOptions = incidentViewOptions(t, t);
    expect(viewOptions.map((v) => v.value)).toEqual(['', ...INCIDENT_STATUSES, 'overdue']);
    expect(viewOptions[4]?.label).toBe('Overdue');
    expect(incidentFilterDefs(t, [{ value: 'pr1', label: 'Project One' }]).map((f) => f.key)).toEqual(['project']);
    expect(incidentGroupOptions(t).map((g) => g.value)).toEqual(['none', 'status', 'severity', 'assignee']);
    // The severity and status headers sort by the workflow's own order, not alphabetically.
    const severity = incidentColumns({ t, tStatus: t, assigneeName }).find((c) => c.key === 'severity');
    const rank = (sev: string) => Number(severity?.sortValue?.({ severity: sev } as never) ?? 0);
    expect(rank('Critical')).toBeGreaterThan(rank('Low'));
  });

  it('/meetings keeps its server search surface, the archived dataset pill, the project chip and the groups', () => {
    expect(keys(meetingColumns(t, t))).toEqual(['title', 'occurred_at', 'project', 'location']);
    const viewOptions = meetingViewOptions(t, t);
    expect(viewOptions.map((v) => v.value)).toEqual(['', 'archived']);
    expect(viewOptions[1]?.label).toBe('Archived');
    expect(meetingFilterDefs(t, [{ value: 'pr1', label: 'Project One' }], '', true).map((f) => f.key)).toEqual(['project']);
    expect(meetingGroupOptions(t).map((g) => g.value)).toEqual(['none', 'project', 'month']);
    // A ?project= naming no project stays the active choice: the chip offers it as unavailable.
    const gone = meetingFilterDefs(t, [], 'gone', true);
    expect(gone[0]?.options?.map((o) => o.label)).toEqual(['Unavailable project']);
  });
});

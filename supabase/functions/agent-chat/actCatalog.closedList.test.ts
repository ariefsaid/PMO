import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { CLOSED_ACTION_PATTERNS } from './catalog/rules.ts';

Deno.test('AC-ACG-028 catalog action names are from the closed scope', () => {
  const allowed = new Set(['update_task_status', 'create_task', 'save_timesheet_week', 'submit_timesheet', 'submit_leave_request', 'report_absence', 'save_material_request_draft', 'submit_material_request', 'save_site_report_draft', 'submit_site_report', 'create_incident', 'save_equipment_usage', 'submit_equipment_usage', 'save_stock_draft', 'raise_quantity_change', 'submit_quantity_change', 'create_expense_claim_draft', 'submit_expense_claim', 'create_meeting', 'create_phase', 'create_purchase_request_draft', 'log_crm_activity', 'remind_overdue', 'create_automation', 'draft_invoice']);
  for (const action of CATALOG.actions) {
    assert(allowed.has(action.name), `Unexpected action ${action.name}`);
    assert(!CLOSED_ACTION_PATTERNS.some((pattern) => pattern.test(action.name)), `Closed action ${action.name}`);
  }
  assertEquals(CATALOG.actions.map((a) => a.name).sort(), [...allowed].sort(), 'catalog holds exactly the 25 actions of spec section 8');
});

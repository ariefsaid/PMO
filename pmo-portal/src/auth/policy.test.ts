import { describe, it, expect } from 'vitest';
import { can } from './policy';
import type { Action } from './policy';
import type { Role } from './AuthContext';

it('AC-VBJR-001 job roles read bills and matches without approval rights', () => {
  for (const builtInRoleKey of ['equipment_officer', 'buyer']) {
    const ctx = { realRole: 'Engineer' as const, builtInRoleKey, mayOrderPurchases: true };
    expect(can('view', 'billMatch', ctx)).toBe(true);
    expect(can('view', 'procurementInvoice', ctx)).toBe(true);
    expect(can('approve', 'billMatch', ctx)).toBe(false);
  }
  // A buyer reads bills only while the organisation's ordering setting names it (the database's audience answer).
  const outside = { realRole: 'Engineer' as const, builtInRoleKey: 'buyer', mayOrderPurchases: false };
  expect(can('view', 'billMatch', outside)).toBe(false);
  expect(can('view', 'procurementInvoice', outside)).toBe(false);
  expect(can('view', 'billMatch', { realRole: 'Engineer', builtInRoleKey: 'buyer' })).toBe(false);
  // The equipment officer does not depend on that setting.
  expect(can('view', 'billMatch', { realRole: 'Engineer', builtInRoleKey: 'equipment_officer', mayOrderPurchases: false })).toBe(true);
  expect(can('create', 'procurementInvoice', { realRole: 'Engineer', builtInRoleKey: 'equipment_officer' })).toBe(true);
  expect(can('create', 'procurementInvoice', { realRole: 'Engineer', builtInRoleKey: 'buyer' })).toBe(false);
  expect(can('create', 'procurementInvoice', { realRole: 'Engineer', builtInRoleKey: 'equipment_officer', record: { viewOnly: true } })).toBe(false);
});

it('AC-EMX-001 an equipment manager approves a rental bill exception only, never on a purchase they raised; no key gains nothing (2908)', () => {
  const eqm = { realRole: 'Project Manager' as const, builtInRoleKey: 'equipment_manager', currentUserId: 'u-eqm' };
  expect(can('approve', 'billMatch', { ...eqm, record: { rental: true, requested_by_id: 'u-other' } })).toBe(true);
  expect(can('approve', 'billMatch', { ...eqm, record: { rental: true, requested_by_id: 'u-eqm' } })).toBe(false);
  expect(can('approve', 'billMatch', { ...eqm, record: { rental: false } })).toBe(false);
  expect(can('approve', 'billMatch', eqm)).toBe(false);
  expect(can('approve', 'billMatch', { realRole: 'Project Manager', record: { rental: true } })).toBe(false);
  expect(can('approve', 'billMatch', { realRole: 'Engineer', builtInRoleKey: 'equipment_officer', record: { rental: true } })).toBe(false);
  expect(can('approve', 'billMatch', { realRole: 'Finance', record: { rental: false } })).toBe(true);
});

const ALL_ROLES: Role[] = ['Admin', 'Executive', 'Project Manager', 'Finance', 'Engineer'];
const STATEMENT_NON_VIEW_ACTIONS: Exclude<Action, 'view'>[] = [
  'create',
  'edit',
  'archive',
  'delete',
  'transition',
  'editContractValue',
  'setVatFlag',
  'setValue',
  'submit_sales_invoice',
  'record_received_date',
  'download_pdf',
  'record_efaktur',
  'assign_project',
  'pair_invoices',
  'manage_external_bindings',
  'view_financial_directory',
  'manage',
  'push_timesheet',
  'confirm_employee_link',
  'upload',
];

/** Helper: which roles return true for can(action, entity, ctx). */
const allowedRoles = (
  action: Parameters<typeof can>[0],
  entity: Parameters<typeof can>[1],
  extra: Record<string, unknown> = {},
): Role[] =>
  ALL_ROLES.filter((realRole) => can(action, entity, { realRole, ...extra }));

describe('AC-009 supporting: statement role eligibility', () => {
  it('company financial statements are viewable by Admin·Executive·Finance only', () => {
    expect(allowedRoles('view', 'financialStatements')).toEqual(['Admin', 'Executive', 'Finance']);
  });

  it('project profit and loss totals are viewable by every real role', () => {
    expect(allowedRoles('view', 'projectProfitLoss')).toEqual(ALL_ROLES);
  });

  it('null roles and missing policy context deny both statement views', () => {
    for (const entity of ['financialStatements', 'projectProfitLoss'] as const) {
      expect(can('view', entity, { realRole: null })).toBe(false);
      expect(can('view', entity)).toBe(false);
    }
  });

  it.each(STATEMENT_NON_VIEW_ACTIONS)('%s is denied for both read-only statement entities', (action) => {
    for (const entity of ['financialStatements', 'projectProfitLoss'] as const) {
      for (const realRole of [...ALL_ROLES, null]) {
        expect(can(action, entity, { realRole })).toBe(false);
      }
      expect(can(action, entity)).toBe(false);
    }
  });
});

describe('rate catalogue permissions', () => {
  it('permits only Admin and Finance to import or manage locations', () => {
    expect(allowedRoles('create', 'rateCatalogue')).toEqual(['Admin', 'Finance']);
    expect(can('create', 'rateCatalogue', { realRole: null })).toBe(false);
    expect(can('create', 'rateCatalogue', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });
});

describe('can() — RBAC matrix (ADR-0016, rbac-visibility.md §K)', () => {
  // ── create ───────────────────────────────────────────────────────────────
  it('AC-CODE-001: manage organisation project numbering = Admin only', () => {
    expect(allowedRoles('manage', 'orgProjectNumbering')).toEqual(['Admin']);
  });

  it('ADR-0016: create project = Admin·Exec·PM (Finance excluded in FE, Engineer no)', () => {
    expect(allowedRoles('create', 'project')).toEqual(['Admin', 'Executive', 'Project Manager']);
  });

  it('ADR-0016: create company = Admin·Exec·PM·Finance (widest write set, no Engineer)', () => {
    expect(allowedRoles('create', 'company')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
  });

  it('ADR-0016: create procurement = ANY member incl. Engineer (requester server-stamped)', () => {
    expect(allowedRoles('create', 'procurement')).toEqual(ALL_ROLES);
  });

  it('AC-SD-001: view incident (the closing-time report) = ANY active member, as the report function allows', () => {
    expect(allowedRoles('view', 'incident')).toEqual(ALL_ROLES);
  });

  it('ADR-0016: create incident = ANY member (reporter server-stamped)', () => {
    expect(allowedRoles('create', 'incident')).toEqual(ALL_ROLES);
  });

  // DD-TASK-8 (#551, migration 0204): Engineer joined this set on 2026-08-24. The exclusion it
  // replaces had NO ruling behind it — it traced to the 0002 bootstrap role list and was copied
  // forward by four migrations — while OD-MTG-1 ruled every role may minute a meeting, whose
  // /action creates a task. Owner ruling 2026-10-23 (migration 0355): Finance creates tasks too,
  // scoped like an Engineer thereafter (policy.task.test.ts).
  it('ADR-0016 + DD-TASK-8 + AC-TASK-FIN-001: create task = every role', () => {
    expect(allowedRoles('create', 'task')).toEqual(ALL_ROLES);
  });

  // ⚑ The edit rule is record-scoped, so a role-list assertion cannot express it: an Engineer may
  // edit a task they created or are assigned, and no other. Both disjuncts are asserted with a
  // DIFFERENT user in each role — a fixture where creator and assignee are the same person cannot
  // tell the two apart, which is exactly how the pgTAP oracle for this first shipped dead.
  it('DD-TASK-8: an Engineer may edit a task they CREATED — and no other, the assignee included', () => {
    const me = 'user-1';
    const other = 'user-2';
    expect(can('edit', 'task', { realRole: 'Engineer', currentUserId: me,
      record: { created_by: me, assignee_id: other } })).toBe(true);
    // ⚑ The ASSIGNEE gets no full-edit affordance: RLS's tasks_update carries no assignee disjunct
    // (the 3-lens review removed it — redundant with tasks_update_own_status, and it bypassed the
    // ClickUp guard). Offering Edit here would promise a write the server refuses; the assignee's
    // affordance is the status control (taskStatus.edit). Looser-than-RLS is never allowed.
    expect(can('edit', 'task', { realRole: 'Engineer', currentUserId: me,
      record: { created_by: other, assignee_id: me } })).toBe(false);
    expect(can('edit', 'task', { realRole: 'Engineer', currentUserId: me,
      record: { created_by: other, assignee_id: other } })).toBe(false);
    // No identity in context ⇒ refuse. Fail closed, never "unknown means yes".
    expect(can('edit', 'task', { realRole: 'Engineer', currentUserId: null,
      record: { created_by: me, assignee_id: me } })).toBe(false);
  });

  it('ADR-0016: create document = Admin·Exec·PM·Finance', () => {
    expect(allowedRoles('create', 'document')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
  });

  it('AC-PF-007(ux): create procFile = Admin·Exec·PM·Finance (writers), Engineer denied', () => {
    expect(allowedRoles('create', 'procFile')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
    expect(can('create', 'procFile', { realRole: 'Engineer' })).toBe(false);
    // delete (archive) shares the same writer set.
    expect(allowedRoles('delete', 'procFile')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
  });

  it('ADR-0016: create user = Admin only', () => {
    expect(allowedRoles('create', 'user')).toEqual(['Admin']);
  });

  it('AC-AU-002: edit user (role/manager) = Admin only', () => {
    expect(allowedRoles('edit', 'user')).toEqual(['Admin']);
  });

  it('AC-AU-002: view user directory = Admin·Exec (Exec read-only, §J); PM/Finance/Engineer no', () => {
    // rbac-visibility §J: Exec can OPEN Administration and SEE a read-only user list.
    expect(allowedRoles('view', 'user')).toEqual(['Admin', 'Executive']);
  });

  // ── archive ────────────────────────────────────────────────────────────
  it('ADR-0016: archive project/company = Admin·Exec only', () => {
    expect(allowedRoles('archive', 'project')).toEqual(['Admin', 'Executive']);
    expect(allowedRoles('archive', 'company')).toEqual(['Admin', 'Executive']);
  });

  it('ADR-0016 + AC-TASK-FIN-001: archive task = Admin·Exec·PM (Finance removed by 0355)', () => {
    expect(allowedRoles('archive', 'task')).toEqual(['Admin', 'Executive', 'Project Manager']);
  });

  // ── delete (hard) ────────────────────────────────────────────────────────
  it('ADR-0016: hard delete of project/company/document/incident = Admin only', () => {
    expect(allowedRoles('delete', 'project')).toEqual(['Admin']);
    expect(allowedRoles('delete', 'company')).toEqual(['Admin']);
    expect(allowedRoles('delete', 'document')).toEqual(['Admin']);
    expect(allowedRoles('delete', 'incident')).toEqual(['Admin']);
  });

  it('ADR-0016: delete task = Admin·Exec·PM', () => {
    expect(allowedRoles('delete', 'task')).toEqual(['Admin', 'Executive', 'Project Manager']);
  });

  it('ADR-0016: procurement has no hard delete (Cancel only) — delete denied for all', () => {
    expect(allowedRoles('delete', 'procurement')).toEqual([]);
  });

  // ── transition (lifecycle / approval — FE shows; RPC is authority) ────────
  it('ADR-0016: project lifecycle transition = Admin·Exec·PM·Finance (the shipped WRITE_ROLES)', () => {
    expect(allowedRoles('transition', 'project')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
  });

  // ── edit budget line item (the shipped budget WRITE_ROLES) ────────────────
  it('ADR-0016: edit budgetLine = Admin·Exec·PM·Finance (Engineer read-only)', () => {
    expect(allowedRoles('edit', 'budgetLine')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
  });

  // ── incident investigate/close workflow (rbac-visibility.md §G) ───────────
  it('AC-IN-007: edit incident (investigate detail) = managers only Admin·Exec·PM (Finance/Engineer no)', () => {
    expect(allowedRoles('edit', 'incident')).toEqual(['Admin', 'Executive', 'Project Manager']);
  });

  it('AC-IN-007: incidentClose transition (Open→Investigating→Closed) = managers only Admin·Exec·PM', () => {
    // Only managers may advance/close; a reporter who is an Engineer can file but not close.
    expect(allowedRoles('transition', 'incidentClose')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
    ]);
    expect(can('transition', 'incidentClose', { realRole: 'Engineer' })).toBe(false);
    expect(can('transition', 'incidentClose', { realRole: 'Finance' })).toBe(false);
  });
});

describe('can() — contract_value SoD branch (ADR-0019, rbac-visibility.md §B2)', () => {
  it('ADR-0016: pre-win contract_value editable by Admin·Exec·PM (Finance/Engineer no)', () => {
    const preWin = { record: { status: 'Negotiation' } };
    expect(allowedRoles('editContractValue', 'project', preWin)).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
    ]);
  });

  it('ADR-0016: on a WON project contract_value SoD restricts edit to Exec·Finance·Admin (PM read-only)', () => {
    const won = { record: { status: 'Won, Pending KoM' } };
    // Admin = break-glass; PM is now read-only; Finance gains the right at the won boundary.
    expect(allowedRoles('editContractValue', 'project', won)).toEqual([
      'Admin',
      'Executive',
      'Finance',
    ]);
    expect(can('editContractValue', 'project', { realRole: 'Project Manager', ...won })).toBe(false);
  });

  it('ADR-0016: every on-hand status (Ongoing/OnHold/CloseOut) is treated as won for the SoD', () => {
    for (const status of ['Ongoing Project', 'On Hold', 'Close Out']) {
      expect(can('editContractValue', 'project', { realRole: 'Project Manager', record: { status } })).toBe(false);
      expect(can('editContractValue', 'project', { realRole: 'Finance', record: { status } })).toBe(true);
    }
  });
});

describe('SP-5 budget activation roles', () => {
  it('allows Finance, Executive, and Admin to activate an unedited draft, and denies PM', () => {
    const draft = {
      record: { status: 'Draft', created_by: 'u2', editor_ids: [] },
      currentUserId: 'u1',
    };
    expect(allowedRoles('transition', 'budgetVersion', draft)).toEqual(['Admin', 'Executive', 'Finance']);
    expect(can('transition', 'budgetVersion', { realRole: 'Project Manager', ...draft })).toBe(false);
  });
});

describe('can() — record-scoped edit (rbac-visibility.md §E2/§F)', () => {
  it('ADR-0016: taskStatus editable by managers OR the assignee Engineer (own task only)', () => {
    // Manager: yes regardless of assignment.
    expect(can('edit', 'taskStatus', { realRole: 'Project Manager' })).toBe(true);
    // Engineer on their OWN task: yes.
    expect(
      can('edit', 'taskStatus', {
        realRole: 'Engineer',
        currentUserId: 'u1',
        record: { assignee_id: 'u1' },
      }),
    ).toBe(true);
    // Engineer on someone else's task: no.
    expect(
      can('edit', 'taskStatus', {
        realRole: 'Engineer',
        currentUserId: 'u1',
        record: { assignee_id: 'u2' },
      }),
    ).toBe(false);
    // Engineer with no record context: no.
    expect(can('edit', 'taskStatus', { realRole: 'Engineer', currentUserId: 'u1' })).toBe(false);
  });
});

describe('can() — milestone RBAC (OD-DEL-7)', () => {
  it('AC-DEL-012: can(\'edit\',\'milestone\') is true for PM and Admin, false for Engineer/Finance/Executive', () => {
    expect(can('edit', 'milestone', { realRole: 'Project Manager' })).toBe(true);
    expect(can('edit', 'milestone', { realRole: 'Admin' })).toBe(true);
    expect(can('edit', 'milestone', { realRole: 'Engineer' })).toBe(false);
    expect(can('edit', 'milestone', { realRole: 'Finance' })).toBe(false);
    expect(can('edit', 'milestone', { realRole: 'Executive' })).toBe(false);
  });

  it('AC-DEL-021: can(\'create\',\'milestone\') and can(\'delete\',\'milestone\') follow the same PM+Admin gate', () => {
    for (const action of ['create', 'delete'] as const) {
      expect(can(action, 'milestone', { realRole: 'Project Manager' })).toBe(true);
      expect(can(action, 'milestone', { realRole: 'Admin' })).toBe(true);
      expect(can(action, 'milestone', { realRole: 'Engineer' })).toBe(false);
      expect(can(action, 'milestone', { realRole: 'Finance' })).toBe(false);
      expect(can(action, 'milestone', { realRole: 'Executive' })).toBe(false);
    }
  });
});

describe('can() — CRM RBAC (W3-CRM)', () => {
  it('AC-CRM-024: create/edit contact = MASTER_DATA (Admin·Exec·PM·Finance), Engineer denied', () => {
    expect(allowedRoles('create', 'contact')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
    expect(allowedRoles('edit', 'contact')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
    expect(can('create', 'contact', { realRole: 'Engineer' })).toBe(false);
  });

  it('AC-CRM-024: view contact = MASTER_DATA (Engineer has no CRM)', () => {
    expect(allowedRoles('view', 'contact')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
  });

  it('AC-CRM-024: archive contact = ARCHIVE_ROLES (Admin·Exec); PM/Finance denied', () => {
    expect(allowedRoles('archive', 'contact')).toEqual(['Admin', 'Executive']);
    expect(can('archive', 'contact', { realRole: 'Project Manager' })).toBe(false);
    expect(can('archive', 'contact', { realRole: 'Executive' })).toBe(true);
  });

  it('AC-CRM-024: delete contact = ADMIN only', () => {
    expect(allowedRoles('delete', 'contact')).toEqual(['Admin']);
    expect(can('delete', 'contact', { realRole: 'Admin' })).toBe(true);
    expect(can('delete', 'contact', { realRole: 'Executive' })).toBe(false);
  });

  it('AC-CRM-025: create contactActivity = MASTER_DATA; Finance allowed, Engineer denied', () => {
    expect(allowedRoles('create', 'contactActivity')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
    expect(can('create', 'contactActivity', { realRole: 'Finance' })).toBe(true);
    expect(can('create', 'contactActivity', { realRole: 'Engineer' })).toBe(false);
  });
});

describe('can() — revenue (P3a) reachability + SoD (owner ruling 2026-07-20)', () => {
  it('AC-ECA-030 pair_invoices on salesInvoice is Admin and Finance only (the RPC re-asserts it)', () => {
    expect(allowedRoles('pair_invoices', 'salesInvoice')).toEqual(['Admin', 'Finance']);
    expect(can('pair_invoices', 'salesInvoice', { realRole: 'Project Manager' })).toBe(false);
    expect(can('pair_invoices', 'salesInvoice', { realRole: null })).toBe(false);
  });
  it('AC-PFIN-009 assign_project on salesInvoice is Admin and Finance only under the real role', () => {
    expect(allowedRoles('assign_project', 'salesInvoice')).toEqual(['Admin', 'Finance']);
    expect(can('assign_project', 'salesInvoice', { realRole: 'Admin', record: { viewOnly: true } })).toBe(true);
    expect(can('assign_project', 'salesInvoice', { realRole: 'Finance', record: { viewOnly: true } })).toBe(true);
    expect(can('assign_project', 'salesInvoice', { realRole: 'Project Manager' })).toBe(false);
    expect(can('assign_project', 'salesInvoice', { realRole: 'Executive' })).toBe(false);
    expect(can('assign_project', 'salesInvoice', { realRole: 'Engineer' })).toBe(false);
    expect(can('assign_project', 'salesInvoice', { realRole: null })).toBe(false);
  });

  it('P3a: create salesInvoice = Finance + Admin (Exec/PM view-only, Engineer denied)', () => {
    expect(allowedRoles('create', 'salesInvoice')).toEqual(['Admin', 'Finance']);
    expect(can('create', 'salesInvoice', { realRole: 'Executive' })).toBe(false);
    expect(can('create', 'salesInvoice', { realRole: 'Project Manager' })).toBe(false);
    expect(can('create', 'salesInvoice', { realRole: 'Engineer' })).toBe(false);
  });

  it('P3a: create incomingPayment = Finance + Admin (Exec/PM view-only, Engineer denied)', () => {
    expect(allowedRoles('create', 'incomingPayment')).toEqual(['Admin', 'Finance']);
    expect(can('create', 'incomingPayment', { realRole: 'Executive' })).toBe(false);
    expect(can('create', 'incomingPayment', { realRole: 'Project Manager' })).toBe(false);
    expect(can('create', 'incomingPayment', { realRole: 'Engineer' })).toBe(false);
  });

  it('P3a: view incomingPayment = MASTER_DATA (mirrors salesInvoice view); Engineer denied', () => {
    expect(allowedRoles('view', 'incomingPayment')).toEqual([
      'Admin',
      'Executive',
      'Project Manager',
      'Finance',
    ]);
    expect(allowedRoles('view', 'incomingPayment')).toEqual(allowedRoles('view', 'salesInvoice'));
  });

  it('P3a: cancel (transition) a sales invoice / incoming payment = Finance + Admin', () => {
    expect(allowedRoles('transition', 'salesInvoice')).toEqual(['Admin', 'Finance']);
    expect(allowedRoles('transition', 'incomingPayment')).toEqual(['Admin', 'Finance']);
  });

  it('#767 AC-DUE-001: recording the received date is its own action, offered to the revenue write set', () => {
    expect(allowedRoles('record_received_date', 'salesInvoice')).toEqual(['Admin', 'Finance']);
  });

  it('AC-EFK-004/005: e-Faktur recording is Admin/Finance-only for sales invoices and vendor bills', () => {
    expect(allowedRoles('record_efaktur', 'salesInvoice')).toEqual(['Admin', 'Finance']);
    expect(allowedRoles('record_efaktur', 'procurementInvoice')).toEqual(['Admin', 'Finance']);
    expect(can('record_efaktur', 'salesInvoice', { realRole: null })).toBe(false);
  });

  it('P3a: no `edit` affordance exists for either revenue entity (no update path is implemented)', () => {
    expect(allowedRoles('edit', 'salesInvoice')).toEqual([]);
    expect(allowedRoles('edit', 'incomingPayment')).toEqual([]);
  });

  it('FR-SAR-195: submit_sales_invoice SoD — the revenue write roles, never the author', () => {
    // Author cannot submit their own draft…
    expect(
      can('submit_sales_invoice', 'salesInvoice', {
        realRole: 'Finance',
        currentUserId: 'u-1',
        record: { author_id: 'u-1' },
      }),
    ).toBe(false);
    // …a different revenue writer can. (Exec/PM are NOT submitters: migration 0114 gates the
    // `submit_sales_invoice` RPC on the owner ruling's Admin+Finance, so offering them the affordance
    // would render a button that 403s.)
    expect(
      allowedRoles('submit_sales_invoice', 'salesInvoice', {
        currentUserId: 'u-2',
        record: { author_id: 'u-1' },
      }),
    ).toEqual(['Admin', 'Finance']);
    // Engineer is never a submitter.
    expect(
      can('submit_sales_invoice', 'salesInvoice', {
        realRole: 'Engineer',
        currentUserId: 'u-2',
        record: { author_id: 'u-1' },
      }),
    ).toBe(false);
  });

  // ── Round-6 re-audit, NIT 1: the affordance must consult the SAME oracle as the DB.
  // 0113 moved the SoD oracle from the last-writer-wins `sales_invoices.author_user_id` scalar to the
  // APPEND-ONLY `sales_invoice_authors` SET. A user who wrote the body earlier but is no longer the
  // current scalar author therefore still gets an ENABLED "Submit" — which 403s on click. Enforcement
  // was right; the affordance lied.
  it('NIT 1: an EARLIER body writer (in the author set, not the current scalar author) gets no Submit affordance', () => {
    expect(
      can('submit_sales_invoice', 'salesInvoice', {
        realRole: 'Finance',
        currentUserId: 'u-1',
        // A co-worker's later edit moved the scalar to u-2; u-1 is still in the append-only set.
        record: { author_id: 'u-2', author_ids: ['u-1', 'u-2'] },
      }),
    ).toBe(false);
  });

  it('NIT 1: a genuine third party (in neither the set nor the scalar) still gets Submit', () => {
    expect(
      can('submit_sales_invoice', 'salesInvoice', {
        realRole: 'Finance',
        currentUserId: 'u-3',
        record: { author_id: 'u-2', author_ids: ['u-1', 'u-2'] },
      }),
    ).toBe(true);
  });

  it('NIT 1: an EMPTY author set + null scalar is refused (the DB fails closed on an unattributable invoice)', () => {
    expect(
      can('submit_sales_invoice', 'salesInvoice', {
        realRole: 'Finance',
        currentUserId: 'u-3',
        record: { author_id: null, author_ids: [] },
      }),
    ).toBe(false);
  });
});

describe('can() — deny-by-default safety', () => {
  it('ADR-0016: a null role is always denied (RLS stays the authority; FE never opens on no role)', () => {
    expect(can('create', 'project', { realRole: null })).toBe(false);
    expect(can('create', 'procurement', { realRole: null })).toBe(false);
  });

  it('ADR-0016: an undefined ctx is denied (no realRole → deny)', () => {
    expect(can('create', 'project')).toBe(false);
  });

  it('ADR-0016: an unknown action/entity combination is denied', () => {
    // @ts-expect-error — exercising the runtime deny-by-default for an unmapped pair
    expect(can('create', 'banana', { realRole: 'Admin' })).toBe(false);
  });
});

describe('can() — integration entity (AC-EAC-003/004, FR-EAC-004)', () => {
  it('AC-EAC-003: can(\'manage\', \'integration\') is true for Admin (UX gate)', () => {
    expect(can('manage', 'integration', { realRole: 'Admin' })).toBe(true);
  });

  it('AC-EAC-004: can(\'manage\', \'integration\') is false for Project Manager (FE stricter than server)', () => {
    expect(can('manage', 'integration', { realRole: 'Project Manager' })).toBe(false);
  });

  it('AC-EAC-004: can(\'manage\', \'integration\') is false for Engineer', () => {
    expect(can('manage', 'integration', { realRole: 'Engineer' })).toBe(false);
  });

  it('AC-EAC-004: can(\'manage\', \'integration\') is false for Executive', () => {
    expect(can('manage', 'integration', { realRole: 'Executive' })).toBe(false);
  });

  it('AC-EAC-004: can(\'manage\', \'integration\') is false for Finance without account context, true with account context (ECA2-T17)', () => {
    expect(can('manage', 'integration', { realRole: 'Finance' })).toBe(false);
    expect(can('manage', 'integration', { realRole: 'Finance', record: { kind: 'party' } })).toBe(false);
    expect(can('manage', 'integration', { realRole: 'Finance', record: { kind: 'account' } })).toBe(true);
  });

  it('AC-EAC-004: can(\'manage\', \'integration\') is false for Operator (server-gated only)', () => {
    // Operator is not in the Role type — server gate via is_operator() RPC
    // FE is stricter than server: only Admin passes can('manage', 'integration')
    // Test a non-Admin role (Project Manager) to verify the FE gate is correct
    expect(can('manage', 'integration', { realRole: 'Project Manager' })).toBe(false);
  });
});

describe('can() — push_timesheet (P3b FR-TSP-011; UX only — approved_timesheet_for_push (0138) + approvalGuard.ts are the enforcement authority)', () => {
  it('AC-TSP-051(ux): the sheet\'s own approved_by (an Engineer-role line manager) may push — NOT narrowed to money-write roles', () => {
    expect(
      can('push_timesheet', 'timesheet', {
        realRole: 'Engineer',
        currentUserId: 'm-1',
        record: { approved_by: 'm-1' },
      }),
    ).toBe(true);
  });

  it('AC-TSP-051(ux): Admin·Executive·Project Manager·Finance may push ANY approved sheet (not just their own approval)', () => {
    for (const realRole of ['Admin', 'Executive', 'Project Manager', 'Finance'] as Role[]) {
      expect(
        can('push_timesheet', 'timesheet', {
          realRole,
          currentUserId: 'someone-else',
          record: { approved_by: 'm-1' },
        }),
      ).toBe(true);
    }
  });

  it('AC-TSP-051(ux): an unrelated Engineer bystander (not the approver, not privileged) is denied', () => {
    expect(
      can('push_timesheet', 'timesheet', {
        realRole: 'Engineer',
        currentUserId: 'bystander-1',
        record: { approved_by: 'm-1' },
      }),
    ).toBe(false);
  });

  it('AC-TSP-051(ux): with no record context (approved_by unknown) a non-privileged role is denied (fail closed)', () => {
    expect(can('push_timesheet', 'timesheet', { realRole: 'Engineer', currentUserId: 'm-1' })).toBe(
      false,
    );
  });

  it('AC-TSP-051(ux): a null role is always denied', () => {
    expect(can('push_timesheet', 'timesheet', { realRole: null })).toBe(false);
  });
});

/**
 * ⚑ MED-2 (money-safety audit round 6) — releasing a `held` money command re-opens the door to an ERP
 * write, so it carries the same Admin-only gate as the RPC that performs it (`release_outbox_hold`,
 * mig 0137 §4, which re-asserts org + Admin + active membership under SECURITY DEFINER). UX ONLY: the
 * RPC is the enforcement authority and the FE is never allowed to be looser than it.
 */
describe('can() — manage a held ERP push (MED-2; UX only — release_outbox_hold (0137) is the authority)', () => {
  it('MED-2 Admin may release a held push', () => {
    expect(can('manage', 'pushHold', { realRole: 'Admin' })).toBe(true);
  });

  it('MED-2 every non-Admin role is denied — a hold is cleared by a named human with the authority to', () => {
    for (const realRole of ['Executive', 'Project Manager', 'Finance', 'Engineer'] as Role[]) {
      expect(can('manage', 'pushHold', { realRole })).toBe(false);
    }
  });

  it('MED-2 a null role is always denied', () => {
    expect(can('manage', 'pushHold', { realRole: null })).toBe(false);
  });
});

describe('can() — resolve a held Odoo payment (AC-OPP-082; UX only — resolve_held_outbox_command (0508) is the authority)', () => {
  it('AC-OPP-082 Admin and Finance may resolve, on their real role', () => {
    expect(can('resolve', 'odooHeldCommand', { realRole: 'Admin' })).toBe(true);
    expect(can('resolve', 'odooHeldCommand', { realRole: 'Finance' })).toBe(true);
  });

  it('AC-OPP-082 every other role and a null role is denied', () => {
    for (const realRole of ['Executive', 'Project Manager', 'Engineer', null] as Array<Role | null>) {
      expect(can('resolve', 'odooHeldCommand', { realRole })).toBe(false);
    }
  });

  it('AC-OPP-082 an impersonating Admin is view-only', () => {
    expect(can('resolve', 'odooHeldCommand', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });
});

describe('can() — confirm_employee_link (P3b OQ-TSP-10(C); UX only — confirm_erp_employee_link (0111/0141) is the enforcement authority)', () => {
  it('AC-TSP-092(ux): Admin may confirm a proposed Employee link', () => {
    expect(can('confirm_employee_link', 'employeeLink', { realRole: 'Admin' })).toBe(true);
  });

  it('AC-TSP-092(ux): every non-Admin role is denied (identity re-pointing is Admin-only)', () => {
    for (const realRole of ['Executive', 'Project Manager', 'Finance', 'Engineer'] as Role[]) {
      expect(can('confirm_employee_link', 'employeeLink', { realRole })).toBe(false);
    }
  });

  it('AC-TSP-092(ux): a null role is always denied', () => {
    expect(can('confirm_employee_link', 'employeeLink', { realRole: null })).toBe(false);
  });
});
describe('can() — workOrder (#566; migrations 0193/0197 are the enforcement authority)', () => {
  const WRITE_FOUR: Role[] = ['Admin', 'Executive', 'Project Manager', 'Finance'];

  it('every role reads work orders — work_orders_select carries no role clause at all', () => {
    expect(allowedRoles('view', 'workOrder')).toEqual(ALL_ROLES);
  });

  it('create mirrors work_orders_insert: Admin·Exec·PM·Finance, Engineer excluded', () => {
    expect(allowedRoles('create', 'workOrder')).toEqual(WRITE_FOUR);
  });

  it('transition mirrors transition_work_order’s coarse role gate', () => {
    expect(allowedRoles('transition', 'workOrder')).toEqual(WRITE_FOUR);
  });

  it('AC-WOR-001 reopen is Admin-only on Closed work orders without a confirmed final acceptance', () => {
    expect(allowedRoles('reopen', 'workOrder', { record: { status: 'Closed', closing_acceptance_id: null } })).toEqual(['Admin']);
    expect(allowedRoles('reopen', 'workOrder', { record: { status: 'Closed', closing_acceptance_id: 'bast-1' } })).toEqual([]);
    for (const status of ['Draft', 'Issued', 'Cancelled']) {
      expect(allowedRoles('reopen', 'workOrder', { record: { status, closing_acceptance_id: null } })).toEqual([]);
    }
    expect(allowedRoles('reopen', 'workOrder')).toEqual([]);
  });

  it('edit is offered on a Draft only — the whole body freezes once the row is issued (DD-WO-5)', () => {
    expect(allowedRoles('edit', 'workOrder', { record: { status: 'Draft' } })).toEqual(WRITE_FOUR);
    for (const status of ['Issued', 'Closed', 'Cancelled']) {
      expect(allowedRoles('edit', 'workOrder', { record: { status } })).toEqual([]);
    }
  });

  it('setValue is offered on a Draft only, to the pipeline-value roles (rank ≥ PM)', () => {
    expect(allowedRoles('setValue', 'workOrder', { record: { status: 'Draft' } })).toEqual(
      WRITE_FOUR,
    );
    expect(allowedRoles('setValue', 'workOrder', { record: { status: 'Issued' } })).toEqual([]);
  });

  it('a missing record fails closed — no status means no proof the row is still a Draft', () => {
    expect(allowedRoles('edit', 'workOrder')).toEqual([]);
    expect(allowedRoles('setValue', 'workOrder')).toEqual([]);
  });

  it('there is no delete — Cancel is the soft-delete, and no DELETE grant exists', () => {
    expect(allowedRoles('delete', 'workOrder', { record: { status: 'Draft' } })).toEqual([]);
  });

  it('a null role is denied every work-order action', () => {
    for (const action of ['view', 'create', 'edit', 'setValue', 'transition'] as const) {
      expect(can(action, 'workOrder', { realRole: null, record: { status: 'Draft' } })).toBe(false);
    }
  });
});

it('AC-TAG-001 project classification option administration is Admin-only', () => {
  expect(allowedRoles('manage', 'orgProjectClassification')).toEqual(['Admin']);
  expect(allowedRoles('manage', 'orgStageNames')).toEqual(['Admin']);
});

it('AC-TWM-015 a bill\'s match is read by Admin, Executive, Project Manager and Finance; only Admin and Finance approve an exception', () => {
  expect(allowedRoles('view', 'billMatch')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
  expect(allowedRoles('approve', 'billMatch')).toEqual(['Admin', 'Finance']);
});

it('AC-TWM-022 the match setting is kept by an Admin only; the line editors by Admin, Executive, Project Manager and Finance', () => {
  expect(allowedRoles('manage', 'threeWayMatchSettings')).toEqual(['Admin']);
  expect(allowedRoles('edit', 'billMatch')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
});

it('AC-WCA-017 the cost discipline list is kept by an Admin only (0950 RLS is the authority)', () => {
  for (const action of ['create', 'edit', 'archive'] as const) expect(allowedRoles(action, 'costDiscipline')).toEqual(['Admin']);
});

it('AC-CAT-014 cost attribution rules are managed by Finance and Admin only (RPCs are the authority)', () => {
  expect(allowedRoles('manage', 'costAttribution')).toEqual(['Admin', 'Finance']);
  expect(can('manage', 'costAttribution', { realRole: null })).toBe(false);
});

it('AC-WPVA-001/015 work-order plan figures: four money roles; the shared-cost split: Admin, Executive, Finance only', () => {
  expect(allowedRoles('manage', 'workOrderPlan')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
  expect(allowedRoles('view', 'workOrderPlan')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
  expect(allowedRoles('manage', 'sharedCostSplit')).toEqual(['Admin', 'Executive', 'Finance']);
  expect(can('manage', 'sharedCostSplit', { realRole: 'Project Manager' })).toBe(false);
});

describe('can() — work-order sections (#2576)', () => {
  const open = (extra = {}) => ({ record: { status: 'Issued', ...extra } });
  it('AC-WOS-016 structure and plan: the four plan-writing roles only; an Engineer or a null role never', () => {
    for (const role of ['Admin', 'Executive', 'Finance', 'Project Manager'] as const) {
      for (const action of ['create', 'edit', 'archive', 'set_plan'] as const) {
        expect(can(action, 'workOrderSection', { realRole: role, ...open() })).toBe(true);
      }
    }
    for (const action of ['create', 'edit', 'archive', 'set_plan', 'delete', 'set_readiness'] as const) {
      expect(can(action, 'workOrderSection', { realRole: 'Engineer', ...open() })).toBe(false);
      expect(can(action, 'workOrderSection', { realRole: null, ...open() })).toBe(false);
    }
    expect(allowedRoles('view', 'workOrderSection')).toEqual(ALL_ROLES);
  });
  it('AC-WOS-007 delete is Admin only', () => {
    expect(can('delete', 'workOrderSection', { realRole: 'Admin', ...open() })).toBe(true);
    expect(can('delete', 'workOrderSection', { realRole: 'Project Manager', ...open() })).toBe(false);
  });
  it('AC-WOS-015 the foreman may set readiness on their own section only', () => {
    const asForeman = (foreman: string) => ({ realRole: 'Engineer' as const, currentUserId: 'u1', ...open({ foreman_id: foreman }) });
    expect(can('set_readiness', 'workOrderSection', asForeman('u1'))).toBe(true);
    expect(can('set_readiness', 'workOrderSection', asForeman('u2'))).toBe(false);
    expect(can('edit', 'workOrderSection', asForeman('u1'))).toBe(false);
    expect(can('set_plan', 'workOrderSection', asForeman('u1'))).toBe(false);
  });
  it('AC-WOS-005 a cancelled work order freezes everything; a closed one allows readiness and archive only', () => {
    const cancelled = { realRole: 'Project Manager' as const, ...open({ status: 'Cancelled' }) };
    const closed = { realRole: 'Project Manager' as const, ...open({ status: 'Closed' }) };
    for (const action of ['create', 'edit', 'archive', 'set_plan', 'set_readiness'] as const) expect(can(action, 'workOrderSection', cancelled)).toBe(false);
    expect(can('create', 'workOrderSection', closed)).toBe(false);
    expect(can('edit', 'workOrderSection', closed)).toBe(false);
    expect(can('archive', 'workOrderSection', closed)).toBe(true);
    expect(can('set_readiness', 'workOrderSection', closed)).toBe(true);
  });
  it('view-as is view-only: no write affordance', () => {
    expect(can('edit', 'workOrderSection', { realRole: 'Admin', record: { status: 'Issued', viewOnly: true } })).toBe(false);
  });
});

describe('can() — JISDOR FX maintenance authority', () => {
  it('AC-FX-009/010 Finance and Admin may view/upload; only Admin may manually create/edit', () => {
    expect(allowedRoles('view', 'fxRate')).toEqual(['Admin', 'Finance']);
    expect(allowedRoles('upload', 'fxRate')).toEqual(['Admin', 'Finance']);
    expect(allowedRoles('create', 'fxRate')).toEqual(['Admin']);
    expect(allowedRoles('edit', 'fxRate')).toEqual(['Admin']);
    expect(can('view', 'fxRate', { realRole: null })).toBe(false);
    expect(can('upload', 'fxRate', { realRole: null })).toBe(false);
  });

  it('AC-FX-009 view-as context denies all FX writes', () => {
    for (const action of ['upload', 'create', 'edit'] as const) {
      expect(can(action, 'fxRate', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
    }
  });
});

describe('can() — expenseClaim (#775; migration 0247 is the enforcement authority)', () => {
  it('AC-EXP-054 every role may view and raise their own claims', () => {
    expect(allowedRoles('view', 'expenseClaim')).toEqual(ALL_ROLES);
    expect(allowedRoles('create', 'expenseClaim')).toEqual(ALL_ROLES);
  });
  it('AC-EXP-054 only the claimant edits, and only while Draft or Rejected', () => {
    const own = (status: string) => ({ currentUserId: 'u1', record: { claimant_id: 'u1', status } });
    expect(allowedRoles('edit', 'expenseClaim', own('Draft'))).toEqual(ALL_ROLES);
    expect(allowedRoles('edit', 'expenseClaim', own('Rejected'))).toEqual(ALL_ROLES);
    expect(allowedRoles('edit', 'expenseClaim', own('Submitted'))).toEqual([]);
    expect(allowedRoles('edit', 'expenseClaim', { currentUserId: 'u2', record: { claimant_id: 'u1', status: 'Draft' } })).toEqual([]);
  });
});

describe('can() — site imprest (#1515; RLS and the 0422-0424 RPCs are the authority)', () => {
  it('AC-IMP-085 an Engineer cannot view a float, plan or replenishment', () => {
    for (const e of ['imprestFloat', 'imprestPlan', 'imprestReplenishment'] as const) {
      expect(allowedRoles('view', e)).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
    }
  });
  it('AC-IMP-085 only Admin and Finance create a float', () => {
    expect(allowedRoles('create', 'imprestFloat')).toEqual(['Admin', 'Finance']);
    expect(allowedRoles('edit', 'imprestFloat')).toEqual(['Admin', 'Finance']);
  });
  it('AC-IMP-085 approval rank creates a plan; nobody creates a replenishment by policy (identity-gated RPC)', () => {
    expect(allowedRoles('create', 'imprestPlan')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
    expect(allowedRoles('create', 'imprestReplenishment')).toEqual([]);
  });
});

describe('can() — ERPNext document links (FR-PFE-020/031; link_erp_purchase_documents / unlink_erp_purchase_document are the authority)', () => {
  it('FR-PFE-020: Admin, Executive, Project Manager and Finance may link; an Engineer may not', () => {
    expect(allowedRoles('create', 'erpPurchaseLink')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
  });
  it('FR-PFE-031: only Admin and Finance may unlink', () => {
    expect(allowedRoles('delete', 'erpPurchaseLink')).toEqual(['Admin', 'Finance']);
  });
});

describe('can() — subcontract acceptance, caps and variations (#1513; server RPCs/RLS are the authority)', () => {
  it('FR-SCA-001 subcontractLines edit is allowed for Admin, Finance and Project Manager only', () => {
    expect(allowedRoles('edit', 'subcontractLines')).toEqual(['Admin', 'Project Manager', 'Finance']);
    expect(can('edit', 'subcontractLines', { realRole: 'Executive' })).toBe(false);
    expect(can('edit', 'subcontractLines', { realRole: 'Engineer' })).toBe(false);
    expect(can('edit', 'subcontractLines', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });

  it('FR-SCA-010 subcontractAcceptance prepare mirrors may_record_project_progress (Admin/Executive/Finance or project PM)', () => {
    expect(can('prepare', 'subcontractAcceptance', { realRole: 'Admin' })).toBe(true);
    expect(can('prepare', 'subcontractAcceptance', { realRole: 'Executive' })).toBe(true);
    expect(can('prepare', 'subcontractAcceptance', { realRole: 'Finance' })).toBe(true);

    // Project Manager only on projects they manage
    expect(
      can('prepare', 'subcontractAcceptance', {
        realRole: 'Project Manager',
        currentUserId: 'pm-1',
        record: { project_manager_id: 'pm-1' },
      }),
    ).toBe(true);
    expect(
      can('prepare', 'subcontractAcceptance', {
        realRole: 'Project Manager',
        currentUserId: 'pm-2',
        record: { project_manager_id: 'pm-1' },
      }),
    ).toBe(false);
    expect(
      can('prepare', 'subcontractAcceptance', {
        realRole: 'Project Manager',
        currentUserId: 'pm-1',
        record: {},
      }),
    ).toBe(false);
    expect(can('prepare', 'subcontractAcceptance', { realRole: 'Project Manager' })).toBe(false);

    // Engineer is always excluded
    expect(
      can('prepare', 'subcontractAcceptance', {
        realRole: 'Engineer',
        currentUserId: 'eng-1',
        record: { project_manager_id: 'eng-1' },
      }),
    ).toBe(false);

    // viewOnly refuses
    expect(can('prepare', 'subcontractAcceptance', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
    expect(
      can('prepare', 'subcontractAcceptance', {
        realRole: 'Project Manager',
        currentUserId: 'pm-1',
        record: { project_manager_id: 'pm-1', viewOnly: true },
      }),
    ).toBe(false);
  });

  it('FR-SCA-011 subcontractAcceptance confirm is allowed for Admin and Finance only', () => {
    expect(allowedRoles('confirm', 'subcontractAcceptance')).toEqual(['Admin', 'Finance']);
    expect(can('confirm', 'subcontractAcceptance', { realRole: 'Executive' })).toBe(false);
    expect(can('confirm', 'subcontractAcceptance', { realRole: 'Project Manager' })).toBe(false);
    expect(can('confirm', 'subcontractAcceptance', { realRole: 'Engineer' })).toBe(false);
    expect(can('confirm', 'subcontractAcceptance', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });

  it('FR-SCA-030 poVariation request admits Master Data roles or the purchase requester', () => {
    // Master data roles (Admin, Executive, Project Manager, Finance) are allowed
    expect(allowedRoles('request', 'poVariation')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);

    // Excluded role Engineer -> false without requester match
    expect(can('request', 'poVariation', { realRole: 'Engineer' })).toBe(false);
    expect(
      can('request', 'poVariation', {
        realRole: 'Engineer',
        currentUserId: 'eng-2',
        record: { requested_by_id: 'eng-1' },
      }),
    ).toBe(false);

    // Requester match admits any active role
    expect(
      can('request', 'poVariation', {
        realRole: 'Engineer',
        currentUserId: 'eng-1',
        record: { requested_by_id: 'eng-1' },
      }),
    ).toBe(true);

    // viewOnly refuses
    expect(can('request', 'poVariation', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
    expect(
      can('request', 'poVariation', {
        realRole: 'Engineer',
        currentUserId: 'eng-1',
        record: { requested_by_id: 'eng-1', viewOnly: true },
      }),
    ).toBe(false);
  });

  it('FR-SCA-031 poVariation decide is allowed for Admin, Executive, Project Manager and Finance', () => {
    expect(allowedRoles('decide', 'poVariation')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
    expect(can('decide', 'poVariation', { realRole: 'Engineer' })).toBe(false);
    expect(can('decide', 'poVariation', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });

  it('FR-SCA-032 poVariation revise is allowed for Admin, Finance and Project Manager only', () => {
    expect(allowedRoles('revise', 'poVariation')).toEqual(['Admin', 'Project Manager', 'Finance']);
    expect(can('revise', 'poVariation', { realRole: 'Executive' })).toBe(false);
    expect(can('revise', 'poVariation', { realRole: 'Engineer' })).toBe(false);
    expect(can('revise', 'poVariation', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });

  it('FR-SCA-040 poVariation link is allowed for Admin, Finance and Project Manager only', () => {
    expect(allowedRoles('link', 'poVariation')).toEqual(['Admin', 'Project Manager', 'Finance']);
    expect(can('link', 'poVariation', { realRole: 'Executive' })).toBe(false);
    expect(can('link', 'poVariation', { realRole: 'Engineer' })).toBe(false);
    expect(can('link', 'poVariation', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });

  it('refuses every new subcontract write action when viewOnly is true', () => {
    const cases: [Parameters<typeof can>[0], Parameters<typeof can>[1], Record<string, unknown>][] = [
      ['edit', 'subcontractLines', {}],
      ['prepare', 'subcontractAcceptance', { currentUserId: 'adm-1' }],
      ['confirm', 'subcontractAcceptance', {}],
      ['request', 'poVariation', {}],
      ['decide', 'poVariation', {}],
      ['revise', 'poVariation', {}],
      ['link', 'poVariation', {}],
    ];
    for (const [action, entity, extra] of cases) {
      expect(can(action, entity, { realRole: 'Admin', ...extra, record: { viewOnly: true } })).toBe(false);
      expect(can(action, entity, { realRole: 'Admin', ...extra })).toBe(true);
    }
  });
});

describe('can() — equipment usage and costing (#1519; transition_equipment_usage / save_equipment_costing are the authority)', () => {
  it('AC-EQU-017 the author never transitions their own entry, even as Admin', () => {
    for (const realRole of ALL_ROLES) {
      expect(can('transition', 'equipmentUsage', {
        realRole, currentUserId: 'u1', record: { author_id: 'u1', project_manager_id: 'u2' },
      })).toBe(false);
    }
  });

  it('AC-EQU-017 a Project Manager transitions only on a project they manage; other approvers do not need one', () => {
    const ctx = (project_manager_id: string | null) => ({ currentUserId: 'u1', record: { author_id: 'u2', project_manager_id } });
    expect(can('transition', 'equipmentUsage', { realRole: 'Project Manager', ...ctx('u1') })).toBe(true);
    expect(can('transition', 'equipmentUsage', { realRole: 'Project Manager', ...ctx('u9') })).toBe(false);
    expect(can('transition', 'equipmentUsage', { realRole: 'Project Manager', ...ctx(null) })).toBe(false);
    for (const realRole of ['Admin', 'Executive', 'Finance'] as const) {
      expect(can('transition', 'equipmentUsage', { realRole, ...ctx('u9') })).toBe(true);
    }
  });

  it('AC-EQU-017 an Engineer cannot approve, and reads no other member\'s usage or any amount', () => {
    expect(can('transition', 'equipmentUsage', { realRole: 'Engineer', currentUserId: 'u1', record: { author_id: 'u2' } })).toBe(false);
    expect(allowedRoles('view', 'equipmentUsage')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
    expect(allowedRoles('view', 'equipmentCosting')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
  });

  it('AC-EQU-017 an Engineer reads only their own usage entry', () => {
    expect(can('view', 'equipmentUsage', {
      realRole: 'Engineer', currentUserId: 'u1', record: { author_id: 'u1' },
    })).toBe(true);
    expect(can('view', 'equipmentUsage', {
      realRole: 'Engineer', currentUserId: 'u1', record: { author_id: 'u2' },
    })).toBe(false);
    expect(can('view', 'equipmentUsage', { realRole: 'Engineer', currentUserId: 'u1' })).toBe(false);
  });

  it('AC-EQU-017 view-as context hides every equipment write affordance', () => {
    for (const action of ['create', 'edit', 'delete'] as const) {
      expect(can(action, 'equipmentAsset', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
    }
    expect(can('create', 'equipmentUsage', { realRole: 'Engineer', record: { viewOnly: true } })).toBe(false);
    expect(can('transition', 'equipmentUsage', {
      realRole: 'Admin', currentUserId: 'u1', record: { author_id: 'u2', viewOnly: true },
    })).toBe(false);
    expect(can('manage', 'equipmentCosting', { realRole: 'Finance', record: { viewOnly: true } })).toBe(false);
  });

  it('AC-EQU-017 everyone logs usage; only Admin and PM keep the asset reference', () => {
    expect(allowedRoles('create', 'equipmentUsage')).toEqual(ALL_ROLES);
    expect(allowedRoles('view', 'equipmentAsset')).toEqual(ALL_ROLES);
    expect(allowedRoles('create', 'equipmentAsset')).toEqual(['Admin', 'Project Manager']);
    expect(allowedRoles('edit', 'equipmentAsset')).toEqual(['Admin', 'Project Manager']);
    expect(allowedRoles('delete', 'equipmentAsset')).toEqual(['Admin']);
  });

  it('AC-EAV-018 status and proof: the field role and managers; rental terms and the invoice check read: Admin, Finance and the equipment manager; a stated reason: Admin and Finance', () => {
    expect(allowedRoles('create', 'equipmentAvailability')).toEqual(['Admin', 'Project Manager', 'Engineer']);
    expect(allowedRoles('manage', 'equipmentAvailability')).toEqual(['Admin', 'Project Manager', 'Finance']);
    expect(allowedRoles('configure', 'equipmentAvailability')).toEqual(['Admin', 'Project Manager']);
    expect(allowedRoles('approve', 'equipmentAvailability')).toEqual(['Admin', 'Finance']);
    expect(can('approve', 'equipmentAvailability', { realRole: 'Executive' })).toBe(false);
    expect(can('manage', 'equipmentAvailability', { realRole: 'Engineer' })).toBe(false);
    expect(can('create', 'equipmentAvailability', { realRole: 'Finance' })).toBe(false);
    expect(can('create', 'equipmentAvailability', { realRole: 'Engineer', record: { viewOnly: true } })).toBe(false); // view-as is read-only
  });

  it('AC-EQM-006 rental terms, working hours and targets: the Equipment Manager job role, or a Project Manager with no job role; other job roles are refused', () => {
    const asPm = (builtInRoleKey: string | null) => ({ realRole: 'Project Manager' as const, builtInRoleKey });
    for (const action of ['manage', 'configure'] as const) {
      expect(can(action, 'equipmentAvailability', asPm(null))).toBe(true);
      expect(can(action, 'equipmentAvailability', asPm('equipment_manager'))).toBe(true);
      expect(can(action, 'equipmentAvailability', asPm('safety_manager'))).toBe(false);
      expect(can(action, 'equipmentAvailability', asPm('hr_manager'))).toBe(false);
      expect(can(action, 'equipmentAvailability', { realRole: 'Admin', builtInRoleKey: 'hr_manager' })).toBe(true);
      expect(can(action, 'equipmentAvailability', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
    }
    expect(can('manage', 'equipmentAvailability', { realRole: 'Finance' })).toBe(true);
    expect(can('configure', 'equipmentAvailability', { realRole: 'Finance' })).toBe(false);
  });

  it('DD-R1124-17 the Equipment Officer job role enters and edits rental terms; an Engineer without it, and another job role, do not', () => {
    expect(can('manage', 'equipmentAvailability', { realRole: 'Engineer', builtInRoleKey: 'equipment_officer' })).toBe(true);
    expect(can('manage', 'equipmentAvailability', { realRole: 'Engineer', builtInRoleKey: 'equipment_officer', record: { viewOnly: true } })).toBe(false);
    expect(can('manage', 'equipmentAvailability', { realRole: 'Engineer', builtInRoleKey: 'storekeeper' })).toBe(false);
    // the officer's terms right covers a rented machine only: an owned one is not offered the form, an Admin still is
    expect(can('manage', 'equipmentAvailability', { realRole: 'Engineer', builtInRoleKey: 'equipment_officer', record: { ownership: 'owned' } })).toBe(false);
    expect(can('manage', 'equipmentAvailability', { realRole: 'Engineer', builtInRoleKey: 'equipment_officer', record: { ownership: 'rented' } })).toBe(true);
    expect(can('manage', 'equipmentAvailability', { realRole: 'Admin', record: { ownership: 'owned' } })).toBe(true);
    expect(can('configure', 'equipmentAvailability', { realRole: 'Engineer', builtInRoleKey: 'equipment_officer' })).toBe(false);
  });

  it('AC-EQU-017 only Admin and Finance set what an hour is worth — never a PM or an Executive', () => {
    expect(allowedRoles('manage', 'equipmentCosting')).toEqual(['Admin', 'Finance']);
    expect(can('manage', 'equipmentCosting', { realRole: 'Project Manager' })).toBe(false);
    expect(can('manage', 'equipmentCosting', { realRole: 'Executive' })).toBe(false);
    for (const entity of ['equipmentAsset', 'equipmentUsage', 'equipmentCosting'] as const) {
      expect(can('view', entity, { realRole: null })).toBe(false);
      expect(can('manage', entity, { realRole: null })).toBe(false);
    }
  });
});

describe('can() — the Odoo register and maintenance entities (#1511 F5; UX mirror of D7 — dispatch and 0797 are the authority)', () => {
  it('F5-T4 only an Admin or Project Manager changes the register (equipmentRegister mirrors FR-OFM-033)', () => {
    expect(allowedRoles('create', 'equipmentRegister')).toEqual(['Admin', 'Project Manager']);
    expect(allowedRoles('edit', 'equipmentRegister')).toEqual(['Admin', 'Project Manager']);
    expect(can('create', 'equipmentRegister', { realRole: 'Finance' })).toBe(false);
    expect(can('edit', 'equipmentRegister', { realRole: 'Engineer' })).toBe(false);
    expect(can('create', 'equipmentRegister', { realRole: 'Admin' })).toBe(true);
    expect(can('edit', 'equipmentRegister', { realRole: 'Project Manager' })).toBe(true);
  });

  it('F5-T4 every active role records maintenance; nobody records it while viewing as', () => {
    for (const action of ['create', 'edit'] as const) {
      expect(allowedRoles(action, 'maintenance')).toEqual(ALL_ROLES);
      for (const realRole of ALL_ROLES) expect(can(action, 'maintenance', { realRole })).toBe(true);
      for (const realRole of ALL_ROLES) {
        expect(can(action, 'maintenance', { realRole, record: { viewOnly: true } })).toBe(false);
      }
    }
  });

  it('F5-T4 a view-as session hides every register write affordance', () => {
    for (const action of ['create', 'edit'] as const) {
      expect(can(action, 'equipmentRegister', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
    }
    expect(can('create', 'equipmentRegister', { realRole: null })).toBe(false);
    expect(can('edit', 'maintenance', { realRole: null })).toBe(false);
  });
});

describe('can() — time-and-materials rate card and sign-off (#1514 T7; the 0515-0517 RPCs are the authority)', () => {
  it('T7.2 setting a rate is Admin or Finance — never an Executive or a PM, mirroring save/end_contract_rate_line', () => {
    expect(allowedRoles('manage', 'tmRate')).toEqual(['Admin', 'Finance']);
    expect(can('manage', 'tmRate', { realRole: 'Project Manager', currentUserId: 'u1', record: { project_manager_id: 'u1' } })).toBe(false);
    expect(can('manage', 'tmRate', { realRole: 'Executive' })).toBe(false);
    expect(can('manage', 'tmRate', { realRole: null })).toBe(false);
    expect(can('manage', 'tmRate')).toBe(false);
  });

  it('T7.2 view-as hides the rate-card write affordance', () => {
    expect(can('manage', 'tmRate', { realRole: 'Finance', record: { viewOnly: true } })).toBe(false);
  });

  it('T7.2 preparing a claim follows may_record_project_progress: Finance rank and above, or the project\'s own PM', () => {
    // Without a project context a PM cannot be shown the affordance (deny-by-default), the same as projectProgress.edit.
    expect(allowedRoles('prepare', 'tmClaim')).toEqual(['Admin', 'Executive', 'Finance']);
    const pm = (project_manager_id: string) => ({ currentUserId: 'u1', record: { project_manager_id } });
    expect(can('prepare', 'tmClaim', { realRole: 'Project Manager', ...pm('u1') })).toBe(true);
    expect(can('prepare', 'tmClaim', { realRole: 'Project Manager', ...pm('u9') })).toBe(false);
    // an Engineer records hours; they never prepare a claim
    expect(can('prepare', 'tmClaim', { realRole: 'Engineer', currentUserId: 'u1', record: { project_manager_id: 'u1' } })).toBe(false);
    expect(can('prepare', 'tmClaim', { realRole: null })).toBe(false);
  });

  it('T7.2 view-as hides assembling, deselecting and preparing', () => {
    expect(can('prepare', 'tmClaim', { realRole: 'Finance', record: { viewOnly: true } })).toBe(false);
  });

  it('T7.2 confirming a sign-off is Admin or Finance and refused for the preparer (FR-TM-022)', () => {
    expect(allowedRoles('confirm', 'tmSignoff', { currentUserId: 'confirmer' })).toEqual(['Admin', 'Finance']);
    for (const realRole of ['Admin', 'Finance'] as const) {
      expect(can('confirm', 'tmSignoff', { realRole, currentUserId: 'u1', record: { preparedBy: 'u1' } })).toBe(false);
      expect(can('confirm', 'tmSignoff', { realRole, currentUserId: 'u1', record: { prepared_by: 'u1' } })).toBe(false);
      expect(can('confirm', 'tmSignoff', { realRole, currentUserId: 'u2', record: { preparedBy: 'u1' } })).toBe(true);
    }
    // a PM assembles and prepares; they never confirm — the 0517 RPC refuses them outright
    expect(can('confirm', 'tmSignoff', { realRole: 'Project Manager', currentUserId: 'u2', record: { preparedBy: 'u1' } })).toBe(false);
    expect(can('confirm', 'tmSignoff', { realRole: 'Engineer', currentUserId: 'u2', record: { preparedBy: 'u1' } })).toBe(false);
    expect(can('confirm', 'tmSignoff', { realRole: 'Executive', currentUserId: 'u2', record: { preparedBy: 'u1' } })).toBe(false);
    expect(can('confirm', 'tmSignoff', { realRole: null })).toBe(false);
  });

  it('T7.2 the SECOND SoD identity is mirrored too: the sign-off preparer never confirms their own sign-off', () => {
    // 0517 `confirm_tm_signoff` refuses when the actor is `prepared_by` OR `signoff_prepared_by`. Finance F1 prepares
    // the sign-off on a claim the PM assembled: F1 is not the assembler, but IS the sign-off preparer.
    for (const realRole of ['Admin', 'Finance'] as const) {
      expect(can('confirm', 'tmSignoff', {
        realRole, currentUserId: 'F1', record: { prepared_by: 'pm1', signoff_prepared_by: 'F1' },
      })).toBe(false);
      expect(can('confirm', 'tmSignoff', {
        realRole, currentUserId: 'F1', record: { preparedBy: 'pm1', signoffPreparedBy: 'F1' },
      })).toBe(false);
      // a third person confirms it, exactly as the RPC allows
      expect(can('confirm', 'tmSignoff', {
        realRole, currentUserId: 'F2', record: { prepared_by: 'pm1', signoff_prepared_by: 'F1' },
      })).toBe(true);
    }
  });

  it('T7.2 the sole_operator path is reachable: an organisation\'s one active member confirms their own sign-off', () => {
    // 0517:243-250 — the SoD refusal has exactly one exception (the 0298 sole-active-member predicate), and the RPC
    // accepts it with basis 'sole_operator'. Hiding the affordance would dead-end that org's revenue.
    for (const realRole of ['Admin', 'Finance'] as const) {
      expect(can('confirm', 'tmSignoff', {
        realRole, currentUserId: 'u1', record: { prepared_by: 'u1', sole_active_member: true },
      })).toBe(true);
      expect(can('confirm', 'tmSignoff', {
        realRole, currentUserId: 'u1', record: { signoff_prepared_by: 'u1', soleActiveMember: true },
      })).toBe(true);
      // the flag does not widen the ROLE gate, and a view-as session still hides it
      expect(can('confirm', 'tmSignoff', {
        realRole: 'Project Manager', currentUserId: 'u1', record: { prepared_by: 'u1', sole_active_member: true },
      })).toBe(false);
      expect(can('confirm', 'tmSignoff', {
        realRole, currentUserId: 'u1', record: { prepared_by: 'u1', sole_active_member: true, viewOnly: true },
      })).toBe(false);
      // and it is the exception, not the rule: the same person WITHOUT the flag stays refused
      expect(can('confirm', 'tmSignoff', { realRole, currentUserId: 'u1', record: { prepared_by: 'u1' } })).toBe(false);
    }
  });

  it('T7.2 an unknown preparer on the record never blocks the confirmer, and a missing user id denies', () => {
    expect(can('confirm', 'tmSignoff', { realRole: 'Finance', currentUserId: 'u2', record: {} })).toBe(true);
    expect(can('confirm', 'tmSignoff', { realRole: 'Finance', record: { preparedBy: 'u1' } })).toBe(false);
    expect(can('confirm', 'tmSignoff', { realRole: 'Finance', currentUserId: 'u1', record: { preparedBy: 'u1', viewOnly: true } })).toBe(false);
  });
});

describe('#895 manual journals: the desk and the second approver', () => {
  const ctxFor = (realRole: Role | null, record: Record<string, unknown>, currentUserId: string | null = 'u-approver') =>
    ({ realRole, currentUserId, record });

  it('FR-MJE-010 view, create and edit a journal = Admin·Executive·Finance', () => {
    for (const action of ['view', 'create', 'edit'] as const) {
      expect(allowedRoles(action, 'journal')).toEqual(['Admin', 'Executive', 'Finance']);
    }
  });

  it('FR-MJE-033 approve is offered to a Finance-or-above member who did not write the journal', () => {
    const record = { maker_id: 'u-maker', author_ids: ['u-maker', 'u-editor'] };
    expect(allowedRoles('approve', 'journal', { currentUserId: 'u-approver', record })).toEqual(['Admin', 'Executive', 'Finance']);
  });

  it('FR-MJE-033 approve is hidden from the maker and from any editor, whatever their role', () => {
    const record = { maker_id: 'u-maker', author_ids: ['u-maker', 'u-editor'] };
    for (const realRole of ['Admin', 'Executive', 'Finance'] as const) {
      expect(can('approve', 'journal', ctxFor(realRole, record, 'u-maker'))).toBe(false);
      expect(can('approve', 'journal', ctxFor(realRole, record, 'u-editor'))).toBe(false);
    }
    // the maker counts even when the author set has not been read yet
    expect(can('approve', 'journal', ctxFor('Finance', { maker_id: 'u-maker', author_ids: [] }, 'u-maker'))).toBe(false);
  });

  it('FR-MJE-033 a reversal is not approved by anyone who wrote the original', () => {
    const record = { maker_id: 'u-rev', author_ids: ['u-rev'], original_author_ids: ['u-orig'] };
    expect(can('approve', 'journal', ctxFor('Finance', record, 'u-orig'))).toBe(false);
    expect(can('approve', 'journal', ctxFor('Finance', record, 'u-third'))).toBe(true);
  });

  it('FR-MJE-033 approve denies a Project Manager, an Engineer, a view-as session, a missing user and a missing record', () => {
    const record = { maker_id: 'u-maker', author_ids: ['u-maker'] };
    expect(can('approve', 'journal', ctxFor('Project Manager', record))).toBe(false);
    expect(can('approve', 'journal', ctxFor('Engineer', record))).toBe(false);
    expect(can('approve', 'journal', ctxFor('Finance', { ...record, viewOnly: true }))).toBe(false);
    expect(can('approve', 'journal', ctxFor('Finance', record, null))).toBe(false);
    expect(can('approve', 'journal', { realRole: 'Finance', currentUserId: 'u-approver' })).toBe(false);
  });

  it('AC-MJE-002 the only member the org has ever had is offered approve on their own journal', () => {
    const record = { maker_id: 'u-maker', author_ids: ['u-maker'], sole_active_member: true };
    expect(can('approve', 'journal', ctxFor('Finance', record, 'u-maker'))).toBe(true);
    // still Finance-or-above, still not while viewing as another role
    expect(can('approve', 'journal', ctxFor('Project Manager', record, 'u-maker'))).toBe(false);
    expect(can('approve', 'journal', ctxFor('Finance', { ...record, viewOnly: true }, 'u-maker'))).toBe(false);
    // without the server's sole-member answer the author is still refused
    expect(can('approve', 'journal', ctxFor('Finance', { ...record, sole_active_member: false }, 'u-maker'))).toBe(false);
  });
});

describe('#1671 vendor bill void (UX gate; void_subcontract_bill is the authority)', () => {
  it('AC-SCV-008 only Admin and Finance may void a vendor bill', () => {
    expect(allowedRoles('void', 'procurementInvoice')).toEqual(['Admin', 'Finance']);
  });
});

describe('can() — daily site report (#1522; dsr_save_draft / dsr_validate / dsr_report_revenue are the authority)', () => {
  const rec = (author_id: string, project_manager_id: string | null) => ({ currentUserId: 'u1', record: { author_id, project_manager_id } });

  it('AC-DSR-013 enter and submit: Admin, Engineer (the field role) or the project\'s own PM; never Finance or Executive', () => {
    for (const realRole of ['Admin', 'Engineer'] as const) {
      expect(can('create', 'dailySiteReport', { realRole, ...rec('u2', 'u9') })).toBe(true);
    }
    expect(can('create', 'dailySiteReport', { realRole: 'Project Manager', ...rec('u2', 'u1') })).toBe(true);
    expect(can('create', 'dailySiteReport', { realRole: 'Project Manager', ...rec('u2', 'u9') })).toBe(false);
    for (const realRole of ['Finance', 'Executive'] as const) {
      expect(can('create', 'dailySiteReport', { realRole, ...rec('u2', 'u9') })).toBe(false);
    }
    expect(can('create', 'dailySiteReport', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });

  it('AC-DSR-005 validate: Admin, Finance or the project\'s PM, and never the author', () => {
    // The legacy audience asserts the Admin-set world: a list that names none of these roles.
    const adminSetOthers = { dailyReportValidateRoles: ['site_supervisor'] };
    for (const realRole of ['Admin', 'Finance'] as const) {
      expect(can('approve', 'dailySiteReport', { realRole, ...rec('u2', 'u9') })).toBe(true);
      expect(can('approve', 'dailySiteReport', { realRole, ...rec('u1', 'u9') })).toBe(false);
    }
    expect(can('approve', 'dailySiteReport', { realRole: 'Project Manager', ...rec('u2', 'u1') })).toBe(true);
    expect(can('approve', 'dailySiteReport', { realRole: 'Project Manager', ...rec('u2', 'u9'), ...adminSetOthers })).toBe(false);
    expect(can('approve', 'dailySiteReport', { realRole: 'Engineer', ...rec('u2', 'u1'), ...adminSetOthers })).toBe(false);
    expect(can('approve', 'dailySiteReport', { realRole: 'Executive', ...rec('u2', 'u9') })).toBe(false);
  });

  it('correct: the validate audience, author or not (the corrector becomes the new version\'s author)', () => {
    expect(can('revise', 'dailySiteReport', { realRole: 'Finance', ...rec('u1', 'u9') })).toBe(true);
    // FR-RSD-003: with an Admin list that names nobody here, a level Engineer is not a validator.
    expect(can('revise', 'dailySiteReport', { realRole: 'Engineer', ...rec('u2', 'u9'), dailyReportValidateRoles: ['site_supervisor'] })).toBe(false);
  });

  it('revenue: the rate catalogue\'s readers only', () => {
    for (const realRole of ['Admin', 'Finance', 'Executive'] as const) {
      expect(can('view', 'dailySiteReportRevenue', { realRole, ...rec('u2', 'u9') })).toBe(true);
    }
    expect(can('view', 'dailySiteReportRevenue', { realRole: 'Project Manager', ...rec('u2', 'u1') })).toBe(true);
    expect(can('view', 'dailySiteReportRevenue', { realRole: 'Project Manager', ...rec('u2', 'u9') })).toBe(false);
    expect(can('view', 'dailySiteReportRevenue', { realRole: 'Engineer', ...rec('u2', 'u1') })).toBe(false);
  });

  it('every active role views reports', () => {
    expect(allowedRoles('view', 'dailySiteReport')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance', 'Engineer']);
  });

  // 2803 RR-3: while the Admin set no validator roles, quantity_surveyor and project_control_manager validate by
  // default (held key, or no key and the base level); an Admin list admits key holders only (FR-RSD-003).
  it('FR-RSD-003 the default validators validate while nothing is set, and the author never does', () => {
    const noSetting = (role: string, builtInRoleKey: string | null) =>
      can('approve', 'dailySiteReport', { realRole: role as 'Engineer', builtInRoleKey, currentUserId: 'u1', dailyReportValidateRoles: [], record: { author_id: 'u2' } });
    expect(noSetting('Engineer', 'quantity_surveyor')).toBe(true);
    expect(noSetting('Engineer', null)).toBe(true);
    expect(noSetting('Project Manager', 'project_control_manager')).toBe(true);
    expect(noSetting('Project Manager', null)).toBe(true);
    expect(noSetting('Engineer', 'buyer')).toBe(false);
    expect(noSetting('Project Manager', 'construction_manager')).toBe(false);
    expect(can('approve', 'dailySiteReport', { realRole: 'Engineer', builtInRoleKey: 'quantity_surveyor', currentUserId: 'u1', dailyReportValidateRoles: [], record: { author_id: 'u1' } })).toBe(false);
  });

  it('FR-RSD-003 an Admin-set list admits its key holders only', () => {
    const adminSet = (role: string, builtInRoleKey: string | null) =>
      can('approve', 'dailySiteReport', { realRole: role as 'Engineer', builtInRoleKey, currentUserId: 'u1', dailyReportValidateRoles: ['quantity_surveyor'], record: { author_id: 'u2' } });
    expect(adminSet('Engineer', 'quantity_surveyor')).toBe(true);
    expect(adminSet('Engineer', null)).toBe(false);
    expect(adminSet('Project Manager', 'construction_manager')).toBe(false);
  });

  it('FR-RSD-003 Admin list without PCM: a held PCM still validates (2835)', () => {
    const can_ = (list: string[] | undefined) =>
      can('approve', 'dailySiteReport', { realRole: 'Project Manager', builtInRoleKey: 'project_control_manager', currentUserId: 'u1', dailyReportValidateRoles: list, record: { author_id: 'u2' } });
    expect(can_(['quantity_surveyor'])).toBe(true);
    expect(can_(undefined)).toBe(true);
  });
});

describe('can() — crew tools: the 2803 field-controller default (FR-RSD-007; report_crew_tool is the authority)', () => {
  it('a crew naming no field controller is reported on by a site supervisor (held key or the Engineer level)', () => {
    const noController = (role: string, builtInRoleKey: string | null) =>
      can('report', 'crewTool', { realRole: role as 'Engineer', builtInRoleKey, currentUserId: 'u1', record: { field_controller_id: null } });
    expect(noController('Engineer', 'site_supervisor')).toBe(true);
    expect(noController('Engineer', null)).toBe(true);
    expect(noController('Engineer', 'buyer')).toBe(false);
    expect(noController('Finance', null)).toBe(false);
    expect(noController('Engineer', 'foreman')).toBe(false);
    // a Project Manager level person still passes today's crew-manager path
    expect(noController('Project Manager', null)).toBe(true);
  });

  it('a crew WITH a field controller keeps today\'s audience', () => {
    const named = (role: string, builtInRoleKey: string | null) =>
      can('report', 'crewTool', { realRole: role as 'Engineer', builtInRoleKey, currentUserId: 'u1', record: { field_controller_id: 'u9' } });
    expect(named('Engineer', 'site_supervisor')).toBe(false);
    expect(named('Engineer', null)).toBe(false);
    expect(can('report', 'crewTool', { realRole: 'Engineer', builtInRoleKey: null, currentUserId: 'u9', record: { field_controller_id: 'u9' } })).toBe(true);
    expect(can('report', 'crewTool', { realRole: 'Admin', builtInRoleKey: null, currentUserId: 'u1', record: { field_controller_id: 'u9' } })).toBe(true);
  });
});

describe('#2528 crews, roster and attendance (UX gate; RLS + attendance RPCs are the authority)', () => {
  it('AC-CRW-014 every role reads crews; only delivery roles manage them, never in view-as', () => {
    expect(allowedRoles('view', 'crew')).toEqual(ALL_ROLES);
    expect(allowedRoles('manage', 'crew')).toEqual(['Admin', 'Executive', 'Project Manager']);
    expect(allowedRoles('create', 'crew')).toEqual(['Admin', 'Executive', 'Project Manager']); // AC-CIM-011: the import buttons
    expect(can('manage', 'crew', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });
  it('AC-CRW-014 a delivery role, or the crew\'s own field controller, records attendance', () => {
    expect(allowedRoles('create', 'attendance')).toEqual(['Admin', 'Executive', 'Project Manager']);
    expect(can('create', 'attendance', { realRole: 'Engineer', currentUserId: 'u1', record: { field_controller_id: 'u1' } })).toBe(true);
    expect(can('create', 'attendance', { realRole: 'Engineer', currentUserId: 'u1', record: { field_controller_id: 'u2' } })).toBe(false);
    expect(can('create', 'attendance', { realRole: 'Engineer', currentUserId: 'u1', record: { field_controller_id: 'u1', viewOnly: true } })).toBe(false);
  });
  it('AC-CRW-010 a supervisor approves a no-login week, never one they recorded', () => {
    expect(allowedRoles('approve', 'attendance')).toEqual(['Admin', 'Executive', 'Project Manager']);
    expect(can('approve', 'attendance', { realRole: 'Admin', currentUserId: 'u1', record: { recorder_ids: ['u1'] } })).toBe(false);
    expect(can('approve', 'attendance', { realRole: 'Project Manager', currentUserId: 'u1', record: { recorder_ids: ['u2'] } })).toBe(true);
  });
});

describe('document types and warning days (#2614)', () => {
  it('only an Admin manages them, and not while viewing as another role', () => {
    expect(allowedRoles('manage', 'documentType')).toEqual(['Admin']);
    expect(can('manage', 'documentType', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });
});

describe('#2581 crew tools register (UX gate; RLS and the crew-tool RPCs are the authority)', () => {
  it('FR-CTR-016 every role reads; delivery roles manage lines; Admin and PM configure the coordinator', () => {
    expect(allowedRoles('view', 'crewTool')).toEqual(ALL_ROLES);
    expect(allowedRoles('manage', 'crewTool')).toEqual(['Admin', 'Executive', 'Project Manager']);
    expect(allowedRoles('configure', 'crewTool')).toEqual(['Admin', 'Project Manager']);
    expect(can('manage', 'crewTool', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });
  it('FR-CTR-016 AC-CTR-008 a field controller reports for their own crew only and never edits or closes', () => {
    // 2803 RR-3: an organisation with no Admin setting lets the Engineer level report for a controllerless crew, so
    // the affordance list gains Engineer (report_crew_tool's default branch is the authority).
    expect(allowedRoles('report', 'crewTool')).toEqual(['Admin', 'Executive', 'Project Manager', 'Engineer']);
    expect(can('report', 'crewTool', { realRole: 'Engineer', currentUserId: 'u1', record: { field_controller_id: 'u1' } })).toBe(true);
    expect(can('report', 'crewTool', { realRole: 'Engineer', currentUserId: 'u1', record: { field_controller_id: 'u2' } })).toBe(false);
    expect(can('report', 'crewTool', { realRole: 'Engineer', currentUserId: 'u1', record: { field_controller_id: 'u1', viewOnly: true } })).toBe(false);
    expect(can('manage', 'crewTool', { realRole: 'Engineer', currentUserId: 'u1', record: { field_controller_id: 'u1' } })).toBe(false);
    expect(can('close', 'crewTool', { realRole: 'Engineer', currentUserId: 'u1', record: { field_controller_id: 'u1', assignee_id: 'u9' } })).toBe(false);
  });
  it('FR-CTR-016 the task assignee or a crew manager closes a report', () => {
    expect(can('close', 'crewTool', { realRole: 'Engineer', currentUserId: 'u1', record: { assignee_id: 'u1' } })).toBe(true);
    expect(can('close', 'crewTool', { realRole: 'Engineer', currentUserId: 'u1', record: { assignee_id: 'u2' } })).toBe(false);
    expect(can('close', 'crewTool', { realRole: 'Project Manager', currentUserId: 'u1', record: { assignee_id: 'u2' } })).toBe(true);
    expect(can('close', 'crewTool', { realRole: 'Engineer', currentUserId: 'u1', record: { assignee_id: 'u1', viewOnly: true } })).toBe(false);
  });
});

describe('#2751 candidate C10: page-level role comparisons into policy.ts', () => {
  it('subcontractCertificate.return allows Admin, Finance, Executive; forbids view-as or other roles', () => {
    expect(allowedRoles('return', 'subcontractCertificate')).toEqual(['Admin', 'Executive', 'Finance']);
    expect(can('return', 'subcontractCertificate', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });

  it('expenseClaim.attribute allows finance-capable roles, or claimant while Draft/Rejected', () => {
    expect(allowedRoles('attribute', 'expenseClaim')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
    expect(can('attribute', 'expenseClaim', { realRole: 'Engineer', currentUserId: 'u1', record: { claimant_id: 'u1', status: 'Draft' } })).toBe(true);
    expect(can('attribute', 'expenseClaim', { realRole: 'Engineer', currentUserId: 'u1', record: { claimant_id: 'u1', status: 'Rejected' } })).toBe(true);
    expect(can('attribute', 'expenseClaim', { realRole: 'Engineer', currentUserId: 'u1', record: { claimant_id: 'u1', status: 'Approved' } })).toBe(false);
    expect(can('attribute', 'expenseClaim', { realRole: 'Engineer', currentUserId: 'u2', record: { claimant_id: 'u1', status: 'Draft' } })).toBe(false);
    expect(can('attribute', 'expenseClaim', { realRole: 'Finance', record: { viewOnly: true } })).toBe(false);
  });

  it('checkInSettings.manage allows Admin only, never in view-as', () => {
    expect(allowedRoles('manage', 'checkInSettings')).toEqual(['Admin']);
    expect(can('manage', 'checkInSettings', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });

  it('imprestLimit.manage allows Admin only (the site-cash limit)', () => {
    expect(allowedRoles('manage', 'imprestLimit')).toEqual(['Admin']);
  });

  it('procurementInvoice.create allows Admin and Finance, never in view-as (supplier bill from the payables list)', () => {
    expect(allowedRoles('create', 'procurementInvoice')).toEqual(['Admin', 'Finance']);
    expect(can('create', 'procurementInvoice', { realRole: 'Finance', record: { viewOnly: true } })).toBe(false);
  });

  it('workOrderIssueThreshold.manage allows Admin only, never in view-as', () => {
    expect(allowedRoles('manage', 'workOrderIssueThreshold')).toEqual(['Admin']);
    expect(can('manage', 'workOrderIssueThreshold', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });

  it('stockReservation.manage allows keeper or master-data roles, never in view-as', () => {
    expect(allowedRoles('manage', 'stockReservation')).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
    expect(can('manage', 'stockReservation', { realRole: 'Engineer', record: { isKeeper: true } })).toBe(true);
    expect(can('manage', 'stockReservation', { realRole: 'Engineer', record: { isKeeper: false } })).toBe(false);
    expect(can('manage', 'stockReservation', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
  });

  it('documentCategory view and toggleRole', () => {
    expect(can('view', 'documentCategory', { realRole: 'Admin', record: { roles: ['Finance'] } })).toBe(true);
    expect(can('view', 'documentCategory', { realRole: 'Finance', record: { roles: ['Finance'] } })).toBe(true);
    expect(can('view', 'documentCategory', { realRole: 'Engineer', record: { roles: ['Finance'] } })).toBe(false);
    expect(can('toggleRole', 'documentCategory', { realRole: 'Admin', record: { role: 'Finance' } })).toBe(true);
    expect(can('toggleRole', 'documentCategory', { realRole: 'Admin', record: { role: 'Admin' } })).toBe(false);
  });

  it('procurement.setPaymentChannel mirrors set_procurement_payment_channel (1356)', () => {
    expect(can('setPaymentChannel', 'procurement', { realRole: 'Admin', record: { status: 'Draft' } })).toBe(true);
    expect(can('setPaymentChannel', 'procurement', { realRole: 'Engineer', currentUserId: 'u1', record: { status: 'Draft', requested_by_id: 'u1' } })).toBe(true);
    expect(can('setPaymentChannel', 'procurement', { realRole: 'Engineer', currentUserId: 'u2', record: { status: 'Draft', requested_by_id: 'u1' } })).toBe(false);
    expect(can('setPaymentChannel', 'procurement', { realRole: 'Admin', record: { status: 'Paid' } })).toBe(false);
    expect(can('setPaymentChannel', 'procurement', { realRole: 'Finance', record: { status: 'Cancelled' } })).toBe(false);
    expect(can('setPaymentChannel', 'procurement', { realRole: 'Finance', record: { status: 'Requested' } })).toBe(true);
    expect(can('setPaymentChannel', 'procurement', { realRole: 'Project Manager', record: { status: 'Requested' } })).toBe(false);
    expect(can('setPaymentChannel', 'procurement', { realRole: 'Admin', record: { status: 'Requested', viewOnly: true } })).toBe(false);
  });
});


describe('AC-QSR-001 validated report-only revenue for Quantity Surveyor', () => {
  const ctx = { realRole: 'Engineer' as const, builtInRoleKey: 'quantity_surveyor', record: { status: 'validated', qs_report_revenue_enabled: true } };
  it('admits the QS to the validated report only when enabled', () => {
    expect(can('view', 'dailySiteReportRevenue', ctx)).toBe(true);
    expect(can('view', 'dailySiteReportRevenue', { ...ctx, record: { ...ctx.record, status: 'submitted' } })).toBe(false);
    expect(can('view', 'dailySiteReportRevenue', { ...ctx, record: { ...ctx.record, qs_report_revenue_enabled: false } })).toBe(false);
    expect(can('view', 'dailySiteReportRevenue', { ...ctx, builtInRoleKey: 'planner' })).toBe(false);
  });
});

describe('3186 the check right (UX mirror of dsr_may_check)', () => {
  const ctx = (realRole: 'Admin' | 'Engineer' | 'Project Manager' | 'Finance', extra: Record<string, unknown> = {}) =>
    ({ realRole, currentUserId: 'u1', record: { project_manager_id: 'u1' }, ...extra }) as Parameters<typeof can>[2];
  it('Admin always checks', () => {
    expect(can('check', 'dailySiteReport', ctx('Admin', { dailyReportCheckRoles: ['quantity_surveyor'], builtInRoleKey: 'x' }))).toBe(true);
  });
  it('with no check role named, Engineer level and the project\'s own manager check, and nobody else', () => {
    expect(can('check', 'dailySiteReport', ctx('Engineer', { dailyReportCheckRoles: [] }))).toBe(true);
    expect(can('check', 'dailySiteReport', ctx('Project Manager'))).toBe(true);
    expect(can('check', 'dailySiteReport', { realRole: 'Project Manager', currentUserId: 'u1', record: { project_manager_id: 'u2' } })).toBe(false);
    expect(can('check', 'dailySiteReport', ctx('Finance'))).toBe(false);
  });
  it('a named check role replaces the fixed rights', () => {
    const named = { dailyReportCheckRoles: ['quantity_surveyor'] };
    expect(can('check', 'dailySiteReport', ctx('Engineer', { ...named, builtInRoleKey: 'quantity_surveyor' }))).toBe(true);
    expect(can('check', 'dailySiteReport', ctx('Engineer', { ...named, builtInRoleKey: 'site_supervisor' }))).toBe(false);
    expect(can('check', 'dailySiteReport', ctx('Project Manager', named))).toBe(false);
  });
  it('a view-as session and an inactive member do not check', () => {
    expect(can('check', 'dailySiteReport', { realRole: 'Admin', currentUserId: 'u1', record: { viewOnly: true } })).toBe(false);
    expect(can('check', 'dailySiteReport', ctx('Admin', { activeMember: false }))).toBe(false);
  });
  it('a job role named to enter adds to the people who can enter', () => {
    expect(can('create', 'dailySiteReport', { realRole: 'Finance', builtInRoleKey: 'quantity_surveyor', dailyReportEnterRoles: ['quantity_surveyor'] })).toBe(true);
    expect(can('create', 'dailySiteReport', { realRole: 'Finance', builtInRoleKey: 'quantity_surveyor', dailyReportEnterRoles: [] })).toBe(false);
  });
});

/** 3188 (REQ-27): the revenue of a report for a person who may check it, by setting. Each row changes one thing against the base case. */
describe('dailySiteReportRevenue.view: the checker arm', () => {
  type Rec = NonNullable<NonNullable<Parameters<typeof can>[2]>['record']>;
  const base = (over: Partial<Rec> = {}, ctxOver: Partial<NonNullable<Parameters<typeof can>[2]>> = {}) => ({
    realRole: 'Engineer' as Role, currentUserId: 'sari',
    record: { status: 'waiting_check', checkerSeesRevenue: true, author_id: 'wati', entered_by_ids: ['wati'], checked_by: null, checked_by_ids: [], isForeman: false, ...over } as Rec,
    ...ctxOver,
  });
  const cases: [string, Partial<Rec>, Partial<NonNullable<Parameters<typeof can>[2]>>, boolean][] = [
    ['waiting for the check, setting on, may check', {}, {}, true],
    ['the setting is off', { checkerSeesRevenue: false }, {}, false],
    ['the setting is unknown', { checkerSeesRevenue: null }, {}, false],
    ['the person may not check (a project manager of another project)', { project_manager_id: 'someone-else' }, { realRole: 'Project Manager' }, false],
    ['the person is the author', { author_id: 'sari' }, {}, false],
    ['the person is in the people who entered', { entered_by_ids: ['wati', 'sari'] }, {}, false],
    ['the person is the foreman with a login', { isForeman: true }, {}, false],
    ['the author is unknown', { author_id: null }, {}, false],
    ['the list of people who entered is unknown', { entered_by_ids: null }, {}, false],
    ['the foreman is unknown', { isForeman: null }, {}, false],
    ['there is no signed-in person', {}, { currentUserId: null }, false],
    ['submitted and the person checked it', { status: 'submitted', checked_by: 'sari' }, {}, true],
    ['submitted and the person is among the people who checked', { status: 'submitted', checked_by_ids: ['sari'] }, {}, true],
    ['validated and the person checked it', { status: 'validated', checked_by: 'sari' }, {}, true],
    ['submitted and another person checked it', { status: 'submitted', checked_by: 'sinta', checked_by_ids: ['sinta'] }, {}, false],
    ['submitted and nobody checked it (unknown checkers)', { status: 'submitted', checked_by: null, checked_by_ids: null }, {}, false],
    ['a draft', { status: 'draft' }, {}, false],
    ['returned', { status: 'returned', checked_by: 'sari' }, {}, false],
    ['the check role is named and the person holds it', {}, { builtInRoleKey: 'engineer', dailyReportCheckRoles: ['engineer'] }, true],
    ['the check role is named and the person does not hold it', {}, { builtInRoleKey: 'planner', dailyReportCheckRoles: ['engineer'] }, false],
    ['the project manager of the project may check', { project_manager_id: 'sari' }, { realRole: 'Project Manager' }, true],
  ];
  it.each(cases)('%s', (_name, over, ctxOver, expected) => {
    expect(can('view', 'dailySiteReportRevenue', base(over, ctxOver))).toBe(expected);
  });
  it('the work order total stays hidden: the screen asks again with the setting cleared', () => {
    expect(can('view', 'dailySiteReportRevenue', base({ checkerSeesRevenue: false }))).toBe(false);
  });
});

describe('a field (light) account never checks and never enters a daily site report', () => {
  const base = (realRole: 'Admin' | 'Engineer' | 'Project Manager', builtInRoleKey: string | null) =>
    ({ realRole, builtInRoleKey, currentUserId: 'u1', record: { project_manager_id: 'u1' } }) as Parameters<typeof can>[2];
  const rows: Array<[string, 'Admin' | 'Engineer' | 'Project Manager', string | null, boolean]> = [
    ['Admin, no job role', 'Admin', null, true],
    ['Engineer, no job role', 'Engineer', null, true],
    ['own Project Manager, no job role', 'Project Manager', null, true],
    ['Engineer holding the foreman job role', 'Engineer', 'foreman', false],
    ['Engineer holding the field user job role', 'Engineer', 'field_user', false],
    ['Admin holding the foreman job role', 'Admin', 'foreman', false],
    ['own Project Manager holding the field user job role', 'Project Manager', 'field_user', false],
  ];
  it.each(rows)('check and create, %s', (_n, role, key, expected) => {
    expect(can('check', 'dailySiteReport', base(role, key))).toBe(expected);
    expect(can('create', 'dailySiteReport', base(role, key))).toBe(expected);
  });
  it('a named enter role never lets a light account enter', () => {
    expect(can('create', 'dailySiteReport', { ...base('Engineer', 'foreman'), dailyReportEnterRoles: ['foreman'] } as Parameters<typeof can>[2])).toBe(false);
  });
});

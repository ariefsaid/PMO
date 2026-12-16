import { describe, it, expect } from 'vitest';
import { classifyMutationError, isMeetingReadDenied } from './classifyMutationError';
import { AppError } from './appError';

describe('classifyMutationError (ADR-0017, promoted from ProcurementDetails)', () => {
  it('#3194 a task-template refusal shows the line or the existing group, not the prefix', () => {
    const line = classifyMutationError(new AppError('TTPL_TEMPLATE: line 3: closes a cycle', '22023'));
    expect(line.detail).toBe('line 3: closes a cycle');
    const applied = classifyMutationError(new AppError('TTPL_APPLIED: WO-1: Checks', '23505'));
    expect(applied.detail).toBe('WO-1: Checks');
  });

  it('22023 rejection comment required → plain sentence (#1578)', () => {
    const e = Object.assign(new Error('rejection comment required'), { code: '22023' });
    expect(classifyMutationError(e).headline).toBe('Add a rejection comment');
  });

  it('P0001 → illegal-stage headline, verbatim message as detail', () => {
    const e = Object.assign(new Error('illegal transition Requested→Approved'), { code: 'P0001' });
    expect(classifyMutationError(e)).toEqual({
      headline: "That move isn't allowed from the current stage.",
      detail: 'illegal transition Requested→Approved',
      rawDetail: 'illegal transition Requested→Approved',
      classification: 'illegal_transition',
    });
  });

  it('42501 → not-permitted / SoD headline', () => {
    const e = Object.assign(new Error('permission denied for transition_procurement'), { code: '42501' });
    const out = classifyMutationError(e);
    expect(out.headline).toBe("You don't have permission to do that.");
    expect(out.classification).toBe('permission_denied');
    expect(out.rawDetail).toBe('permission denied for transition_procurement');
  });

  it('#1607: the ERP-owned order refusal reads as a pointer to the purchase order, not a permission error', () => {
    const msg = 'This purchase is managed in your connected system. Record the purchase order to place the order there.';
    const out = classifyMutationError(Object.assign(new Error(msg), { code: '42501' }));
    expect(out.headline).toBe('Record the purchase order instead');
    expect(out.detail).toBe(msg);
  });

  it('23505 → duplicate headline', () => {
    const e = Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
    const out = classifyMutationError(e);
    expect(out.headline).toBe('That already exists.');
    expect(out.classification).toBe('duplicate');
    expect(out.rawDetail).toBe('duplicate key value violates unique constraint');
  });

  it('AC-M365DOC-062 23514 source collision → safe recovery copy without raw DB detail', () => {
    const error = new AppError('opaque database error', '23514', 'm365-source-collision');
    expect(classifyMutationError(error)).toMatchObject({
      detail: 'This entry already has a file or link; refresh and clear it before relinking.',
      rawDetail: 'opaque database error',
    });
  });

  it.each([
    ['gate_request_before_order', 'Your organization requires a purchase request before an order.'],
    ['gate_approval_before_order', 'Your organization requires an approval before an order.'],
    ['gate_receipt_before_invoice', 'Your organization requires a goods receipt before a supplier invoice.'],
    ['gate_approval_before_payment', 'Your organization requires an approval before payment.'],
    ['purchase-move-has-journal-lines', 'A purchase with attached journal lines cannot move to another project. Ask Finance or an Admin to detach the lines first.'],
  ])('AC-PFE-003 a purchase-rule refusal (%s) shows the server rule message, not the generic conflict text', (gate, message) => {
    const { headline, detail } = classifyMutationError(new AppError(message, '23514', gate));
    expect(detail).toBe(message);
    expect(headline).toBe('A purchase rule applies');
  });

  it('a 23514 whose detail merely starts like a rule name but is not one keeps the generic copy', () => {
    const { detail } = classifyMutationError(new AppError('internal text', '23514', 'gate_something_else'));
    expect(detail).toBe('This change conflicts with the current document state. Refresh and try again.');
  });

  it('AC-M365DOC-062 unknown 23514 check detail is replaced with safe generic copy', () => {
    const error = new AppError('new row violates check constraint "synthetic_rule"', '23514');
    const result = classifyMutationError(error);
    expect(result.detail).toBe('This change conflicts with the current document state. Refresh and try again.');
    expect(result.detail).not.toMatch(/synthetic_rule|constraint|violates/i);
  });

  it('23503 → still-in-use headline (in-use delete)', () => {
    const e = Object.assign(
      new Error('update or delete on table "companies" violates foreign key constraint'),
      { code: '23503' },
    );
    const out = classifyMutationError(e);
    expect(out.headline).toBe('Still in use');
    expect(out.classification).toBe('in_use');
    expect(out.rawDetail).toBe('update or delete on table "companies" violates foreign key constraint');
  });

  it('reads the code carried by an AppError instance', () => {
    const e = new AppError('nope', '42501');
    expect(classifyMutationError(e).headline).toBe("You don't have permission to do that.");
  });

  it('REQUEST_TIMEOUT (withTimeout, UI-freeze hardening) → recoverable timeout headline', () => {
    const e = new AppError('The request timed out', 'REQUEST_TIMEOUT');
    expect(classifyMutationError(e)).toEqual({
      headline: "Request timed out — we couldn't confirm whether it saved.",
      detail: 'The request timed out',
      rawDetail: 'The request timed out',
      classification: 'timeout',
    });
  });

  describe('no reply from the server is a timeout for the person (the save may have landed)', () => {
    const timeout = classifyMutationError(new AppError('The request timed out', 'REQUEST_TIMEOUT'));
    const shapes: Array<[string, unknown]> = [
      ['browser fetch TypeError', new TypeError('Failed to fetch')],
      ['Safari fetch TypeError', new TypeError('Load failed')],
      ['Firefox fetch TypeError', new TypeError('NetworkError when attempting to fetch resource.')],
      ['PostgREST error object for a fetch failure, after toAppError', new AppError('TypeError: Failed to fetch', '')],
      ['FunctionsFetchError from supabase.functions.invoke', Object.assign(new Error('Failed to send a request to the Edge Function'), { name: 'FunctionsFetchError' })],
      ['FunctionsFetchError after toAppError (name lost)', new AppError('Failed to send a request to the Edge Function')],
      ['invokeWithTimeout synthetic error', { name: 'FunctionsFetchError', message: 'The request timed out', code: 'external-unreachable' }],
    ];
    it.each(shapes)('%s', (_name, err) => {
      const out = classifyMutationError(err);
      expect(out.headline).toBe(timeout.headline);
      expect(out.classification).toBe('timeout');
      expect(out.detail).toBe('The connection dropped before the server replied.');
    });

    it('a reply from the server with an error stays a refusal', () => {
      const replies: unknown[] = [
        new AppError('permission denied for table companies', '42501'),
        new AppError('duplicate key value', '23505'),
        new AppError('Internal error', '500'),
        Object.assign(new Error('Edge Function returned a non-2xx status code'), { name: 'FunctionsHttpError' }),
        new AppError('Failed to fetch the invoice template', 'XX999'),
      ];
      for (const err of replies) expect(classifyMutationError(err).classification).not.toBe('timeout');
    });
  });

  it('unknown code → generic headline, verbatim detail', () => {
    const e = Object.assign(new Error('something broke'), { code: 'XX999' });
    expect(classifyMutationError(e)).toEqual({
      headline: 'Update failed', detail: 'something broke', rawDetail: 'something broke',
      classification: 'unclassified',
    });
  });

  it('no code → generic headline', () => {
    expect(classifyMutationError(new Error('boom'))).toEqual({
      headline: 'Update failed', detail: 'boom', rawDetail: 'boom', classification: 'unclassified',
    });
  });

  it('non-Error value → generic headline + fallback detail', () => {
    expect(classifyMutationError('weird')).toEqual({
      headline: 'Update failed', detail: 'An error occurred', rawDetail: 'An error occurred',
      classification: 'unclassified',
    });
  });

  it('AC-INV: an optional overrides map classifies a caller-specific code (e.g. an edge-fn error code)', () => {
    const e = new AppError('DUPLICATE_EMAIL', 'DUPLICATE_EMAIL');
    expect(
      classifyMutationError(e, { DUPLICATE_EMAIL: 'That person is already in your workspace.' }),
    ).toEqual({
      headline: 'That person is already in your workspace.', detail: 'DUPLICATE_EMAIL',
      rawDetail: 'DUPLICATE_EMAIL', classification: 'override',
    });
  });

  it('AC-INV: overrides take precedence over the built-in Postgres-code mapping for the same code', () => {
    const e = Object.assign(new Error('nope'), { code: '42501' });
    expect(classifyMutationError(e, { '42501': 'Custom message' }).headline).toBe('Custom message');
  });

  it('AC-UXS-020 uses a localized known-refusal detail while retaining raw diagnostics', () => {
    const e = new AppError('this project is subject to VAT but has no VAT rate recorded', 'vat-rate-missing');
    expect(classifyMutationError(e, { 'vat-rate-missing': 'VAT missing' }, {
      module: 'sales', detailOverrides: { 'vat-rate-missing': 'Localized VAT recovery copy.' },
    })).toMatchObject({
      headline: 'VAT missing', detail: 'Localized VAT recovery copy.',
      rawDetail: 'this project is subject to VAT but has no VAT rate recorded',
    });
  });

  it('AC-INV: an unmatched code falls through to the generic headline even with overrides present', () => {
    const e = Object.assign(new Error('boom'), { code: 'UNKNOWN_ONE' });
    expect(classifyMutationError(e, { DUPLICATE_EMAIL: 'x' }).headline).toBe('Update failed');
  });

  it('AC-PLN-009/010: the plan-limit codes are classified by their own SQLSTATE with localised copy', () => {
    const seat = new AppError('seat_limit_reached: the starter plan allows 10 seats', 'PL001');
    expect(classifyMutationError(seat, { PL001: 'No seats left' }, {
      module: 'administration', operation: 'create',
      detailOverrides: { PL001: 'Ask your Operator to upgrade the plan.' },
    })).toMatchObject({
      headline: 'No seats left',
      detail: 'Ask your Operator to upgrade the plan.',
      rawDetail: 'seat_limit_reached: the starter plan allows 10 seats',
      classification: 'override',
    });
    const project = new AppError('project_limit_reached: the starter plan allows 25 active projects', 'PL002');
    expect(classifyMutationError(project, { PL002: 'Project limit reached' }).headline)
      .toBe('Project limit reached');
  });
});

/**
 * AC-ERR-002 (graduated from the 2026-07-28 Discover pass): the toast/dialog `detail` is
 * PRODUCT COPY. Postgres writes its own messages for the constraint families below and they
 * name internal tables + RLS mechanics — never an end user's business. The verbatim text is
 * still returned as `rawDetail` (diagnostics), it is just not what the UI is handed.
 */
describe('AC-ERR-002: user-facing detail never leaks raw Postgres text', () => {
  const POSTGRES_GENERATED: Array<[string, string]> = [
    ['42501', 'new row violates row-level security policy for table "companies"'],
    ['23505', 'duplicate key value violates unique constraint "companies_name_key"'],
    ['23503', 'update or delete on table "companies" violates foreign key constraint "projects_company_id_fkey" on table "projects"'],
  ];

  it.each(POSTGRES_GENERATED)(
    'AC-ERR-002: %s → a mapped human detail, with no table name / RLS mechanics in it',
    (code, message) => {
      const { detail, rawDetail } = classifyMutationError(Object.assign(new Error(message), { code }));
      expect(detail).not.toBe(message);
      expect(detail).not.toMatch(/row-level security|violates|constraint|table "/i);
      // A real sentence for a human, not a code.
      expect(detail.length).toBeGreaterThan(20);
      // …and the verbatim text is still available for diagnostics.
      expect(rawDetail).toBe(message);
    },
  );

  it('AC-ERR-002: an app-authored message (our own RAISE EXCEPTION / AppError) is passed through', () => {
    // P0001 messages are written BY US in the transition RPCs and are already human copy —
    // replacing them with a generic sentence would destroy the only specific information.
    const e = Object.assign(new Error('A procurement can only be paid after it is invoiced.'), { code: 'P0001' });
    expect(classifyMutationError(e).detail).toBe('A procurement can only be paid after it is invoiced.');
  });
});

describe('isMeetingReadDenied — the 0206 inbound /action guard (#526 security review)', () => {
  it('true for a 42501 carrying the trigger message', () => {
    const e = Object.assign(new Error('task meeting must be one you can read'), { code: '42501' });
    expect(isMeetingReadDenied(e)).toBe(true);
  });

  it('true even when the marker is embedded in longer Postgres text', () => {
    const e = new AppError('ERROR: task meeting must be one you can read (SQLSTATE 42501)', '42501');
    expect(isMeetingReadDenied(e)).toBe(true);
  });

  it('false for a 42501 that is an ordinary role denial — this branch must not steal it', () => {
    const e = Object.assign(new Error('permission denied for table tasks'), { code: '42501' });
    expect(isMeetingReadDenied(e)).toBe(false);
  });

  it('false when the marker text appears under a different (non-42501) code', () => {
    const e = Object.assign(new Error('task meeting must be one you can read'), { code: 'P0001' });
    expect(isMeetingReadDenied(e)).toBe(false);
  });

  it('false for a non-Error / codeless value', () => {
    expect(isMeetingReadDenied(undefined)).toBe(false);
    expect(isMeetingReadDenied({ message: 'task meeting must be one you can read' })).toBe(false);
  });
});

/**
 * #577 (from the #566 security review): `42501` is the ONE code both Postgres and the app write.
 * Treating it as machine-generated swallowed every segregation-of-duties remedy the server wrote.
 *
 * The named failure: a PM who set the value on their own draft work order clicks Issue and reads
 * "Your role does not allow this change. Ask an administrator." Their role is fine — the second
 * pair of eyes is missing — and they are pointed at the one role that can dissolve the control.
 *
 * ⚑ These are the SERVER'S ACTUAL SENTENCES, copied from 0197 §4, not paraphrases. If a migration
 * rewords one, this test still passes (it asserts the remedy survives, not the wording); if the
 * classifier ever swallows them again, it fails.
 */
describe('#577: an app-authored 42501 reaches the user with its own remedy', () => {
  const SOD_REFUSALS = [
    "you set this work order's value yourself, so you cannot also issue it: the value must be confirmed by your supervisor or by someone who outranks you, through set_work_order_value (which records who set it) — or ask them to issue it",
    "this work order's value has no recorded author, so you cannot issue it: the value must be set by your supervisor or by someone who outranks you, through set_work_order_value (which records who set it) — or ask them to issue it",
    "this work order's value was set by someone who is no longer an active member of this organisation, so you cannot issue it: it must be re-set by your supervisor or by someone who outranks you who is currently active, through set_work_order_value (which records who set it) — or ask them to issue it",
  ];

  it.each(SOD_REFUSALS)('the server sentence survives to the rendered detail: %s', (message) => {
    const { detail } = classifyMutationError(Object.assign(new Error(message), { code: '42501' }));
    expect(detail).toBe(message);
    // The specific failure this replaces: the generic copy blames the ROLE and points at an admin.
    expect(detail).not.toMatch(/Your role does not allow/i);
    expect(detail).not.toMatch(/Ask an administrator/i);
  });

  it('…and Postgres’s own 42501 texts are STILL replaced — the inversion did not open the leak AC-ERR-002 closed', () => {
    for (const raw of [
      'new row violates row-level security policy for table "work_orders"',
      'permission denied for table work_orders',
      'permission denied for function transition_work_order',
      'must be owner of relation work_orders',
    ]) {
      const { detail, rawDetail } = classifyMutationError(Object.assign(new Error(raw), { code: '42501' }));
      expect(detail).toBe('Your role does not allow this change. Ask an administrator if you think it should.');
      expect(detail).not.toMatch(/table "|row-level security|permission denied|must be owner/i);
      expect(rawDetail).toBe(raw); // diagnostics keep the real text
    }
  });
});

describe('#2531 task proof / work-order rules surface their own sentence', () => {
  it('23514 with an authored task message shows that message, not the generic check copy', () => {
    const msg = 'proof of completion is required before this task can be Done';
    const out = classifyMutationError(Object.assign(new Error(msg), { code: '23514' }), undefined, { suppressCapture: true });
    expect(out.headline).toBe('A task rule applies');
    expect(out.detail).toBe(msg);
  });
  it('an unrelated 23514 keeps the generic copy', () => {
    const out = classifyMutationError(Object.assign(new Error('violates check constraint "x"'), { code: '23514' }), undefined, { suppressCapture: true });
    expect(out.headline).not.toBe('A task rule applies');
    expect(out.detail).not.toContain('violates check');
  });

  it('AC-CTR-014 a direct Done on a tool task tells the person to choose a resolution on Crews, Tools', () => {
    const e = Object.assign(new Error('CTR_RESOLVE_REQUIRED: choose a resolution (replaced, repaired or written off) to close this tool report'), { code: '23514' });
    expect(classifyMutationError(e).detail).toBe('Choose a resolution to finish this tool report. Open Crews, Tools.');
  });
});

describe('#2587 record-linked task refusals surface their own sentence (AC-RLT-002, AC-RLT-006)', () => {
  const quiet = { suppressCapture: true } as const;
  it('AC-RLT-002 the guard\'s 23505 and the unique-index backstop read the same', () => {
    const guard = classifyMutationError(Object.assign(new Error('an open task already exists for this record'), { code: '23505' }), undefined, quiet);
    const index = classifyMutationError(
      Object.assign(new Error('duplicate key value violates unique constraint "tasks_expense_claim_open_uniq"'), { code: '23505' }), undefined, quiet);
    expect(guard.headline).toBe('A task is already open');
    expect(index.headline).toBe('A task is already open');
    expect(index.detail).toBe(guard.detail);
    expect(index.detail).not.toContain('duplicate key');
  });
  it('AC-RLT-006 a finished record shows its own sentence', () => {
    const out = classifyMutationError(Object.assign(new Error('this record is already finished'), { code: '23514' }), undefined, quiet);
    expect(out.headline).toBe('A task rule applies');
    expect(out.detail).toBe('this record is already finished');
  });
  it('AC-RLT-001 "choose a record you can open" (42501) passes through, not the generic permission copy', () => {
    const out = classifyMutationError(Object.assign(new Error('choose a record you can open'), { code: '42501' }), undefined, quiet);
    expect(out.detail).toBe('choose a record you can open');
  });
  it('AC-RLT-009 two links or link plus proof give a plain sentence, not constraint text', () => {
    const two = classifyMutationError(Object.assign(new Error('new row violates check constraint "tasks_one_record_link"'), { code: '23514' }), undefined, quiet);
    const proof = classifyMutationError(Object.assign(new Error('new row violates check constraint "tasks_record_link_no_proof"'), { code: '23514' }), undefined, quiet);
    expect(two.detail).toBe('A task can follow one record at a time.');
    expect(proof.detail).toContain('requires proof');
  });
  it('#3484 a due date before the start date gives a plain sentence, not constraint text', () => {
    const out = classifyMutationError(Object.assign(new Error('new row for relation "tasks" violates check constraint "tasks_end_on_or_after_start"'), { code: '23514' }), undefined, quiet);
    expect(out.detail).toBe('A due date must be on or after the start date.');
  });
  it('#3485 a work order end date before its start date gives a plain sentence, not constraint text', () => {
    const out = classifyMutationError(Object.assign(new Error('new row for relation "work_orders" violates check constraint "work_orders_end_on_or_after_start"'), { code: '23514' }), undefined, quiet);
    expect(out.detail).toBe('An end date must be on or after the start date.');
    expect(out.headline).toBe('A work order rule applies');
  });
});

describe('a database refusal reads as its own sentence, never its code (#2745)', () => {
  it('a rule with no mapper of its own shows the catalogue sentence instead of the generic "refresh"', () => {
    const e = Object.assign(new Error('PCI_CREW: you are not in that crew today'), { code: '23514' });
    const c = classifyMutationError(e, undefined, { suppressCapture: true });
    expect(c.detail).toMatch(/not on this work order today/);
    expect(c.detail).not.toMatch(/refresh|PCI_/i);
  });
  it('a code with no sentence still drops its prefix', () => {
    const e = Object.assign(new Error('ZZZ_UNKNOWN: something plain'), { code: '22023' });
    expect(classifyMutationError(e, undefined, { suppressCapture: true }).detail).toBe('something plain');
  });
});

describe('joinSentences (JOB-I18N-STOP: no doubled full stop)', () => {
  it('adds the stop only when the headline has none', async () => {
    const { joinSentences } = await import('./classifyMutationError');
    expect(joinSentences('Update failed', 'Try again.')).toBe('Update failed. Try again.');
    expect(joinSentences('That already exists.', 'Another record uses it.')).toBe('That already exists. Another record uses it.');
    expect(joinSentences("Request timed out — we couldn't confirm whether it saved.", 'Reload.')).not.toContain('..');
  });
});

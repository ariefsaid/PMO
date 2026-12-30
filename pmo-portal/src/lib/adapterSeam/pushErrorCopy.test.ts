/**
 * I-5 / I-14 / I-15 / I-6 — the ONE place a persisted `push_error` becomes something a human reads.
 *
 * The rendered Discover pass (p3bc-rendered-discover review (2026-07-22, in git history)) found raw adapter
 * tokens (`budget-category-unmapped`, `erpnext-activity-type-missing: …`) reaching the DOM on BOTH
 * push surfaces, and Retry offered for failures retry can never fix. Both are properties of the CODE,
 * so both belong in one tested function rather than two hand-written ladders in two components.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, it, expect } from 'vitest';
import i18next from 'i18next';
import { setOrgTerms } from '@/src/lib/i18n/orgTerms';
import { describePushError, describePushMutationError, TRANSLATED_PUSH_ERRORS } from './pushErrorCopy';
import { AppError } from '../appError';
import { RAW_ADAPTER_TOKEN } from '../testing/rawAdapterToken';

/** Every code that any writer can persist into `*_erp_mirror.push_error` today. */
const ALL_CODES = [
  'budget-category-unmapped',
  'budget-multi-fiscal-year',
  'budget-draft-rival-on-grain',
  'budget-enforcement-absent',
  'cross-org-link-rejected',
  'employee-unlinked',
  'project-unmapped',
  'activity-type-unconfigured',
  'commit-rejected',
  'config-rejected',
  'command-held',
  'external-unreachable',
  'DISPATCH_FAILED',
  // rm-1472 / M-2 — the two reasons a parked replacement push is held once the fence settles.
  'budget-archive-cancellation-held',
  'budget-archive-resume-actor-unauthorized',
] as const;

describe('describePushError — no raw adapter token may reach the DOM (I-5/I-15)', () => {
  it.each(ALL_CODES)('%s renders as a sentence, never as the bare token', (code) => {
    const copy = describePushError(code);
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
    expect(copy.message.length).toBeGreaterThan(20);
    // a sentence, not a slug
    expect(copy.message).toMatch(/[.!]$/);
  });

  it('strips the `code: detail` shape the timesheet writer persists', () => {
    const copy = describePushError("activity-type-unconfigured: binding config has no default_activity_type");
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
    expect(copy.message).not.toContain('activity-type-unconfigured');
  });

  it('an UNKNOWN code is still never printed raw — it is named as unclassified', () => {
    const copy = describePushError('erpnext-activity-type-missing: no Activity Type on the binding');
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
    expect(copy.message).toMatch(/could not be classified|unrecognised|unexpected/i);
  });

  it('null / empty is a real state, not a blank string', () => {
    expect(describePushError(null).message).toMatch(/no reason was recorded/i);
    expect(describePushError('').message).toMatch(/no reason was recorded/i);
  });
});

describe('describePushError — Retry is withheld where it provably cannot work (I-14)', () => {
  // ERP-side / PMO-config causes: the SAME command re-run changes nothing until a human fixes the
  // cause elsewhere. Offering Retry there is a button that can only ever fail — the exact contract the
  // budget surface already gets right for `unstamped-activation`.
  it.each([
    'activity-type-unconfigured',
    'employee-unlinked',
    'project-unmapped',
    'cross-org-link-rejected',
    'config-rejected',
    'budget-multi-fiscal-year',
    'budget-draft-rival-on-grain',
  ])('%s is NOT retryable and names what must change first', (code) => {
    const copy = describePushError(code);
    expect(copy.retryable).toBe(false);
    expect(copy.remedy).toBeTruthy();
    expect(copy.remedy).not.toMatch(RAW_ADAPTER_TOKEN);
  });

  it.each(['external-unreachable', 'commit-rejected', 'budget-category-unmapped', 'DISPATCH_FAILED'])(
    '%s IS retryable',
    (code) => {
      expect(describePushError(code).retryable).toBe(true);
    },
  );

  it('an UNKNOWN code stays retryable — fail OPEN on the affordance, never silently strand an operator', () => {
    expect(describePushError('brand-new-failure-class').retryable).toBe(true);
  });
});

describe('describePushError — a transport failure is not a gate rejection (I-6)', () => {
  it('external-unreachable is transport: nothing on screen was fixable', () => {
    const copy = describePushError('external-unreachable');
    expect(copy.transport).toBe(true);
  });

  it('a gate rejection is NOT transport', () => {
    expect(describePushError('budget-category-unmapped').transport).toBe(false);
    expect(describePushError('commit-rejected').transport).toBe(false);
  });
});

describe('describePushError — budget-enforcement-absent states the money consequence (I-7)', () => {
  it('says ERPNext is enforcing NO budget, not that it is enforcing the previous one', () => {
    const copy = describePushError('budget-enforcement-absent: cancelled BUDGET-0001, create failed');
    expect(copy.message).toMatch(/no budget/i);
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
  });
});

/**
 * ⚑ MEDIUM-1 (money-safety audit round 7) — the SWEEP's two park reasons are classified, because they
 * are the states in which the release affordance is (correctly) withheld. A withheld button with an
 * unclassified "could not be classified against a known cause" beside it is the dead end this program
 * keeps removing: the operator is told neither what happened nor what to do. Both are RETRYABLE — Retry
 * is precisely their route out, since the sweep parked the row rather than rejecting the budget.
 */
describe('describePushError — the sweep park reasons are classified, not generic (MEDIUM-1)', () => {
  it('budget-push-attempts-exhausted says the recovery gave up, and offers retry as the way out', () => {
    const copy = describePushError('budget-push-attempts-exhausted');
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
    expect(copy.message, 'never the unclassified fallback').not.toMatch(/could not be classified/i);
    expect(copy.message).toMatch(/attempt|retr/i);
    expect(copy.retryable, 'Retry is the operator route out — the budget itself was never rejected').toBe(true);
    expect(copy.remedy ?? copy.message).toBeTruthy();
  });

  it('budget-push-no-outbox-candidate says there is no queued command, and stays retryable', () => {
    const copy = describePushError('budget-push-no-outbox-candidate');
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
    expect(copy.message).not.toMatch(/could not be classified/i);
    expect(copy.retryable).toBe(true);
  });
});

/**
 * ⚑ round-12 MINOR 3 — 0158 persists the HOLD's OWN reason on a `held` timesheet mirror for the first
 * time (`recovery-probe-failed:` / `recovery-inconclusive-absence:` / `recovery-reissue-unauthorized:`,
 * `adapterSeam/dispatch.ts:320/351/391`). None was in `CODES`, so the slice's most money-sensitive row
 * rendered "a reason this screen could not be classified" — AND, because the unknown fallback is
 * retryable, a Retry whose only possible answer is the outbox's inert `held` branch. A `held` command
 * is resolved by a person (release or attest what ERPNext holds), never by re-running the same command.
 */
describe('describePushError — the recovery hold reasons are classified + NOT retryable (MINOR 3)', () => {
  it.each([
    'recovery-probe-failed',
    'recovery-inconclusive-absence',
    'recovery-reissue-unauthorized',
  ])('%s is a sentence, never the bare token, and never the unclassified fallback', (code) => {
    const copy = describePushError(`${code}: internal adapter detail that must not leak`);
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
    expect(copy.message, 'never the unclassified fallback').not.toMatch(/could not be classified/i);
    expect(copy.message.length).toBeGreaterThan(20);
    expect(copy.message).toMatch(/[.!]$/);
  });

  it.each([
    'recovery-probe-failed',
    'recovery-inconclusive-absence',
    'recovery-reissue-unauthorized',
  ])('%s withholds Retry (a held command re-run only lands the inert held branch) and names the human route out', (code) => {
    const copy = describePushError(code);
    expect(copy.retryable, 'a held command is resolved by a person, not by retrying').toBe(false);
    expect(copy.remedy, 'a withheld button must name its route out (C-3)').toBeTruthy();
    expect(copy.remedy).not.toMatch(RAW_ADAPTER_TOKEN);
  });

  // The attestation (0159) moves the mirror `held` -> `failed` and leaves this code; it reaches the SAME
  // attention queue, so it must classify — not read "could not be classified" like the recovery codes
  // above once did. Retryable: PMO confirmed ERPNext holds nothing, so a fresh push is the way out.
  it('operator-attested-no-erp-document is a classified, retryable sentence — not the unclassified fallback', () => {
    const copy = describePushError('operator-attested-no-erp-document: by <uuid> — checked ERPNext');
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
    expect(copy.message).not.toMatch(/could not be classified/i);
    expect(copy.message).toMatch(/[.!]$/);
    expect(copy.retryable).toBe(true);
  });
});

describe('FR-ECA-030 a step on a purchase ordered before the ERP connection', () => {
  it('FR-ECA-030 pre-cutover reads as information, never an error, and offers no retry', () => {
    const copy = describePushError('pre-cutover');
    expect(copy).toMatchObject({
      code: 'pre-cutover',
      message: 'Not sent: this purchase started before the ERP connection',
      severity: 'info',
      retryable: false,
      transport: false,
    });
    expect(copy.remedy, 'a withheld button still names where the work goes').toBeTruthy();
    expect(copy.remedy, 'nothing was saved, and the copy says so').toMatch(/nothing was saved/i);
    expect(copy.message).not.toMatch(/error|fail|refus|reject/i);
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
  });

  it('classifies a live rejection by its code, not its prose', () => {
    expect(describePushMutationError(new AppError('not sent: this purchase started before the ERP connection', 'pre-cutover')).severity).toBe('info');
  });

  it('no other code is marked as information', () => {
    for (const code of ALL_CODES) expect(describePushError(code).severity).toBeUndefined();
  });
});

describe('#1364 — a refusal before writing tells the user what to fix', () => {
  it.each([
    ['budget-project-start-date-missing', /start and end dates/i],
    ['budget-fiscal-year-unresolved', /fiscal year/i],
    ['budget-fiscal-year-ambiguous', /overlap/i],
    ['budget-multi-fiscal-year-unphased', /fiscal year on every budget line/i],
  ])('%s: names the fix and withholds a Retry that cannot succeed', (code, remedy) => {
    const copy = describePushError(code);
    expect(copy.code).toBe(code);
    expect(copy.retryable).toBe(false);
    expect(copy.remedy).toMatch(remedy);
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
  });

  it('a finalize that kept refusing reads as a classified sentence and withholds a Retry that meets the same rule', () => {
    const copy = describePushError('outbox-finalize-refused');
    expect(copy.code).toBe('outbox-finalize-refused');
    expect(copy.retryable).toBe(false);
    expect(copy.remedy).toBeTruthy();
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
  });
});

describe('describePushError — the refusals Odoo sends raise (#1504 S8-T6)', () => {
  const cases: Array<[string, RegExp, boolean]> = [
    ['validation', /refused/i, true],
    ['ambiguous', /two .*match/i, false],
    ['unit-unmapped', /unit/i, false],
    ['item-category-missing', /category/i, false],
    ['analytic-plan-unset', /plan/i, false],
  ];
  it.each(cases)('%s is classified in plain words, with no token or model name', (code, words, retryable) => {
    const copy = describePushError(code);
    expect(copy.code).toBe(code);
    expect(copy.message).toMatch(words);
    expect(copy.retryable).toBe(retryable);
    expect(copy.message).not.toMatch(/odoo|res\.|account\.|product\./i);
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
  });

  it('a held send says a person decides, and offers no retry', () => {
    const copy = describePushError('command-held');
    expect(copy.retryable).toBe(false);
    expect(copy.message).toMatch(/person/i);
  });

  it('a live mutation error carrying the token classifies the same', () => {
    expect(describePushMutationError(new Error('ambiguous')).code).toBe('ambiguous');
  });
});

describe('describePushError — PO revise push refusal reason codes (#1998)', () => {
  const REVISE_CODES = [
    'revision_superseded',
    'revision-superseded',
    'po_has_submitted_bill',
    'revision_not_issued',
    'po_not_found',
    'below-received',
  ] as const;

  it.each(REVISE_CODES)('%s renders as plain words sentence with remedy, not raw token or unclassified fallback', (code) => {
    const copy = describePushError(code);
    expect(copy.code).toBe(code);
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
    expect(copy.message).not.toMatch(/could not be classified|unrecognised|unexpected/i);
    expect(copy.message.length).toBeGreaterThan(15);
    expect(copy.retryable).toBe(false);
    expect(copy.remedy).not.toBeNull();
    expect(copy.remedy).not.toMatch(RAW_ADAPTER_TOKEN);
  });

  it('classifies commit-rejected prefixed revise refusals', () => {
    const copy = describePushError('commit-rejected: po_has_submitted_bill');
    expect(copy.code).toBe('po_has_submitted_bill');
    expect(copy.message).not.toContain('commit-rejected');
    expect(copy.message).not.toMatch(/could not be classified/i);
    expect(copy.retryable).toBe(false);
  });

  it('classifies below-received with line item details', () => {
    const copy = describePushError('commit-rejected: below-received: Cable tray');
    expect(copy.code).toBe('below-received');
    expect(copy.message).not.toContain('below-received');
    expect(copy.message).not.toMatch(/could not be classified/i);
    expect(copy.retryable).toBe(false);
  });
});

describe('describePushError — the register and maintenance refusals (#1511 F4)', () => {
  it('names an asset that is not in the Odoo register, with the route out, and no retry', () => {
    const copy = describePushError('equipment-not-linked');
    expect(copy.code).toBe('equipment-not-linked');
    expect(copy.message).toBe('This asset is not linked to the Odoo register yet.');
    expect(copy.retryable).toBe(false);
    expect(copy.remedy).toMatch(/match/i);
  });

  it('names a vehicle/equipment mix-up in the record kind', () => {
    const copy = describePushError('equipment-kind-mismatch');
    expect(copy.message).toBe('A vehicle takes a service log; equipment takes a maintenance request.');
    expect(copy.retryable).toBe(false);
    expect(copy.remedy).not.toBeNull();
  });

  it('names the register role rule, and says who can change the register', () => {
    const copy = describePushError('register-role');
    expect(copy.message).toBe('Only an Admin or Project Manager can change the register.');
    expect(copy.retryable).toBe(false);
    expect(copy.remedy).toMatch(/Admin|Project Manager/);
  });

  it('the three codes reach the DOM as sentences, never as tokens', () => {
    for (const code of ['equipment-not-linked', 'equipment-kind-mismatch', 'register-role']) {
      expect(describePushError(code).message).not.toMatch(RAW_ADAPTER_TOKEN);
    }
  });

  it('names a reused asset identity, and each unresolvable picker, as a sentence with a route out and no retry', () => {
    for (const code of ['record-id-invalid', 'vehicle-model-invalid', 'stage-invalid', 'service-type-invalid', 'vendor-invalid']) {
      const copy = describePushError(code);
      expect(copy.code).toBe(code);
      expect(copy.message).not.toMatch(/could not be classified/i);
      expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
      expect(copy.retryable).toBe(false);
      expect(copy.remedy).not.toBeNull();
    }
  });

  // #2174 — the two refusals the Odoo 20 mapping added: a duration with no window to derive it from, and a request state
  // Odoo 20 does not offer. Both are fixed on the form, so neither is retryable.
  it('names a duration with no scheduled start, and a request state Odoo does not offer, as sentences with a route out', () => {
    for (const code of ['schedule-date-required', 'request-state-invalid']) {
      const copy = describePushError(code);
      expect(copy.code).toBe(code);
      expect(copy.message).not.toMatch(/could not be classified/i);
      expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
      expect(copy.retryable).toBe(false);
      expect(copy.remedy).not.toBeNull();
    }
  });

  // #2174 (review Minor-3): Odoo 20 keeps five request states — a remedy naming four of them steers the person to a
  // pick-list offering a fifth the copy never mentions. The copy ships in English only (no translation layer here).
  it('the request-state remedy names every maintenance state Odoo keeps, in plain words', () => {
    const remedy = describePushError('request-state-invalid').remedy ?? '';
    for (const word of ['in progress', 'changes requested', 'approved', 'done', 'cancelled']) {
      expect(remedy).toContain(word);
    }
  });
});

describe('organisation wording in push messages', () => {
  afterEach(() => setOrgTerms({}));
  it('uses the Indonesian term for untranslated English app copy', async () => {
    await i18next.changeLanguage('id');
    try {
      setOrgTerms({ id: { project: { singular: 'pekerjaan', plural: 'pekerjaan-pekerjaan' } } });
      expect(describePushError('analytic-plan-unset').message).toContain('pekerjaan-pekerjaan');
      expect(describePushError('analytic-plan-unset').message).toContain('this pekerjaan');
    } finally {
      await i18next.changeLanguage('en');
    }
  });
  it('renames app copy without changing the supplied account', () => {
    setOrgTerms({ en: { project: { singular: 'job', plural: 'jobs' } } });
    const copy = describePushError('budget-project-start-date-missing: account=Project Phoenix');
    expect(copy.message).toContain('The job has no start date');
    expect(copy.message).toContain('Account: Project Phoenix');
    expect(copy.remedy).toContain('job start');
  });
});

/**
 * ⚑ M-1 (review r8) — a binding that names no ERP company. The refusal used to ride on the generic
 * `commit-rejected` code, whose copy says "ERPNext understood the request and refused it" and which is
 * RETRYABLE. Both halves were false: ERPNext was never called (the body refuses before any request), and
 * no number of retries creates the missing setting. It now has its own code, its own non-retryable copy
 * and a remedy that names the exact screen.
 */
describe('describePushError — a binding with no ERP company (M-1)', () => {
  it('is its own code: retryable once the setting is made, and the remedy names the setting', () => {
    const copy = describePushError('erp-company-unset: Purchase Order: set the ERP company in Administration → Integrations before sending this document');
    expect(copy.code).toBe('erp-company-unset');
    expect(copy.retryable, 'the sweep never re-drives it, so the person\'s Retry after the setting is the way forward').toBe(true);
    expect(copy.message).not.toMatch(RAW_ADAPTER_TOKEN);
    expect(copy.message).not.toMatch(/could not be classified/i);
    expect(copy.message).toMatch(/[.!]$/);
    expect(copy.remedy, 'the remedy names where the setting is made').toMatch(/Administration → Integrations/);
    expect(copy.remedy).not.toMatch(RAW_ADAPTER_TOKEN);
  });

  it('says nothing was sent, rather than claiming ERPNext refused it', () => {
    const copy = describePushError('erp-company-unset');
    expect(copy.message).toMatch(/nothing was sent/i);
    expect(copy.message).not.toMatch(/ERPNext understood/i);
    expect(copy.transport, 'nothing reached ERPNext, but nothing on screen is an ERP fault either').toBe(false);
  });

  // The remedy is an operator SETTING, so the copy ships in BOTH catalogues (M-1: "en + id").
  it.each(['en', 'id'])('ships a translated message + remedy in the %s catalogue', (locale) => {
    const catalogue = JSON.parse(
      readFileSync(resolve(__dirname, `../../../public/locales/${locale}/project.json`), 'utf8'),
    ) as { projectDetail: { budget: { pushError: Record<string, { message: string; remedy: string }> } } };
    const entry = catalogue.projectDetail.budget.pushError['erp-company-unset'];
    expect(entry?.message).toBeTruthy();
    expect(entry?.remedy).toMatch(/Administr/);
    expect(TRANSLATED_PUSH_ERRORS.has('erp-company-unset')).toBe(true);
  });
});

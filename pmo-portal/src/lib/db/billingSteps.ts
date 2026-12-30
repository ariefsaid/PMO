import { supabase } from '@/src/lib/supabase/client';
import { nullableArg } from './nullableArg';
import { AppError, toAppError } from '@/src/lib/appError';
import { fetchAllPages, refuseCutList } from '@/src/lib/pagedRead';

/**
 * Billing steps per claim, and step templates (#2680; migrations 1365-1369). A claim's step is the existing
 * `claim_billing_stages` row; every write is a SECURITY DEFINER RPC (no client write grant exists) and every rule lives there. A
 * database refusal names its reason in `details` (e.g. `stage-not-editable`, `claim-invoiced`); that becomes the AppError code.
 */

/** A template has at most 20 steps, each with at most 20 checklist items (the tables' checks). */
const STEP_LIMIT = 20;

export type { WaitingStep } from './billingOverview';

function fail(error: { message: string; code?: string; details?: string | null }): never {
  const detail = typeof error.details === 'string' && /^[a-z][a-z-]*$/.test(error.details) ? error.details : undefined;
  throw new AppError(error.message, detail ?? error.code);
}

export interface StepInput {
  name: string;
  templateStepId?: string;
  claimEvidenceEnabled?: boolean;
  /** A role from the organisation's role set; null/absent = nobody in particular. */
  ownerRole?: string | null;
  /** Whole days, 1 to 365; null = none. */
  targetDays?: number | null;
  /** The step's own target date (ISO day); wins over target days. Claim steps only. */
  targetOn?: string | null;
  clientSide?: boolean;
  optional?: boolean;
  /** The step at which the invoice is raised (#3022): the invoice waits only for the steps before it; at most one per list. */
  invoiceStep?: boolean;
  documents?: Array<{ name: string; required: boolean }>;
  /** The built-in role key that owns this step on a work order's list (migration 1771); null = nobody in particular. */
  ownerRoleKey?: string | null;
  /** Role keys that do not see this step on a work order's list; the named person is exempt. */
  hiddenFromRoleKeys?: string[];
}

export interface StepTemplate {
  id: string;
  name: string;
  steps: Array<StepInput & { position: number }>;
}

export interface StepPatch {
  name?: string;
  ownerRole?: string | null;
  targetDays?: number | null;
  targetOn?: string | null;
  clientSide?: boolean;
  optional?: boolean;
}

export interface OverdueClaimStep {
  claimId: string;
  stepName: string;
  daysOver: number;
}

export interface TemplateStepRoles {
  position: number;
  ownerRoleKey: string | null;
  hiddenFromRoleKeys: string[];
}

const stepPayload = (s: StepInput) => ({
  name: s.name,
  ...(s.templateStepId ? { template_step_id: s.templateStepId } : {}),
  ...(s.claimEvidenceEnabled !== undefined ? { claim_evidence_enabled: s.claimEvidenceEnabled } : {}),
  ...(s.ownerRole !== undefined ? { owner_role: s.ownerRole } : {}),
  ...(s.targetDays !== undefined ? { target_days: s.targetDays } : {}),
  ...(s.targetOn !== undefined ? { target_on: s.targetOn } : {}),
  ...(s.clientSide ? { client_side: true } : {}),
  ...(s.optional ? { optional: true } : {}),
  ...(s.invoiceStep ? { invoice_step: true } : {}),
  ...(s.documents ? { documents: s.documents.map((d) => ({ name: d.name, required: d.required })) } : {}),
});

function patchPayload(p: StepPatch) {
  const out: Record<string, string | number | boolean | null> = {};
  if (p.name !== undefined) out.name = p.name;
  if (p.ownerRole !== undefined) out.owner_role = p.ownerRole;
  if (p.targetDays !== undefined) out.target_days = p.targetDays;
  if (p.targetOn !== undefined) out.target_on = p.targetOn;
  if (p.clientSide !== undefined) out.client_side = p.clientSide;
  if (p.optional !== undefined) out.optional = p.optional;
  return out;
}

export async function listStepTemplates(): Promise<StepTemplate[]> {
  const data = await fetchAllPages((from, to) => supabase.from('billing_step_templates')
    .select('id,name,steps:billing_step_template_steps(id,position,name,owner_role,owner_role_key,hidden_from_role_keys,target_days,client_side,optional,invoice_step,claim_evidence_enabled,documents:billing_step_template_documents(position,name,required))')
    .is('archived_at', null).order('name').order('id').range(from, to)
    .then((page) => { if (page.error) fail(page.error); return page; }));
  return data.map((t) => ({
    id: t.id,
    name: t.name,
    steps: [...(t.steps ?? [])].sort((a, b) => a.position - b.position).slice(0, STEP_LIMIT).map((s) => ({
      position: s.position,
      name: s.name,
      templateStepId: s.id,
      claimEvidenceEnabled: s.claim_evidence_enabled,
      ownerRole: s.owner_role,
      ownerRoleKey: s.owner_role_key,
      hiddenFromRoleKeys: s.hidden_from_role_keys,
      targetDays: s.target_days,
      clientSide: s.client_side,
      optional: s.optional,
      invoiceStep: s.invoice_step,
      documents: [...(s.documents ?? [])].sort((a, b) => a.position - b.position).map((d) => ({ name: d.name, required: d.required })),
    })),
  }));
}

/** `openedStepIds` = the template's step ids as the form started from them: the database refuses an older copy (SAV_CHANGED, #3797). */
export async function saveStepTemplate(templateId: string | null, name: string, steps: StepInput[], openedStepIds?: readonly string[]): Promise<string> {
  const { data, error } = await supabase.rpc('save_billing_step_template', {
    // The function has no default for p_template: a new template sends null.
    p_template: nullableArg(templateId), p_name: name, p_steps: steps.map(stepPayload),
    ...(openedStepIds ? { p_expected_step_ids: [...openedStepIds] } : {}),
  });
  if (error) fail(error);
  const id = String(data);
  // The save recreates the steps; their owner role key and hidden-from list go in with the roles function (Admin or Finance, as the save).
  if (steps.some((s) => s.ownerRoleKey || (s.hiddenFromRoleKeys?.length ?? 0) > 0)) {
    await setTemplateStepRoles(id, steps.map((s, i) => ({ position: i + 1, ownerRoleKey: s.ownerRoleKey ?? null, hiddenFromRoleKeys: s.hiddenFromRoleKeys ?? [] })));
  }
  return id;
}

export async function archiveStepTemplate(templateId: string): Promise<void> {
  const { error } = await supabase.rpc('archive_billing_step_template', { p_template: templateId });
  if (error) fail(error);
}

export async function loadStepTemplateOntoProject(projectId: string, templateId: string): Promise<number> {
  const { data, error } = await supabase.rpc('load_billing_step_template_onto_project', { p_project: projectId, p_template: templateId });
  if (error) fail(error);
  return Number(data);
}

export async function loadStepTemplateOntoClaim(claimId: string, templateId: string): Promise<number> {
  const { data, error } = await supabase.rpc('load_billing_step_template_onto_claim', { p_claim: claimId, p_template: templateId });
  if (error) fail(error);
  return Number(data);
}

export async function updateClaimStep(stageId: string, patch: StepPatch): Promise<void> {
  const { error } = await supabase.rpc('update_claim_billing_step', { p_stage: stageId, p_patch: patchPayload(patch) });
  if (error) fail(error);
}

export async function addClaimStep(claimId: string, afterPosition: number, step: StepInput): Promise<string> {
  const { data, error } = await supabase.rpc('add_claim_billing_step', { p_claim: claimId, p_after_position: afterPosition, p_step: stepPayload(step) });
  if (error) fail(error);
  return String(data);
}

export async function removeClaimStep(stageId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('remove_claim_billing_step', { p_stage: stageId, p_reason: reason });
  if (error) fail(error);
}

export async function moveClaimStep(stageId: string, newPosition: number): Promise<void> {
  const { error } = await supabase.rpc('move_claim_billing_step', { p_stage: stageId, p_new_position: newPosition });
  if (error) fail(error);
}

/** One overdue current step per claim of a project (the claim list marker). */
export async function getOverdueStepsByClaim(projectId: string): Promise<OverdueClaimStep[]> {
  const { data, error } = await supabase.rpc('overdue_billing_steps_by_claim', { p_project: projectId });
  if (error) fail(error);
  return refuseCutList(data).map((r) => ({ claimId: r.claim_id, stepName: r.step_name, daysOver: Number(r.days_over) }));
}

/** The organisation's default billing step template id, or null when none is chosen (then no work order gets a list). */
export async function getDefaultStepTemplateId(): Promise<string | null> {
  const { data, error } = await supabase.from('org_billing_step_settings').select('default_template_id').maybeSingle();
  if (error) throw toAppError(error);
  return data?.default_template_id ?? null;
}

export async function setDefaultStepTemplate(templateId: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_default_billing_step_template', { p_template: nullableArg(templateId) });
  if (error) throw toAppError(error);
}

export async function setTemplateStepRoles(templateId: string, roles: TemplateStepRoles[]): Promise<void> {
  const { error } = await supabase.rpc('set_billing_step_template_roles', {
    p_template: templateId,
    p_roles: roles.map((r) => ({ position: r.position, owner_role_key: r.ownerRoleKey, hidden_from_role_keys: r.hiddenFromRoleKeys })),
  });
  if (error) throw toAppError(error);
}

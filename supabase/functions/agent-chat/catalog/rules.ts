export const CLOSED_ACTION_PATTERNS = [/(^|_)(approve|reject|return|decide|post|pay|cancel|void|delete|archive|activate|release|reverse)(_|$)/, /^set_/, /_settings$/];
export const GLOBAL_DENY_COLUMN = /^(org_id|import_batch_id|imported_at|import_key|client_request_id|.*(file_url|file_path|storage_path|link|token|secret).*|email|phone)$/;
export const MAX_DESC = 160;

export function checkActionTarget(action: { target: string; fixed: Record<string, unknown> }, restricted: readonly string[] = []): string | undefined {
  const { target, fixed } = action;
  if (CLOSED_ACTION_PATTERNS.some((pattern) => pattern.test(target)) || ['transition_project', 'transition_work_order'].includes(target) || restricted.includes(target)) return `closed action target: ${target}`;
  if (target.startsWith('transition_') && fixed.p_to !== 'Submitted') return `transition target must be Submitted: ${target}`;
  return undefined;
}

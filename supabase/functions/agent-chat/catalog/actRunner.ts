import type { CatalogAction } from './types.ts';
import type { DeputyContext, SupabaseLikeWithWrites } from '../../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { asRpc } from '../looseClient.ts';
import { buildSitePayload } from './sitePayload.ts';

export function buildPayload(a: CatalogAction, args: Record<string, unknown>, clientRequestId: string): Record<string, unknown> {
  const mappings = a.payload ?? [];
  const grouped = new Set(mappings.flatMap((mapping) => mapping.from));
  const names = new Set(a.args.map((arg) => arg.name));
  const safeArgs = Object.fromEntries(Object.entries(args).filter(([key]) => names.has(key)));
  const site = mappings.length ? buildSitePayload(a.name, safeArgs, clientRequestId) : undefined;
  if (site && mappings.every((mapping) => mapping.param in site && mapping.from.every((key) => names.has(key)))) return { ...site, ...a.fixed };
  const out: Record<string, unknown> = {};
  for (const arg of a.args) {
    const value = args[arg.name];
    if (!grouped.has(arg.name) && value !== undefined) out[arg.param ?? arg.name] = value;
  }
  for (const mapping of mappings) {
    const fields = a.args.filter((arg) => mapping.from.includes(arg.name));
    if (fields.length === 1 && (fields[0].type === 'array' || fields[0].type === 'object')) {
      if (args[fields[0].name] !== undefined) out[mapping.param] = args[fields[0].name];
    } else {
      out[mapping.param] = Object.fromEntries(fields.filter((arg) => args[arg.name] !== undefined).map((arg) => [arg.param ?? arg.name, args[arg.name]]));
    }
  }
  if (a.name === 'save_timesheet_week' && out.p_timesheet_id === undefined) out.p_timesheet_id = null;
  if (a.clientRequestParam) out[a.clientRequestParam] = clientRequestId;
  return { ...out, ...a.fixed };
}

export async function runCatalogAction(a: CatalogAction, args: Record<string, unknown>, ctx: DeputyContext, clientRequestId: string) {
  const payload = buildPayload(a, args, clientRequestId);
  if (a.kind === 'rpc') {
    const rpc = asRpc(ctx.supabase);
    if (!rpc) return { error: 'act: rpc is not available in this context' };
    const { data, error } = await rpc.rpc(a.target, payload);
    const code = (error as { code?: string } | null)?.code;
    // A report that changed after this change was prepared is never overwritten or replayed: nothing was saved, the person prepares it again from the current report.
    if (error && code === 'DS002') return { refused: true, message: 'This site report changed after the change was prepared. Nothing was saved. Prepare the change again to see the current report.', code };
    if (error) return { refused: true, message: (error as { message?: string }).message ?? 'The database refused this change.', code };
    return { ok: true, id: typeof data === 'string' ? data : (data as { id?: string } | null)?.id ?? null, link: a.link };
  }
  if (a.kind === 'insert') {
    const sb = ctx.supabase as SupabaseLikeWithWrites;
    const { data, error } = await sb.from(a.target).insert(payload).select().single();
    if (error) return { refused: true, message: (error as { message?: string }).message ?? 'The database refused this change.', code: (error as { code?: string }).code };
    return { ok: true, id: (data as { id?: string } | null)?.id ?? null, link: a.link };
  }
  return { error: 'act: custom actions run through their own handler' };
}

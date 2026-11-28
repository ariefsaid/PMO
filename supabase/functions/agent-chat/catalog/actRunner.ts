import type { CatalogAction } from './types.ts';
import type { DeputyContext, SupabaseLikeWithWrites } from '../../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { asRpc } from '../looseClient.ts';

export function buildPayload(a: CatalogAction, args: Record<string, unknown>, clientRequestId: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const arg of a.args) {
    const value = args[arg.name];
    if (value !== undefined) out[arg.param ?? arg.name] = value;
  }
  if (a.clientRequestParam) out[a.clientRequestParam] = clientRequestId;
  return { ...out, ...a.fixed };
}

export async function runCatalogAction(a: CatalogAction, args: Record<string, unknown>, ctx: DeputyContext, clientRequestId: string) {
  const payload = buildPayload(a, args, clientRequestId);
  if (a.kind === 'rpc') {
    const rpc = asRpc(ctx.supabase);
    if (!rpc) return { error: 'act: rpc is not available in this context' };
    const { data, error } = await rpc.rpc(a.target, payload);
    if (error) return { refused: true, message: (error as { message?: string }).message ?? 'The database refused this change.', code: (error as { code?: string }).code };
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

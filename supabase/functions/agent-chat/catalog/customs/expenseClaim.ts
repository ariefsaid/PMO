import type { DeputyContext } from '../../../../../pmo-portal/src/lib/agent/runtime/port.ts';

type Values = Record<string, unknown>;
type InsertResult = { data: unknown; error: { message?: string; code?: string } | null };
type WriteClient = { from(table: string): { insert(value: unknown): { select(): PromiseLike<InsertResult> & { single(): PromiseLike<InsertResult> } } } };
export async function runExpenseClaim(args: Values, ctx: DeputyContext) {
  const client = ctx.supabase as unknown as WriteClient;
  const { data, error } = await client.from('expense_claims').insert({ kind: 'claim', title: args.title, purpose: args.purpose ?? null, project_id: args.project ?? null, budget_category: args.budgetCategory ?? null }).select().single();
  if (error) return { refused: true, message: error.message ?? 'The database refused this change.', ...(error.code ? { code: error.code } : {}) };
  const id = (data as { id?: string } | null)?.id;
  if (!id) return { refused: true, message: 'The claim could not be created.' };
  const lines = (args.lines as Values[]).map((line) => ({ claim_id: id, expense_date: line.date, expense_type: line.type, description: line.description, amount: line.amount }));
  const result = await client.from('expense_claim_lines').insert(lines).select();
  // The claim itself is saved and cannot be deleted, so the answer says so and the same request never makes a second one.
  if (result.error) return { partial: true, id, link: '/expenses/:id', message: `The claim was created without its lines (${result.error.message ?? 'they were refused'}). Open the claim and add them there.`, ...(result.error.code ? { code: result.error.code } : {}) };
  return { ok: true, id, link: '/expenses/:id', message: 'Add receipt photos in the app.' };
}

import type { PaymentRequestDetail, PaymentRequestStep, WithheldTaxType } from '@/src/lib/paymentRequests/contract';

type Event = PaymentRequestDetail['events'][number];
/** One line of the history. `files` counts the files of a first send, and `replaced` names the newer versions that a later send carries. */
export interface HistoryEntry { event: Event; step: PaymentRequestStep | null; again: boolean; files: number; replaced: { name: string; document: string | null; version: number }[]; fast: boolean; fastReason: string | null; tax: { type: WithheldTaxType | null; amount: number } | null }

const textOf = (event: Event, key: string): string | null => {
  const { data } = event;
  const value = data && typeof data === 'object' && !Array.isArray(data) ? data[key] : null;
  return typeof value === 'string' ? value : null;
};
const numberOf = (event: Event, key: string): number => Number((event.data as Record<string, unknown> | null)?.[key] ?? 0);
/** The withheld tax that a tax check or the payer of a fast track bill decided. */
const taxOf = (event: Event): HistoryEntry['tax'] =>
  event.kind === 'step_approved' && textOf(event, 'step') === 'tax' ? { type: textOf(event, 'tax_type') as WithheldTaxType | null, amount: numberOf(event, 'tax_amount') }
    : event.kind === 'tax_chosen' ? { type: textOf(event, 'withheld_type') as WithheldTaxType | null, amount: numberOf(event, 'withheld_amount') } : null;
/** The events that say what another event of the same moment says already, or that only the form needs. */
const QUIET = new Set(['created', 'file_unlinked', 'match_lines_recorded', 'approved', 'holders_changed']);

/** The history of a request, newest first. A file belongs to the send after it, so a new version stands on its own only until that send. */
export function historyOf({ events, files, documents }: Pick<PaymentRequestDetail, 'events' | 'files' | 'documents'>, versionOfFile: (file: PaymentRequestDetail['files'][number]) => number): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  let waiting: Event[] = [];
  let sent = false;
  const replacedBy = (event: Event) => {
    const file = files.find((f) => f.id === textOf(event, 'file_id'));
    return textOf(event, 'replaces_file_id') ? [{ name: textOf(event, 'name') ?? file?.name ?? '', document: documents.find((d) => file && d.file_ids.includes(file.id))?.name ?? null, version: file ? versionOfFile(file) : 2 }] : [];
  };
  for (const event of [...events].sort((a, b) => a.at.localeCompare(b.at))) {
    if (event.kind === 'file_added' || event.kind === 'file_replaced') { waiting.push(event); continue; }
    if (QUIET.has(event.kind)) continue;
    const isSend = event.kind === 'sent' || event.kind === 'sent_again';
    entries.push({ event, step: textOf(event, 'step') as PaymentRequestStep | null, again: isSend && sent, files: isSend && !sent ? waiting.length : 0, replaced: isSend && sent ? waiting.flatMap(replacedBy) : [], fast: isSend && textOf(event, 'handling') === 'fast_track', fastReason: textOf(event, 'handling_reason'), tax: taxOf(event) });
    if (isSend) { sent = true; waiting = []; }
  }
  for (const event of sent ? waiting : []) {
    const replaced = replacedBy(event);
    if (replaced.length > 0) entries.push({ event, step: null, again: false, files: 0, replaced, fast: false, fastReason: null, tax: null });
  }
  return entries.sort((a, b) => b.event.at.localeCompare(a.event.at));
}

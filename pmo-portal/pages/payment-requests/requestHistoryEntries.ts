import type { AccountingReferenceChange, PaymentRequestDetail, PaymentRequestStep, WithheldTaxType } from '@/src/lib/paymentRequests/contract';

type Event = PaymentRequestDetail['events'][number];
type StoredFile = PaymentRequestDetail['files'][number];
/** A newer version of a file, with the file that it replaced. */
export interface ReplacedFile { name: string; version: number; before: { file: StoredFile; version: number } | null }
/** One line of the history. `files` counts the files of a first send, and `replaced` names the documents with the newer versions that came before a send. */
export interface EventEntry { event: Event; step: PaymentRequestStep | null; again: boolean; files: number; replaced: ReplacedFile[]; fast: boolean; fastReason: string | null;
  /** The amount is null for a reader without the price right. */
  tax: { type: WithheldTaxType | null; amount: number | null } | null }
/** A change of an accounting reference is a line of its own. */
export type HistoryEntry = EventEntry | { change: AccountingReferenceChange };
/** The id and the time of a line. */
export const factOf = (entry: HistoryEntry): { id: string; at: string } => ('change' in entry ? entry.change : entry.event);

const textOf = (event: Event, key: string): string | null => {
  const { data } = event;
  const value = data && typeof data === 'object' && !Array.isArray(data) ? data[key] : null;
  return typeof value === 'string' ? value : null;
};
const numberOf = (event: Event, key: string): number | null => {
  const value = (event.data as Record<string, unknown> | null)?.[key] ?? null;
  return value === null ? null : Number(value);
};
/** The withheld tax that a tax check or the payer of a fast track bill decided. */
const taxOf = (event: Event): EventEntry['tax'] =>
  event.kind === 'step_approved' && textOf(event, 'step') === 'tax' ? { type: textOf(event, 'tax_type') as WithheldTaxType | null, amount: numberOf(event, 'tax_amount') }
    : event.kind === 'tax_chosen' ? { type: textOf(event, 'withheld_type') as WithheldTaxType | null, amount: numberOf(event, 'withheld_amount') } : null;
/** The events that say what another event of the same moment says already, or that only the form needs. */
const QUIET = new Set(['created', 'file_unlinked', 'match_lines_recorded', 'approved', 'holders_changed']);

/** The history of a request, newest first. A file belongs to the send after it, so a new version stands on its own only until that send. */
export function historyOf({ events, files, references, documents = [] }: Pick<PaymentRequestDetail, 'events' | 'files' | 'references'> & Partial<Pick<PaymentRequestDetail, 'documents'>>, versionOfFile: (file: StoredFile) => number): HistoryEntry[] {
  const entries: HistoryEntry[] = references.events.map((change) => ({ change }));
  let waiting: Event[] = [];
  let sent = false;
  // A document holds its newest file only, so an older version finds its document through the files that replaced it.
  const documentOf = (fileId: string | null): string | undefined => {
    const seen = new Set<string>();
    for (let id = fileId; id && !seen.has(id); id = files.find((f) => f.replaces_file_id === id)?.id ?? null) {
      const document = documents.find((d) => d.file_ids.includes(id!));
      if (document) return document.name;
      seen.add(id);
    }
    return undefined;
  };
  const replacedBy = (event: Event): ReplacedFile[] => {
    const file = files.find((f) => f.id === textOf(event, 'file_id'));
    const old = textOf(event, 'replaces_file_id');
    const before = files.find((f) => f.id === old);
    return old ? [{ name: documentOf(textOf(event, 'file_id')) ?? textOf(event, 'name') ?? file?.name ?? '', version: file ? versionOfFile(file) : 2, before: before ? { file: before, version: versionOfFile(before) } : null }] : [];
  };
  for (const event of [...events].sort((a, b) => a.at.localeCompare(b.at))) {
    if (event.kind === 'file_added' || event.kind === 'file_replaced') { waiting.push(event); continue; }
    if (QUIET.has(event.kind)) continue;
    const isSend = event.kind === 'sent' || event.kind === 'sent_again';
    entries.push({ event, step: textOf(event, 'step') as PaymentRequestStep | null, again: isSend && sent, files: isSend && !sent ? waiting.length : 0, replaced: isSend ? waiting.flatMap(replacedBy) : [], fast: isSend && textOf(event, 'handling') === 'fast_track', fastReason: textOf(event, 'handling_reason'), tax: taxOf(event) });
    if (isSend) { sent = true; waiting = []; }
  }
  for (const event of sent ? waiting : []) {
    const replaced = replacedBy(event);
    if (replaced.length > 0) entries.push({ event, step: null, again: false, files: 0, replaced, fast: false, fastReason: null, tax: null });
  }
  return entries.sort((a, b) => factOf(b).at.localeCompare(factOf(a).at));
}

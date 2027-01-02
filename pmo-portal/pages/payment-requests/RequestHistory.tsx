import type React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { formatDay, formatInstantTime } from '@/src/lib/format';
import { versionOf } from './documentFiles';
import { exactMoney } from './steps/stepModel';
import { historyOf, type HistoryEntry } from './requestHistoryEntries';

export interface RequestHistoryProps {
  detail: PaymentRequestDetail;
}

function sentence({ event, step, again, fast, replaced }: HistoryEntry, t: TFunction): string {
  const name = event.actor_name ?? 'PMO';
  switch (event.kind) {
    case 'sent': case 'sent_again': return again || event.kind === 'sent_again' ? t('history.sentAgain', '{{name}} sent it again', { name }) : fast ? t('history.sentFast', '{{name}} sent it on the fast track', { name }) : t('history.sent', '{{name}} sent the request', { name });
    case 'file_added': case 'file_replaced': return t('history.replaced', '{{name}} replaced a file: {{file}}, version {{version}}', { name, file: replaced[0]?.name, version: replaced[0]?.version });
    case 'step_approved':
      return step === 'project' ? t('history.approvedProject', '{{name}} approved it for the project', { name }) : step === 'documents' ? t('history.approvedDocuments', '{{name}}: documents complete', { name })
        : step === 'tax' ? t('history.approvedTax', '{{name}}: tax checked', { name }) : step === 'fast_track' ? t('history.approvedFast', '{{name}} approved it on the fast track', { name })
          : t('history.approvedFinance', '{{name}} approved it and created the invoice', { name });
    case 'step_returned': return t('history.returned', '{{name}} returned it', { name });
    case 'step_skipped': return t('history.skipped', 'Project approval skipped: what was received covers the amount');
    case 'bill_created': return t('history.billCreated', 'PMO created the supplier invoice');
    case 'bill_linked': return t('history.billLinked', 'The supplier invoice of the connected system was linked');
    case 'rejected': return t('history.rejected', '{{name}} rejected it', { name });
    case 'cancelled': return event.actor_id ? t('history.cancelled', '{{name}} cancelled the request', { name }) : t('history.cancelledBySystem', 'Cancelled with its purchase');
    case 'taken_over': return t('history.takenOver', '{{name}} took over the request', { name });
    case 'order_linked': return t('history.orderLinked', '{{name}} linked it to an order', { name });
    case 'route_changed': return t('history.routeChanged', '{{name}} changed the handling', { name });
    case 'tax_chosen': return t('history.taxChosen', '{{name}} chose the withheld tax', { name });
    case 'direct_bill_recorded': return t('history.directBill', '{{name}} recorded the supplier invoice without this request', { name });
    case 'paid': return t('history.paid', '{{name}} recorded the payment', { name });
    case 'imported': return t('history.imported', '{{name}} imported it', { name });
    default: return t('history.other', '{{name}} changed the request', { name });
  }
}

/** The events of one request, newest first. */
export const RequestHistory: React.FC<RequestHistoryProps> = ({ detail }) => {
  const { t } = useTranslation('paymentRequests');
  const entries = historyOf(detail, (file) => versionOf(file, detail.files));
  if (entries.length === 0) return <p className="px-[var(--space-content-inset)] pb-4 text-sm text-muted-foreground">{t('history.empty', 'Nothing has happened yet.')}</p>;
  return (
    <ol className="divide-y divide-border" aria-label={t('term.history', 'History')}>
      {entries.map((entry) => (
        <li key={entry.event.id} className="px-[var(--space-content-inset)] py-3 text-sm first:pt-0">
          <time dateTime={entry.event.at} className="text-control text-muted-foreground">{formatDay(entry.event.at)} {formatInstantTime(entry.event.at)}</time>
          <p className="font-medium text-foreground">{sentence(entry, t)}</p>
          {entry.files > 0 && <p className="text-foreground">{t('history.files', { count: entry.files, defaultValue_one: '{{count}} document', defaultValue_other: '{{count}} documents' })}</p>}
          {(entry.event.kind === 'sent' || entry.event.kind === 'sent_again') && entry.replaced.map((r) => <p key={r.name} className="break-words text-foreground">{t('history.newVersion', '{{document}} replaced with version {{version}}', { document: r.document ?? r.name, version: r.version })}</p>)}
          {entry.tax && <p className="text-foreground">{entry.tax.type ? `${t(`taxType.${entry.tax.type}`, entry.tax.type)}, ${exactMoney(entry.tax.amount, detail.request.currency)}` : t('history.noTax', 'No withheld tax')}</p>}
          {/* While the check waits, the notice above the amounts quotes the reason. */}
          {entry.fast && entry.fastReason && detail.request.status !== 'waiting' && <p className="break-words text-foreground">“{entry.fastReason}”</p>}
          {entry.event.comment && <p className="break-words text-foreground">“{entry.event.comment}”</p>}
        </li>
      ))}
    </ol>
  );
};

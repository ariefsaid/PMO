/** The parts that the three states of a payment list, the picker and the Payables action share. */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { LockIcon } from 'lucide-react';
import { Figure } from '@/src/components/blocks/figures';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { StatusNotice, type StatusNoticeProps } from '@/src/components/blocks/StatusNotice';
import { cn } from '@/src/components/shadcn/cn';
import { Dialog, DialogContent, DialogTitle } from '@/src/components/shadcn/dialog';
import { TableHead, TableHeader, TableRow } from '@/src/components/shadcn/table';
import { formatTableMoney } from '@/src/lib/format';
import type { PayableFacts, PaymentListLine } from '@/src/lib/paymentRequests/contract';
import type { GroupSum, MoneySum } from './listModel';
import { heldSibling } from './listModel';
import { useLineAge, useLineParty, type LineFlags } from './lineFacts';

export const HoldBadge: React.FC<{ hold: PayableFacts['hold'] }> = ({ hold }) => {
  const { t } = useTranslation('paymentLists');
  if (!hold) return null;
  return hold === 'held' ? <StatusBadge tone="warning">{t('held')}</StatusBadge> : <StatusBadge tone="info" icon={<LockIcon aria-hidden />}>{t('blocked')}</StatusBadge>;
};

/** The marks of a line: urgent, on hold, blocked, fast track. Each has a word and an icon. */
export const LineMarks: React.FC<{ line: PaymentListLine; flags: LineFlags }> = ({ line, flags }) => {
  const { t } = useTranslation('paymentLists');
  return <>{flags.urgent && <StatusBadge tone="warning">{t('urgent')}</StatusBadge>}<HoldBadge hold={line.hold} />{flags.fast && <StatusBadge tone="warning">{t('fastTrack')}</StatusBadge>}</>;
};

/** Why a line has a mark: the held bill of its purchase, or a tax that nobody confirmed yet. */
export const LineNotes: React.FC<{ line: PaymentListLine; lines: readonly PaymentListLine[]; flags: LineFlags }> = ({ line, lines, flags }) => {
  const { t } = useTranslation('paymentLists');
  const held = line.hold === 'sibling_held' ? heldSibling(line, lines) : undefined;
  const notes = [
    line.hold === 'sibling_held' && (held ? t('blockedBy', { bill: held.invoice_number ?? held.title }) : t('blockedByOther')),
    flags.estimated && t('estimated'),
  ].filter(Boolean);
  return <>{notes.map((note) => <span key={String(note)} className="block text-muted-foreground">{note}</span>)}</>;
};

export const LineComment: React.FC<{ comment: string }> = ({ comment }) => (comment ? (
  <span className="mt-0.5 flex items-start gap-1.5"><Icon name="message" aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{comment}</span></span>
) : null);

/** The bill cell: title and marks, then the supplier and the number, then the notes. */
export const BillCell: React.FC<{ line: PaymentListLine; lines: readonly PaymentListLine[]; flags: LineFlags; comment?: string }> = ({ line, lines, flags, comment = '' }) => {
  const party = useLineParty(lines);
  return (
    <div className="min-w-0 text-control">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1"><span className="min-w-0 break-words font-medium">{line.title}</span><LineMarks line={line} flags={flags} /></span>
      <span className="block break-words text-muted-foreground">{party(line)}</span>
      <LineNotes line={line} lines={lines} flags={flags} />
      <LineComment comment={comment} />
    </div>
  );
};

/** The same facts on a phone card: the amount sits beside the title, the marks get their own line. */
export const BillCardFacts: React.FC<{ line: PaymentListLine; lines: readonly PaymentListLine[]; flags: LineFlags; amount: number; comment?: string }> = ({ line, lines, flags, amount, comment = '' }) => {
  const age = useLineAge();
  const marked = line.hold || flags.urgent || flags.fast;
  return (
    <div className="grid min-w-0 gap-1.5 text-control">
      <div className="flex items-start justify-between gap-3 font-medium"><span className="min-w-0 break-words">{line.title}</span><span className="shrink-0 tabular-nums">{formatTableMoney(amount, line.currency)}</span></div>
      <span className="text-muted-foreground">{[line.payee_name, age(line)].filter(Boolean).join(' · ')}</span>
      <ProjectName line={line} muted />
      {marked && <span className="flex flex-wrap gap-2"><LineMarks line={line} flags={flags} /></span>}
      <LineNotes line={line} lines={lines} flags={flags} />
      <LineComment comment={comment} />
    </div>
  );
};

export const ProjectName: React.FC<{ line: PayableFacts; muted?: boolean }> = ({ line, muted = false }) => {
  const { t } = useTranslation('paymentLists');
  return <span className={cn('min-w-0 break-words', muted && 'text-muted-foreground')}>{line.project_name ?? t('noProject')}</span>;
};

/** A figure with what it counts. Every other currency gets its own line: currencies are never added together. */
export const FigureCell: React.FC<{ label: string; sums: MoneySum[]; currency: string; of?: number; testId: string; className?: string }> = ({ label, sums, currency, of, testId, className }) => {
  const { t } = useTranslation('paymentLists');
  const [main = { currency, amount: 0, count: 0 }, ...others] = sums;
  return (
    <div data-testid={testId} className={cn('min-w-0 px-4 py-3 text-control', className)}>
      <p className="text-muted-foreground">{label}</p>
      <p><Figure tier="tile">{formatTableMoney(main.amount, main.currency)}</Figure></p>
      <p className="text-muted-foreground">{of === undefined ? t('bills', { count: main.count }) : t('billsOf', { n: main.count, count: of })}</p>
      {others.map((sum) => <p key={sum.currency}>{`+ ${formatTableMoney(sum.amount, sum.currency, { code: true })}`}<span className="text-muted-foreground">{` · ${t('bills', { count: sum.count })}`}</span></p>)}
    </div>
  );
};

/** One bar for each project or channel. The amount beside the bar is what counts, so a screen reader skips the bar. */
export const BarRows: React.FC<{ label: string; groups: GroupSum[]; empty: string; className?: string }> = ({ label, groups, empty, className }) => (
  <section aria-label={label} className={cn('min-w-0 px-4 py-3 text-control', className)}>
    <p className="text-muted-foreground">{label}</p>
    <ul className="mt-1">
      {groups.map((group) => (
        <li key={group.key} className="grid min-h-7 grid-cols-[minmax(0,150px)_minmax(24px,1fr)_minmax(116px,auto)] items-center gap-3 max-sm:grid-cols-[minmax(0,1fr)_auto]">
          <span className="min-w-0 break-words">{group.name ?? empty}</span>
          <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-hl-bar-track max-sm:hidden"><span className="block h-full rounded-full bg-primary" style={{ width: `${group.share}%` }} /></span>
          <span className="text-right font-medium tabular-nums">{formatTableMoney(group.amount, group.currency)}</span>
        </li>
      ))}
    </ul>
  </section>
);

/** The head of a list table. `null` is a column whose name only a screen reader hears. */
export const LineHead: React.FC<{ columns: { key: string; label: string; width?: number; hidden?: boolean; end?: boolean; className?: string }[] }> = ({ columns }) => (
  <TableHeader className="bg-muted/40">
    <TableRow className="hover:bg-transparent">
      {columns.map((column) => (
        <TableHead key={column.key} scope="col" style={column.width ? { width: column.width } : undefined} className={cn('px-2 font-normal text-muted-foreground first:pl-4 last:pr-4', column.end && 'text-right', column.className)}>
          {column.hidden ? <span className="sr-only">{column.label}</span> : column.label}
        </TableHead>
      ))}
    </TableRow>
  </TableHeader>
);
/** The cells of a list row: 14 px text on the card's own inset. */
export const LINE_CELL = 'px-2 py-1.5 text-control whitespace-normal first:pl-4 last:pr-4';
/** The list tables keep their column widths and scroll inside the card on a narrow screen. */
export const LINE_TABLE = 'table-fixed min-w-[900px]';

/** A notice with an icon, a headline and its sentence, as every list state draws it. */
export const ListNotice: React.FC<{ tone: StatusNoticeProps['tone']; icon: IconName; title: string; children?: React.ReactNode; className?: string }> = ({ tone, icon, title, children, className }) => (
  <StatusNotice tone={tone} layout="row" foreground density="inset" role={tone === 'plain' ? 'status' : 'alert'} className={className}>
    <Icon name={icon} aria-hidden className={cn('mt-0.5 size-4 shrink-0', tone === 'error' ? 'text-destructive' : 'text-muted-foreground')} />
    <div className="min-w-0"><p className="font-semibold">{title}</p>{children}</div>
  </StatusNotice>
);

/** A small window in the middle of the screen: a title, its content and the buttons at the end. */
export const ListDialog: React.FC<{ title: React.ReactNode; onClose: () => void; busy?: boolean; footer: React.ReactNode; wide?: boolean; /** The content says the title itself, so only a screen reader hears it. */ titleHidden?: boolean; children?: React.ReactNode }> = ({ title, onClose, busy = false, footer, wide = false, titleHidden = false, children }) => (
  <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
    <DialogContent showCloseButton={false} className={cn('max-h-[calc(100dvh-2rem)] gap-4 p-6 text-control max-sm:p-4', titleHidden ? 'grid-rows-[minmax(0,1fr)_auto]' : 'grid-rows-[auto_minmax(0,1fr)_auto]', wide ? 'sm:max-w-[620px]' : 'sm:max-w-[562px]')}>
      <DialogTitle className={titleHidden ? 'sr-only' : 'leading-6 font-semibold'}>{title}</DialogTitle>
      <div className="-mx-6 -my-1 grid min-h-0 content-start gap-4 overflow-y-auto px-6 py-1 max-sm:-mx-4 max-sm:px-4">{children}</div>
      <div className="flex flex-wrap justify-end gap-2 max-sm:[&>*]:min-h-11 max-sm:[&>*]:flex-1">{footer}</div>
    </DialogContent>
  </Dialog>
);

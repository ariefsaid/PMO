import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { NumberField, TextField } from '@/src/components/blocks/fields';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { focusAfterRow } from '@/src/components/blocks/form/inlineRow';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/src/components/shadcn/table';
import { useBudgetPasteRows, type BudgetPasteRowResult } from '@/src/hooks/useBudgetPasteRows';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { parsePasteAmount, type PasteBudgetCategory } from '@/src/lib/budget/pasteRows';
import { formatCurrency, formatCurrencyCents, parseTypedMoneyAtScale } from '@/src/lib/format';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { Constants } from '@/src/lib/supabase/database.types';

const CATEGORIES = Constants.public.Enums.budget_category;

export interface BudgetStarter {
  projectId: string;
  /** The draft that the rows are saved to. */
  targetId: string;
  /** The version in view; a mismatch with `targetId` blocks saving. */
  selectedId: string | null;
  isDraft: boolean;
  canCreate: boolean;
  canEdit: boolean;
  /** A new value drops what was typed. */
  generation: number;
  /** True while a row holds something the person typed and that is not saved. */
  onInputChange: (hasInput: boolean) => void;
}

interface BudgetStarterRowsProps extends Omit<BudgetStarter, 'generation'> {
  /** The draft has no line and takes whole-project lines: every category is offered. */
  offered: boolean;
  /** The row of "+ Add line item" is open: rows that nobody touched make way for it. */
  adding: boolean;
  lineCount: number;
  /** The sum of the lines that are already saved. */
  savedTotal: number;
  currency: string;
  /** "+ Add line item", between the total and Save. */
  children?: React.ReactNode;
}

interface StarterRow {
  amount: string;
  description: string;
  /** The save's answer for this row. An edit clears it. */
  result?: BudgetPasteRowResult;
}
const EMPTY: StarterRow = { amount: '', description: '' };
const isSaved = (row: StarterRow) => row.result?.status === 'created';
const hasInput = (row: StarterRow) => !isSaved(row) && (row.amount.trim() !== '' || row.description.trim() !== '');
/** An unconfirmed row may be in the budget already, so it is sent again only after the person edits it. */
const isReady = (row: StarterRow) => row.amount.trim() !== '' && !isSaved(row) && row.result?.status !== 'uncertain';

/**
 * A new draft starts with one row for each budget category (#2426). The rows are a form and not budget lines: the
 * person types every amount, and a row without an amount is never sent.
 */
const BudgetStarterRows: React.FC<BudgetStarterRowsProps> = ({
  projectId, targetId, selectedId, isDraft, canCreate, canEdit, onInputChange, offered, adding, lineCount, savedTotal, currency, children,
}) => {
  const { t } = useTranslation('finance');
  const desktop = useIsDesktop(640);
  const rootRef = useRef<HTMLDivElement>(null);
  const paste = useBudgetPasteRows({ projectId, targetId, selectedId, isDraft, canCreate, canEdit });
  const [values, setValues] = useState<Partial<Record<PasteBudgetCategory, StarterRow>>>({});
  const [checked, setChecked] = useState(false);

  const rows = CATEGORIES.map((category) => ({ category, label: budgetCategoryLabel(category, t), ...(values[category] ?? EMPTY) }));
  const anyInput = rows.some(hasInput);
  useEffect(() => { onInputChange(anyInput); }, [anyInput, onInputChange]);
  useEffect(() => () => onInputChange(false), [onInputChange]);
  // A saved row shows its amount only until the budget is read again and lists it as a line.
  const savedAreListed = lineCount > 0 && rows.some(isSaved);
  useEffect(() => {
    if (savedAreListed) setValues((current) => Object.fromEntries(Object.entries(current).filter(([, row]) => !isSaved(row))));
  }, [savedAreListed]);

  const shown = offered && (anyInput || !adding) ? rows : rows.filter(hasInput);
  if (shown.length === 0) return <>{children}</>;

  const edit = (category: PasteBudgetCategory, patch: Partial<StarterRow>) =>
    setValues((current) => ({ ...current, [category]: { ...EMPTY, ...current[category], ...patch, result: undefined } }));

  /** The exact amount as the database takes it, or what is wrong with the row. */
  const read = (row: StarterRow): { amount: string } | { error: string } | null => {
    if (row.amount.trim() === '') {
      return row.description.trim() === '' ? null : { error: t('projectDetail.budget.starter.amountNeeded', 'Enter an amount, or clear the description.') };
    }
    const typed = parseTypedMoneyAtScale(row.amount, 2);
    if (typed !== null && typed <= 0) return { error: t('financeCopy.amountMustBeGreaterThanZero', 'Amount must be greater than 0') };
    const amount = typed === null ? null : parsePasteAmount(String(typed));
    return amount === null
      ? { error: t('budgetPaste.rowError.invalid-amount', 'Amount is not a valid positive number with at most 2 decimals.') }
      : { amount };
  };
  const ready = rows.filter(isReady);
  const total = savedTotal + shown.reduce((sum, row) => {
    const value = read(row);
    return sum + (value && 'amount' in value ? Number(value.amount) : 0);
  }, 0);

  const save = async () => {
    if (paste.isSaving) return;
    setChecked(true);
    const inputs = ready.map((row) => ({ row, value: read(row) }));
    if (rows.some((row) => { const value = !isSaved(row) && row.result?.status !== 'uncertain' ? read(row) : null; return value !== null && 'error' in value; })) {
      focusFirstInvalid(rootRef.current ?? undefined);
      return;
    }
    paste.acknowledgeAndStartNewSession();
    const receipt = await paste.save(inputs.map(({ row, value }) => ({
      rowNumber: CATEGORIES.indexOf(row.category) + 1,
      category: row.category,
      description: row.description.trim() || null,
      amount: value && 'amount' in value ? value.amount : '',
    })));
    if (!receipt) return;
    setChecked(false);
    setValues((current) => {
      const next = { ...current };
      for (const result of receipt.results) next[result.category] = { ...EMPTY, ...next[result.category], result };
      return next;
    });
    if (receipt.results.some((result) => result.status !== 'created')) focusFirstInvalid(rootRef.current ?? undefined);
    else focusAfterRow(() => document.querySelector<HTMLElement>('[data-testid="budget-draft-editor"] [data-add-line]'));
  };

  const amountCell = (row: (typeof rows)[number]) => {
    if (isSaved(row)) {
      return <span className="flex flex-col items-end"><span className="font-medium tabular-nums">{formatCurrency(Number(row.result!.amount), currency)}</span><span className="text-sm text-muted-foreground">{t('budgetPaste.result.created', 'Saved')}</span></span>;
    }
    const value = checked ? read(row) : null;
    const error = row.result?.status === 'failed'
      ? t('budgetPaste.result.failed', 'Not saved: {{reason}}', { reason: row.result.error?.headline ?? '' })
      : value && 'error' in value ? value.error : undefined;
    const note = row.result?.status === 'uncertain' ? t('budgetPaste.result.uncertain', 'Not confirmed. Check the budget lines before pasting this row again.')
      : row.result?.status === 'unsubmitted' ? t('budgetPaste.result.unsubmitted', 'Not submitted') : undefined;
    return (
      <NumberField
        label={t('projectDetail.budget.starter.amountFor', 'Amount, {{category}}', { category: row.label })}
        hideLabel
        localeAware
        placeholder={t('financeCopy.amount', 'Amount')}
        value={row.amount}
        disabled={paste.isSaving}
        onChange={(amount) => edit(row.category, { amount })}
        error={error}
        helper={note}
      />
    );
  };
  const descriptionField = (row: (typeof rows)[number]) => isSaved(row)
    ? <span className="text-muted-foreground">{row.description || '—'}</span>
    : (
      <TextField
        label={t('projectDetail.budget.starter.descriptionFor', 'Description, {{category}}', { category: row.label })}
        hideLabel
        placeholder={t('financeCopy.description', 'Description')}
        value={row.description}
        disabled={paste.isSaving}
        onChange={(description) => edit(row.category, { description })}
      />
    );

  const listName = t('projectDetail.budget.starter.rows', 'Budget categories');
  const totalLabel = t('financeCopy.total', 'Total');
  const totalText = <span data-testid="budget-edit-total" className="font-bold tabular-nums">{formatCurrencyCents(total, currency)}</span>;

  return (
    <div ref={rootRef} className="flex min-w-0 flex-col gap-3" data-testid="budget-starter-rows">
      <p className="text-sm text-muted-foreground">{t('projectDetail.budget.starter.hint', 'Enter an amount for each category you need. Categories without an amount are not saved.')}</p>
      {desktop ? (
        <Table aria-label={listName} className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="w-52">{t('financeCopy.category', 'Category')}</TableHead>
              <TableHead>{t('financeCopy.description', 'Description')}</TableHead>
              <TableHead className="w-56 text-right">{t('financeCopy.amount', 'Amount')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => (
              <TableRow key={row.category}>
                <TableCell className="whitespace-normal font-medium">{row.label}</TableCell>
                <TableCell>{descriptionField(row)}</TableCell>
                <TableCell className="whitespace-normal text-right">{amountCell(row)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={2}>{totalLabel}</TableCell>
              <TableCell className="text-right">{totalText}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      ) : (
        <div className="min-w-0 border-y border-border">
          <ul aria-label={listName} className="flex flex-col divide-y divide-border">
            {shown.map((row) => (
              <li key={row.category} className="flex flex-col gap-2 py-2">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <span className="flex min-h-11 min-w-0 flex-1 items-center break-words text-sm font-medium">{row.label}</span>
                  <div className="w-40 shrink-0">{amountCell(row)}</div>
                </div>
                {(hasInput(row) || (isSaved(row) && row.description)) && descriptionField(row)}
              </li>
            ))}
          </ul>
          <p className="flex items-center justify-between gap-3 border-t border-border py-3 text-sm"><span className="font-medium">{totalLabel}</span>{totalText}</p>
        </div>
      )}
      {paste.validationError && <p role="alert" className="text-sm text-destructive-text">{paste.validationError}</p>}
      {paste.refreshError && <p role="alert" className="text-sm text-destructive-text">{paste.refreshError}</p>}
      <div>{children}</div>
      <div>
        <Button variant="primary" onClick={() => void save()} disabled={ready.length === 0 || paste.isSaving} loading={paste.isSaving}>
          {paste.isSaving ? t('budgetPaste.result.pending', 'Saving…')
            : ready.length === 0 ? t('projectDetail.budget.starter.saveNone', 'Save lines')
              : t('projectDetail.budget.starter.save', { count: ready.length, defaultValue_one: 'Save {{count}} line', defaultValue_other: 'Save {{count}} lines' })}
        </Button>
      </div>
    </div>
  );
};

export default BudgetStarterRows;

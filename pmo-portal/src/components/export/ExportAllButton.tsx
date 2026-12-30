/**
 * ExportAllButton — the Export affordance for SERVER-PAGED directories (#1989). The page holds
 * ONE server page of rows, but Export must keep delivering EVERY row matching the current
 * filter/search (the pre-paging ExportButton contract: `rows` was the full filtered set). So the
 * page hands this button a FETCHER; the full matching set is read at click time and handed to
 * the same XLSX writer the plain ExportButton uses. Never writes a partial set: a failed fetch
 * exports nothing.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useExport } from './useExport';

import { type Column } from '@/src/components/templates/table';
export interface ExportAllButtonProps<Row> {
  /** Reads EVERY row matching the page's current filter/search (the repository full-set read). */
  fetchRows: () => Promise<Row[]>;
  /** The DataTable column definitions (may include `exportValue`). */
  columns: Column<Row>[];
  /** Whether the matching set is non-empty (the page's server total > 0). */
  hasRows: boolean;
  /** Entity label used for the sheet name + filename (<Entity>_<date>.xlsx). */
  entity: string;
  /** Optional extra disabling (e.g. permission). */
  disabled?: boolean;
  /** Optional extra class forwarded to the Button. */
  className?: string;
  /** The button's look. The default is the quiet outline; a screen whose one filled action is the export passes `primary`. */
  variant?: 'outline' | 'primary';
  /** The button's words in place of "Export", for example "Export 214 rows". */
  label?: React.ReactNode;
  /** Draw the icon only. The label stays as the spoken name of the button. */
  iconOnly?: boolean;
  /** The words while the rows are being read. */
  busyLabel?: React.ReactNode;
  /** The message of a failed export, in place of the generic one. It gets the thrown value. */
  describeError?: (error: unknown) => string;
  /** Announced to a screen reader when the file is written. */
  doneMessage?: string;
  /**
   * A screen that draws the failure itself (a boxed alert in its own frame) takes it here, with the way to try again.
   * `null` clears it when a new export starts. The button then draws no alert of its own.
   */
  onFailure?: (failure: { message: string; retry: () => void } | null) => void;
}

export function ExportAllButton<Row>({
  fetchRows,
  columns,
  hasRows,
  entity,
  disabled,
  className,
  variant = 'outline',
  label,
  iconOnly = false,
  busyLabel,
  describeError,
  doneMessage,
  onFailure,
}: ExportAllButtonProps<Row>) {
  const { t } = useTranslation();
  const { exportXlsx, busy } = useExport();
  const [fetching, setFetching] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);
  // The words of the click. A count that changes while the rows are being read (another page, another filter) must not change them.
  const [clicked, setClicked] = React.useState<{ busy: React.ReactNode; done: string | undefined } | null>(null);
  const handleExport = async () => {
    setError(null);
    setDone(false);
    setClicked({ busy: busyLabel, done: doneMessage });
    onFailure?.(null);
    setFetching(true);
    try {
      const rows = await fetchRows();
      // An empty full read (rows deleted since the page loaded) still writes a header-only
      // sheet — the same outcome the plain ExportButton had for a filtered-to-zero list.
      // `false` says the workbook was not written (the writer has told the person); anything else is a written file.
      const written = await exportXlsx(rows, columns, entity);
      setDone(written !== false);
    } catch (thrown) {
      // Never the thrown text: the reader gets the outcome and the way back, beside the button. A screen that
      // knows more (how many rows were read) says it through `describeError`, in its own words.
      const message = describeError ? describeError(thrown) : t('export.failed', 'Could not complete the export. Try again.');
      if (onFailure) onFailure({ message, retry: () => void handleExport() });
      else setError(message);
    } finally {
      setFetching(false);
    }
  };
  return (
    <div className="inline-flex flex-col items-start gap-1">
      <Button
        variant={variant}
        disabled={disabled || busy || fetching || !hasRows}
        loading={busy || fetching}
        onClick={() => void handleExport()}
        className={className}
        {...(iconOnly ? { iconOnly: true, 'aria-label': String((busy || fetching ? (clicked?.busy ?? busyLabel) ?? label : label) ?? t('projects.export', 'Export')) } : {})}
      >
        <Icon name="export" />
        {!iconOnly && (busy || fetching ? (clicked?.busy ?? busyLabel) ?? label ?? t('projects.export', 'Export') : label ?? t('projects.export', 'Export'))}
      </Button>
      {error && <p role="alert" className="text-control text-destructive-text">{error}</p>}
      {done && (clicked?.done ?? doneMessage) && <p role="status" className="sr-only">{clicked?.done ?? doneMessage}</p>}
    </div>
  );
}

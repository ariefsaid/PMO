import type React from 'react';

/**
 * Keyboard rules for an add or edit row that is not its own form (#2081). Each part of the row carries
 * `data-line-row="<row>"`, because one row can spread over many table cells. Put the handler on the element around the rows.
 *
 * Enter in a text field saves the row and Esc cancels it. Enter never submits a page form around the row.
 * While `busy`, both keys do nothing, so a row is never saved twice.
 * `pickerSaves`: for a row whose only field is a picker. Enter on that picker saves while its list is closed; Space and the arrow keys still open the list.
 */
export function handleInlineRowKeys(
  event: React.KeyboardEvent<HTMLElement>,
  { busy, onSave, onCancel, pickerSaves = false }: { pickerSaves?: boolean; busy?: (row: string) => boolean; onSave: (row: string) => void; onCancel: (row: string) => void },
): void {
  if (event.key !== 'Enter' && event.key !== 'Escape') return;
  // A pop-up list or dialog opened from the row is outside it in the page, so its own Enter and Esc stay with it.
  const target = event.target as HTMLElement;
  const row = target.closest<HTMLElement>('[data-line-row]')?.dataset.lineRow;
  if (!row || event.nativeEvent.isComposing) return;
  // A button, a select or an open list keeps its own Enter.
  const closedPicker = pickerSaves && target.getAttribute('role') === 'combobox' && target.getAttribute('aria-expanded') !== 'true';
  if (event.key === 'Enter' && target.tagName !== 'INPUT' && !closedPicker) return;
  event.preventDefault();
  // The same Esc must not also close a dialog that this cancel opens.
  if (event.key === 'Escape') event.stopPropagation();
  if (busy?.(row) || event.repeat) return;
  if (event.key === 'Enter') onSave(row);
  else onCancel(row);
}

/** Moves focus to the first wrong field of one row, after the render that shows its message. Another row can hold its own error. */
export function focusWrongInRow(root: () => ParentNode | null, row: string): void {
  window.setTimeout(() => {
    root()?.querySelector<HTMLElement>(`[data-line-row="${row}"] [aria-invalid="true"]`)?.focus();
  }, 0);
}

/** Gives focus a place to go when the focused field left the page with its row. Focus that is still somewhere is left alone. */
export function focusAfterRow(find: () => HTMLElement | null | undefined): void {
  window.setTimeout(() => {
    if (document.activeElement === document.body) find()?.focus();
  }, 0);
}

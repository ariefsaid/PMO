/**
 * A click on any cell opens the row, but only its open control can hold the focus. Focus it first, so the
 * details panel returns the focus to this row when it closes (#3887).
 */
export function focusRowOpener(row: Element): void {
  if (row.contains(document.activeElement)) return;
  row.querySelector<HTMLElement>('[data-row-open]')?.focus({ preventScroll: true });
}

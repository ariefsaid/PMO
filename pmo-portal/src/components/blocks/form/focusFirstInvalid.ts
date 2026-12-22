/**
 * After a press that found a wrong value, move focus to the first field marked invalid so the message beside it
 * is read and the person can fix it. Runs after the render that shows the error. Fields mark themselves with
 * aria-invalid (FieldShell). Returns nothing: no field, no move.
 */
export function focusFirstInvalid(root: ParentNode = document): void {
  window.setTimeout(() => {
    const field = root.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!field) { window.scrollTo?.({ top: 0 }); return; }
    field.focus();
    field.scrollIntoView?.({ block: 'center' });
  }, 0);
}

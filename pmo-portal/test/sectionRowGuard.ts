/** Check each rendered page independently; dialogs have their own navigation context. */
export function duplicateSectionPage(root: ParentNode): HTMLElement | null {
  const pages = root instanceof HTMLElement && root.matches('main') ? [root] : Array.from(root.querySelectorAll<HTMLElement>('main'));
  return pages.find((page) => Array.from(page.querySelectorAll<HTMLElement>('[data-tab-kind="section"]')).filter((row) =>
    !row.closest('[role="dialog"], [role="alertdialog"], [hidden], [aria-hidden="true"]')
  ).length > 1) ?? null;
}

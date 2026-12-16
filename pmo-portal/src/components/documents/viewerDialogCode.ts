type ViewerDialog = typeof import('./DocumentViewer').DocumentViewer;

let dialog: ViewerDialog | null = null;
let dialogLoad: Promise<ViewerDialog> | null = null;

/** The viewer dialog once its code has loaded, else null. */
export const loadedDocumentViewer = (): ViewerDialog | null => dialog;

/**
 * The viewer dialog and Base UI's dialog code load on the first preview, not with the shell (#3534).
 * One import for every caller; a failed import is not kept, so Retry asks again.
 */
export function loadDocumentViewer(): Promise<ViewerDialog> {
  dialogLoad ??= import('./DocumentViewer').then(
    (module) => (dialog = module.DocumentViewer),
    (reason: unknown) => { dialogLoad = null; throw reason; },
  );
  return dialogLoad;
}

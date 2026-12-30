/** The menu button of a record header, by its name: the opener of a decision that was picked from that menu. */
export const recordMenuOpener = (label: string) => document.querySelector<HTMLElement>(`[data-testid="record-header"] [aria-haspopup][aria-label="${CSS.escape(label)}"]`);

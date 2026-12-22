import type { Page } from '@playwright/test';

/**
 * Four layout rules measured with bounding boxes (#3551, the owner's "untidy" screenshots).
 * Each function returns what it measured and the violations; the sweep asserts the violation list is empty.
 * The functions are plain page.evaluate readers: the sweep and a one-off script can both call them.
 */
export interface Violation { rule: string; where: string; detail: string }
export interface UntidyReport { measured: Record<string, unknown>; violations: Violation[] }

/** Rule 1: a figures band never leaves an empty cell. Tracks x rows equals the cell count. */
export async function measureFigureBands(page: Page): Promise<UntidyReport> {
  return page.evaluate(() => {
    const violations: { rule: string; where: string; detail: string }[] = [];
    const bands: unknown[] = [];
    const leaves = (el: Element): Element[] => [...el.children].flatMap((c) => {
      const s = getComputedStyle(c);
      if (s.display === 'none') return [];
      return s.display === 'contents' ? leaves(c) : [c];
    });
    const grids = [...document.querySelectorAll('[data-figure-band], [data-testid="list-page-figure-cards"], [data-figure-band-frame], [data-testid="stat-tiles"]')]
      .filter((g) => { const s = getComputedStyle(g); return s.display === 'grid' && g.getBoundingClientRect().width > 0; });
    for (const g of grids) {
      const cells = leaves(g).filter((c) => c.getBoundingClientRect().width > 0);
      if (cells.length < 2) continue;
      const tracks = getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length;
      const rows = new Set(cells.map((c) => Math.round(c.getBoundingClientRect().top))).size;
      const span = (c: Element) => { const m = /span (\d+)/.exec(getComputedStyle(c).gridColumnEnd); return m ? Number(m[1]) : 1; };
      const occupied = cells.reduce((sum, c) => sum + span(c), 0);
      const empty = tracks * rows - occupied;
      const where = g.getAttribute('data-testid') ?? g.tagName.toLowerCase();
      bands.push({ where, cells: cells.length, tracks, rows, empty });
      if (empty > 0) violations.push({ rule: 'figure-band-empty-cell', where, detail: `${cells.length} cells in ${tracks} columns x ${rows} rows leaves ${empty} empty` });
    }
    return { measured: { bands }, violations };
  });
}

/** Rule 2: text blocks directly in a list card start on the card's content left edge (the heading's left). */
export async function measureCardTextEdges(page: Page): Promise<UntidyReport> {
  return page.evaluate(() => {
    const violations: { rule: string; where: string; detail: string }[] = [];
    const cards: unknown[] = [];
    const textLeft = (el: Element) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.textContent?.trim()) continue;
        const r = document.createRange(); r.selectNodeContents(n);
        const b = r.getBoundingClientRect();
        if (b.width > 0) return Math.round(b.left * 10) / 10;
      }
      return null;
    };
    for (const card of document.querySelectorAll('[data-slot="card"]')) {
      const head = card.querySelector('h1, h2');
      if (!head || card.getBoundingClientRect().width < 600) continue;
      const edge = textLeft(head);
      if (edge == null) continue;
      const cardLeft = card.getBoundingClientRect().left;
      const blocks = [...card.querySelectorAll('p')].filter((p) => p.closest('[data-slot="card"]') === card && !p.closest('.kanban, table, [role="grid"], [role="dialog"], [role="listbox"], button, form, header, [data-testid="list-page-header"]') && p.getBoundingClientRect().height > 0 && p.textContent?.trim() && p.getBoundingClientRect().left - cardLeft < 40);
      const edges = [...new Set([edge, ...blocks.map((p) => textLeft(p)).filter((x): x is number => x != null)].map((x) => Math.round(x)))];
      cards.push({ heading: head.textContent?.trim().slice(0, 30), edge, blockEdges: blocks.map((p) => ({ t: p.textContent!.trim().slice(0, 30), left: textLeft(p) })), distinct: edges.length });
      for (const p of blocks) {
        const l = textLeft(p);
        if (l != null && Math.abs(l - edge) > 2) violations.push({ rule: 'card-text-left-edge', where: head.textContent!.trim().slice(0, 30), detail: `"${p.textContent!.trim().slice(0, 40)}" starts at x ${l}, the card content edge is ${edge}` });
      }
    }
    return { measured: { cards }, violations };
  });
}

/** Rule 3: a table's footer sits inside the same bordered section as the table, and sections share one left edge. */
export async function measureTableSections(page: Page): Promise<UntidyReport> {
  return page.evaluate(() => {
    const violations: { rule: string; where: string; detail: string }[] = [];
    const sections: { name: string; left: number; box: number[] }[] = [];
    // a section is a card: a box with a border (or a 1px ring) on every side and rounded corners
    const bordered = (el: Element) => { const s = getComputedStyle(el); const rounded = parseFloat(s.borderTopLeftRadius) >= 6;
      return rounded && (['Top', 'Right', 'Bottom', 'Left'].every((k) => parseFloat(s.getPropertyValue(`border-${k.toLowerCase()}-width`)) > 0) || (s.boxShadow !== 'none' && /0px 0px 0px 1px/.test(s.boxShadow))); };
    const tables = [...document.querySelectorAll('table, [role="grid"]')].filter((t) => t.getBoundingClientRect().width > 300 && t.getBoundingClientRect().height > 0);
    for (const t of tables) {
      let sec: Element | null = t.parentElement;
      while (sec && sec !== document.body && !bordered(sec)) sec = sec.parentElement;
      if (!sec || sec === document.body) continue;
      const sr = sec.getBoundingClientRect();
      const name = (t.getAttribute('aria-label') ?? t.closest('section')?.getAttribute('aria-label') ?? 'table').slice(0, 30);
      sections.push({ name, left: Math.round(sr.left), box: [Math.round(sr.left), Math.round(sr.top), Math.round(sr.right), Math.round(sr.bottom)] });
      // the footer: the nearest "Rows per page" label after the table in document order, before the next table
      const next = tables[tables.indexOf(t) + 1];
      const footer = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && /rows per page|baris per halaman/i.test(e.textContent ?? '')
        && (t.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) && (!next || (next.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING)));
      if (footer) {
        const fr = footer.getBoundingClientRect();
        if (fr.bottom > sr.bottom + 1 || fr.top < sr.top - 1) violations.push({ rule: 'table-footer-inside-section', where: name, detail: `footer y ${Math.round(fr.top)}-${Math.round(fr.bottom)} is outside its section y ${Math.round(sr.top)}-${Math.round(sr.bottom)}` });
      }
    }
    const lefts = [...new Set(sections.map((s) => s.left))];
    if (sections.length > 1 && Math.max(...lefts) - Math.min(...lefts) > 2) violations.push({ rule: 'sections-share-left-edge', where: 'page', detail: `table sections start at x ${lefts.join(', ')}` });
    return { measured: { sections }, violations };
  });
}

/** Rule 4: controls of one form row share one top edge, and a control group inside a card keeps the card padding. */
export async function measureFormRows(page: Page): Promise<UntidyReport> {
  return page.evaluate(() => {
    const violations: { rule: string; where: string; detail: string }[] = [];
    const rows: unknown[] = [];
    const CONTROL = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, button[role="combobox"], [role="combobox"]:not(input)';
    const visible = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 10; };
    const seen = new Set<Element>();
    for (const parent of document.querySelectorAll('form, div, fieldset, li')) {
      if (seen.has(parent)) continue;
      const s = getComputedStyle(parent);
      if (s.display !== 'flex' && s.display !== 'grid') continue;
      if (s.flexDirection === 'column' && s.display === 'flex') continue;
      const kids = [...parent.children].filter(visible);
      const per = kids.map((k) => [...k.querySelectorAll(CONTROL)].filter(visible)[0] ?? (k.matches(CONTROL) ? k : null));
      const controls = per.filter((c): c is Element => c != null);
      if (controls.length < 3 || controls.length < kids.length - 2) continue;
      if (parent.closest('.kanban, table, [role="grid"], [role="listbox"], [role="dialog"][aria-modal="true"] [role="listbox"]')) continue;
      const label = parent.getAttribute('aria-label') ?? parent.className.toString().slice(0, 40);
      seen.add(parent);
      // wrapped rows: kids whose boxes overlap vertically are on one line, and only a line's controls are compared
      const sorted = kids.map((k, n) => ({ k, c: per[n] })).filter((x): x is { k: Element; c: Element } => x.c != null)
        .sort((a, b) => a.k.getBoundingClientRect().top - b.k.getBoundingClientRect().top || a.k.getBoundingClientRect().left - b.k.getBoundingClientRect().left);
      const lines: { k: Element; c: Element }[][] = [];
      let lineBottom = -Infinity;
      for (const x of sorted) {
        const r = x.k.getBoundingClientRect();
        if (lines.length === 0 || r.top >= lineBottom - 1) { lines.push([x]); lineBottom = r.bottom; } else { lines[lines.length - 1].push(x); lineBottom = Math.min(lineBottom, r.bottom); }
      }
      const tops = controls.map((c) => Math.round(c.getBoundingClientRect().top * 10) / 10);
      rows.push({ row: label, controls: controls.length, tops, lines: lines.map((l) => l.map((x) => Math.round(x.c.getBoundingClientRect().top * 10) / 10)) });
      for (const line of lines) {
        if (line.length < 2) continue;
        const lt = line.map((x) => x.c.getBoundingClientRect().top);
        const spread = Math.max(...lt) - Math.min(...lt);
        if (spread > 2) violations.push({ rule: 'form-row-control-tops', where: label, detail: `control tops ${lt.map((t) => Math.round(t * 10) / 10).join(', ')} on one line differ by ${Math.round(spread * 10) / 10}px` });
      }
    }
    for (const card of document.querySelectorAll('[data-slot="card"]')) {
      const cr = card.getBoundingClientRect(); if (cr.width < 300) continue;
      const pad = parseFloat(getComputedStyle(card).paddingLeft);
      for (const g of card.querySelectorAll('[role="tablist"], [role="radiogroup"]')) {
        if (!visible(g)) continue;
        const gr = g.getBoundingClientRect();
        if (gr.top - cr.top > 200) continue;
        const inset = gr.left - cr.left;
        if (inset < 8 && pad < 8 && !g.closest('[data-slot="card-header"], [data-slot="card-content"]')) violations.push({ rule: 'card-group-keeps-padding', where: (g.getAttribute('aria-label') ?? g.getAttribute('role'))!, detail: `group starts ${Math.round(inset)}px from the card edge` });
      }
    }
    return { measured: { rows }, violations };
  });
}

export async function measureUntidy(page: Page): Promise<UntidyReport> {
  const parts = [await measureFigureBands(page), await measureCardTextEdges(page), await measureTableSections(page), await measureFormRows(page)];
  return { measured: Object.assign({}, ...parts.map((p) => p.measured)), violations: parts.flatMap((p) => p.violations) };
}

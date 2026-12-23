/**
 * #3448 — the source chips under a final answer. A record type links to its list page when the
 * reader may open it. A guide links to the published guide page. Anything else is a chip without a link.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { SourceChips } from './SourceChips';
import { sourceLink, guideUrl, RECORD_LIST_PATH, NO_LIST_PAGE } from './sourceLinks';
import { CATALOG } from '../../../../supabase/functions/agent-chat/catalog/catalog.generated';
import type { AnswerSource } from '@/src/lib/agent/runtime/port';
import { NAV_REGISTRY } from '@/src/components/shell/navRegistry';

const projects: AnswerSource = { kind: 'record', key: 'projects', title: 'Projects' };
const guide: AnswerSource = { kind: 'guide', key: 'projects/schedule.md', title: 'Reading the project schedule', path: 'projects/schedule.md' };
const allowed = new Set(['/projects']);

const renderChips = (sources: AnswerSource[], paths: ReadonlySet<string> = allowed) =>
  render(<MemoryRouter><SourceChips sources={sources} allowedPaths={paths} /></MemoryRouter>);

describe('guideUrl', () => {
  it('builds the published address from a relative page path', () => {
    expect(guideUrl('projects/schedule.md')).toBe('https://docs.pmo-portal.com/projects/schedule/');
    expect(guideUrl('administration/clearance.md')).toBe('https://docs.pmo-portal.com/administration/clearance/');
  });
  it('drops a trailing README', () => {
    expect(guideUrl('stock/README.md')).toBe('https://docs.pmo-portal.com/stock/');
    expect(guideUrl('README.md')).toBe('https://docs.pmo-portal.com/');
  });
  it('refuses anything but a plain relative .md path', () => {
    for (const path of [
      undefined, '', '/projects/schedule.md', '../secret.md', 'a/../b.md', 'a/./b.md', 'a//b.md',
      'https://example.com/x.md', 'javascript:alert(1).md', '//example.com/x.md', 'a/b', 'a/b.html', 'a/b.md.md',
      'a b.md', 'a/b.md?x=1', 'a/b.md#top', 'a\\b.md', 'a/b.MD', 'é/b.md',
    ]) expect(guideUrl(path), String(path)).toBeUndefined();
  });
});

describe('sourceLink', () => {
  it('maps a record type to its list page only when the reader may open it', () => {
    expect(sourceLink(projects, allowed)).toEqual({ href: '/projects', external: false });
    expect(sourceLink(projects, new Set())).toBeUndefined();
  });
  it('allows a list page that sits under a page the reader may open', () => {
    expect(sourceLink({ kind: 'record', key: 'stock_movements', title: 'Stock movements' }, new Set(['/stock']))?.href).toBe('/stock/ledger');
  });
  it('gives a record type without a list page no link', () => {
    expect(sourceLink({ kind: 'record', key: 'boq_items', title: 'BOQ' }, allowed)).toBeUndefined();
  });
  it('links a guide to the published page, opened outside the app', () => {
    expect(sourceLink(guide, new Set())).toEqual({ href: 'https://docs.pmo-portal.com/projects/schedule/', external: true });
    expect(sourceLink({ ...guide, path: 'https://example.com/x.md' }, allowed)).toBeUndefined();
  });
});

describe('the catalog record types', () => {
  const keys = CATALOG.entities.map((e) => e.key);
  it('each has a list page or is named as having none', () => {
    const unknown = keys.filter((k) => !(k in RECORD_LIST_PATH) && !NO_LIST_PAGE.includes(k));
    expect(unknown, 'decide a list page for each, or add it to NO_LIST_PAGE').toEqual([]);
  });
  it('links every type whose name is a menu page, such as work orders', () => {
    const menu = new Set(NAV_REGISTRY.map((item) => item.path));
    const missed = NO_LIST_PAGE.filter((k) => menu.has(`/${k.replaceAll('_', '-')}`));
    expect(missed).toEqual([]);
    expect(RECORD_LIST_PATH.work_orders).toBe('/work-orders');
  });
  it('lists no type twice, and no type the catalog lacks', () => {
    expect(Object.keys(RECORD_LIST_PATH).filter((k) => NO_LIST_PAGE.includes(k))).toEqual([]);
    expect([...Object.keys(RECORD_LIST_PATH), ...NO_LIST_PAGE].filter((k) => !keys.includes(k))).toEqual([]);
  });
});

describe('SourceChips', () => {
  it('renders one chip per source, linked where a link is allowed', () => {
    renderChips([projects, { kind: 'record', key: 'boq_items', title: 'BOQ items' }, guide]);
    expect(screen.getByRole('link', { name: /Projects/ })).toHaveAttribute('href', '/projects');
    expect(screen.getByText('BOQ items')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /BOQ items/ })).toBeNull();
  });
  it('opens a guide in a new tab and says so to a screen reader', () => {
    renderChips([guide]);
    const link = screen.getByRole('link', { name: /Reading the project schedule/ });
    expect(link).toHaveAttribute('href', 'https://docs.pmo-portal.com/projects/schedule/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAccessibleName(/opens in a new tab/);
  });
  it('renders nothing for no sources', () => {
    const { container } = renderChips([]);
    expect(container).toBeEmptyDOMElement();
  });
  it('labels the row for a screen reader', () => {
    renderChips([projects]);
    expect(screen.getByRole('group', { name: 'Sources' })).toBeInTheDocument();
  });
});

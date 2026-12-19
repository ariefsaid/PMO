/**
 * Markdown — safe GFM markdown rendering for assistant transcript prose (ADR-0054).
 * FR-AXP-001/002/004.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Markdown } from './Markdown';

function renderMarkdown(text: string) {
  return render(
    <MemoryRouter>
      <Markdown text={text} />
    </MemoryRouter>,
  );
}

describe('Markdown', () => {
  it('AC-AXP-001 assistant markdown renders formatted', () => {
    renderMarkdown('**Done.** Here are the steps:\n\n1. First\n2. Second');

    expect(screen.getByText('Done.').tagName).toBe('STRONG');
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(screen.queryByText(/\*\*/)).toBeNull();
    expect(screen.queryByText(/^1\./)).toBeNull();
  });

  it('AC-AXP-014: narrative answer renders formatted markdown', () => {
    renderMarkdown('## Procurement approvals\n\n**For your role:** you may review requests that are assigned to you.\n\n- Check budget impact.\n- Confirm separation of duties.');
    expect(screen.getByRole('heading', { name: 'Procurement approvals' })).toBeVisible();
    expect(screen.getByText('For your role:').tagName).toBe('STRONG');
    expect(screen.getByText('Check budget impact.').tagName).toBe('LI');
    expect(screen.queryByText(/\*\*For your role:\*\*/)).not.toBeInTheDocument();
  });

  it('AC-SEC-205: remote markdown image renders no image element', () => {
    const { container } = renderMarkdown('![x](https://example.com/a.png)');
    expect(container.querySelector('img')).toBeNull();
  });

  it('AC-AXP-002 markdown pipe table renders as table', () => {
    renderMarkdown('| Project | Budget |\n|---|---|\n| Alpha | 100 |');

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Project' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.queryByText(/^\| Project/)).toBeNull();
  });

  it('wraps GFM tables in a horizontally scrollable container', () => {
    const { container } = renderMarkdown('| Project | Budget |\n|---|---|\n| Alpha | 100 |');
    const table = screen.getByRole('table');
    expect(table.parentElement).toHaveClass('my-2', 'max-w-full', 'overflow-x-auto');
    expect(container.querySelectorAll('table')).toHaveLength(1);
  });

  it('AC-AXP-004 partial streaming markdown does not throw', () => {
    const partial = 'Here:\n\n```ts\nconst x = 1';
    const { rerender } = render(
      <MemoryRouter>
        <Markdown text={partial} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Here:/)).toBeInTheDocument();

    const partialTable = '| A | B |\n|---|';
    expect(() =>
      rerender(
        <MemoryRouter>
          <Markdown text={partialTable} />
        </MemoryRouter>,
      ),
    ).not.toThrow();

    const complete = 'Here:\n\n```ts\nconst x = 1;\n```';
    rerender(
      <MemoryRouter>
        <Markdown text={complete} />
      </MemoryRouter>,
    );
    expect(document.querySelector('pre code')).not.toBeNull();
  });
});

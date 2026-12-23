/**
 * Tests for ToolChips
 * AC-AP-013: tool-call card renders human label (D-A2-7)
 * FR-AP-015: "Looked up {entity} · N rows" or "Checking your data…" fallback
 */
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToolChips } from './ToolChips';
import { BahasaProvider } from '@/test/bahasa';

describe('ToolChips', () => {
  it('AC-AP-013 groups calls under a collapsed count and exposes translated verb/object rows', async () => {
    const user = userEvent.setup();
    render(<ToolChips payloads={[{ entity: 'projects', rowCount: 3 }]} />);

    const disclosure = screen.getByText('1 tool call');
    expect(disclosure.closest('details')).not.toHaveAttribute('open');
    await user.click(disclosure);

    const row = within(screen.getByRole('list', { name: 'Tool calls' })).getByRole('listitem');
    expect(within(row).getByText('Looking up')).toBeInTheDocument();
    expect(within(row).getByText('projects')).toBeInTheDocument();
    expect(within(row).getByText('3 rows')).toBeInTheDocument();
    expect(row.textContent).not.toContain('{');
  });

  it('AC-AP-013 fallback: unknown payload renders "Checking your data" after the group opens', async () => {
    const user = userEvent.setup();
    render(<ToolChips payloads={[{}]} />);
    await user.click(screen.getByText('1 tool call'));
    expect(screen.getByText(/Checking your data/i)).toBeInTheDocument();
  });

  it('AC-AP-013 entity without rowCount omits the row count', async () => {
    const user = userEvent.setup();
    render(<ToolChips payloads={[{ entity: 'companies' }]} />);
    await user.click(screen.getByText('1 tool call'));
    const row = within(screen.getByRole('list', { name: 'Tool calls' })).getByRole('listitem');
    expect(within(row).getByText('companies')).toBeInTheDocument();
    expect(row.textContent).not.toMatch(/rows?/);
  });

  it('AC-AP-013 renders the shipped query_entity event shape as a read of records', async () => {
    const user = userEvent.setup();
    render(<ToolChips payloads={[{ name: 'query_entity', result: { rowCount: 3, rows: [] } }]} />);
    await user.click(screen.getByText('1 tool call'));
    const row = within(screen.getByRole('list', { name: 'Tool calls' })).getByRole('listitem');
    expect(within(row).getByText('Reading')).toBeInTheDocument();
    expect(within(row).getByText('records')).toBeInTheDocument();
    expect(within(row).getByText('3 rows')).toBeInTheDocument();
  });

  it('translates legacy entity labels and replaces underscores in unknown labels', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<BahasaProvider><ToolChips payloads={[{ entity: 'whats_overdue' }]} /></BahasaProvider>);
    await user.click(screen.getByText('1 panggilan alat'));
    expect(screen.getByText('pekerjaan terlambat')).toBeInTheDocument();

    rerender(<BahasaProvider><ToolChips payloads={[{ entity: 'custom_tool_name' }]} /></BahasaProvider>);
    await user.click(screen.getByText('1 panggilan alat'));
    expect(screen.getByText('custom tool name')).toBeInTheDocument();
    expect(screen.queryByText(/custom_tool_name/)).not.toBeInTheDocument();
  });

  it('shows the first four calls and groups the remaining calls under +N more', async () => {
    const user = userEvent.setup();
    const payloads = Array.from({ length: 6 }, (_, index) => ({ entity: `entity-${index + 1}` }));
    render(<ToolChips payloads={payloads} />);
    await user.click(screen.getByText('6 tool calls'));
    const toolList = screen.getByRole('list', { name: 'Tool calls' });
    expect(toolList.querySelectorAll(':scope > li')).toHaveLength(5);
    const overflow = screen.getByText('+2 more').closest('details');
    expect(overflow).toBeInTheDocument();
    expect(overflow).not.toHaveAttribute('open');
    await user.click(screen.getByText('+2 more'));
    expect(overflow).toHaveAttribute('open');
    expect(within(overflow as HTMLElement).getAllByRole('listitem')).toHaveLength(2);
  });
});

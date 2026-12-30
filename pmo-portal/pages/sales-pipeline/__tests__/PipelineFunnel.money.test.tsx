import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PipelineProject, PipelineStage } from '@/src/lib/db/dashboard';
import { PipelineFunnel } from '../PipelineFunnel';
import { projectFunnelModel } from '../pipelineFunnelModel';

const stage = (status: string, count: number, total_value: number, weighted_value: number | null): PipelineStage =>
  ({ status, count, total_value, weighted_value, win_probability: 0.5 }) as unknown as PipelineStage;
const deal = (status: string, currency: string, contract_value: number): PipelineProject =>
  ({ id: `${status}-${currency}-${contract_value}`, name: 'Deal', status, currency, contract_value, win_probability: 0.5 }) as unknown as PipelineProject;

const norm = (s: string | null | undefined) => (s ?? '').replace(/[\u00a0\u202f]/g, ' ');

function renderFunnel(stages: PipelineStage[], projects: PipelineProject[]) {
  const projection = projectFunnelModel(stages, projects, 'USD');
  return render(<PipelineFunnel projection={projection} onSelectStage={vi.fn()} stageLabel={(c) => c.statuses[0]} />);
}
const cell = (name: string) => screen.getByText(name).closest('[data-funnel-stage]') as HTMLElement;
const amount = (name: string) => cell(name).querySelector('[data-funnel-stage-amount]') as HTMLElement;

describe('PipelineFunnel money (#2199)', () => {
  it('a weighted value under one unit reads its exact value, not $0', () => {
    renderFunnel([stage('Leads', 1, 1, 0.25)], [deal('Leads', 'USD', 1)]);
    expect(norm(cell('Leads').querySelector('[data-funnel-stage-weighted]')?.textContent)).toContain('$0.25');
    expect(norm(cell('Leads').querySelector('[data-funnel-stage-weighted]')?.textContent)).not.toContain('$0 ');
  });

  it('a weighted value with many decimals still shows its whole-unit figure', () => {
    renderFunnel([stage('Leads', 1, 1234.5678, 160000.123456)], [deal('Leads', 'USD', 1235)]);
    expect(norm(cell('Leads').querySelector('[data-funnel-stage-weighted] [title]')?.getAttribute('title'))).toContain('$160,000');
  });

  it('a stage the aggregate omits while a deal sits in it reads unavailable, never zero', () => {
    renderFunnel([stage('PQ Submitted', 1, 500, 250)], [deal('PQ Submitted', 'USD', 500), deal('Leads', 'USD', 100)]);
    const leads = amount('Leads');
    expect(leads.textContent).toContain('Not available');
    expect(leads.textContent).not.toMatch(/\$0/);
    expect(cell('Leads').querySelector('[data-funnel-stage-weighted]')).toBeNull();
    expect(cell('Leads').querySelector('[data-funnel-stage-bar]')).toBeNull();
  });

  it('a null weighted figure reads unavailable, never zero', () => {
    renderFunnel([stage('Leads', 1, 100, null)], [deal('Leads', 'USD', 100)]);
    expect(amount('Leads').textContent).toContain('Not available');
    expect(cell('Leads').querySelector('[data-funnel-stage-weighted]')).toBeNull();
  });

  it('a stage that holds no deals reads a true zero', () => {
    renderFunnel([stage('PQ Submitted', 1, 500, 250)], [deal('PQ Submitted', 'USD', 500)]);
    expect(norm(amount('Leads').textContent)).toBe('$0');
  });

  it('a stage holding two currencies reads the org currency first and one line per other currency', () => {
    renderFunnel(
      [stage('Leads', 3, 5300, 0)],
      [deal('Leads', 'USD', 1000), deal('Leads', 'USD', 1000), deal('Leads', 'IDR', 5_000_000)],
    );
    const lines = Array.from(amount('Leads').children).map((n) => norm(n.getAttribute('title')));
    expect(lines).toEqual(['$2,000', '+ IDR 5,000,000']);
  });

  it('a screen reader gets the full whole-unit amount behind each short figure, not only the hover title', () => {
    renderFunnel([stage('Leads', 1, 1_234_567, 160_400.123456)], [deal('Leads', 'USD', 1_234_567)]);
    const spoken = (el: Element) => norm(Array.from(el.querySelectorAll('.sr-only')).map((n) => n.textContent).join(' '));
    expect(spoken(amount('Leads'))).toBe('$1,234,567');
    expect(spoken(cell('Leads').querySelector('[data-funnel-stage-weighted]')!)).toBe('$160,400 weighted');
    expect(norm(amount('Leads').querySelector('[aria-hidden]')?.textContent)).toBe('$1.23M');
  });

  it('a figure that is already exact is said once', () => {
    renderFunnel([stage('Leads', 1, 1, 0.25)], [deal('Leads', 'USD', 1)]);
    expect(norm(cell('Leads').textContent)).toBe('Leads$1$0.25 weighted');
  });

  it('a stage whose figures are unknown draws no bar', () => {
    renderFunnel([stage('Leads', 1, 100, null)], [deal('Leads', 'USD', 100)]);
    expect(cell('Leads').querySelector('[data-funnel-stage-bar]')).toBeNull();
  });

  it('pulls the band out by the stage padding, so figures start on the heading left edge', () => {
    renderFunnel([stage('Leads', 1, 100, 50)], [deal('Leads', 'USD', 100)]);
    expect(cell('Leads')).toHaveClass('px-2');
    expect(screen.getByTestId('funnel-scroll-area')).toHaveClass('-mx-2', 'max-w-none');
  });
});

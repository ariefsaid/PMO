/**
 * #2130 — press feedback on the large pressable surfaces, and the phone navigation drawer's entrance.
 * Tailwind 4 writes `scale-*` to the `scale` property, so a transition list must name `scale`:
 * `transform` alone leaves the press unanimated.
 */
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { Funnel } from '../Funnel';
import { KanbanCard } from '../Kanban';
import { KPITile } from '../figures/KPITile';

const css = readFileSync('index.css', 'utf8');

describe('#2130 phone navigation drawer entrance', () => {
  it('slides in from the left edge, and is off under reduced motion', () => {
    expect(css).toContain('.drawer-left-anim { animation: drawerLeftIn var(--motion-drawer-in) var(--ease-out); }');
    expect(css).toMatch(/@keyframes drawerLeftIn \{ from \{ transform: translateX\(-100%\); \} to \{ transform: none; \} \}/);
    expect(css.slice(css.indexOf('Every #1970 animation is off'))).toMatch(/\.drawer-left-anim[^{}]*\{ animation: none; \}/);
  });
});

describe('#2130 press feedback', () => {
  it('a board card dips when pressed, and stays still under reduced motion', () => {
    render(<KanbanCard>Alpha</KanbanCard>);
    const card = screen.getByRole('button', { name: 'Alpha' });
    expect(card).toHaveClass('active:scale-[0.98]', 'motion-reduce:active:scale-100');
    expect(card.className).toMatch(/transition-\[[^\]]*\bscale\b/);
  });

  it('a funnel stage dips only when it can be selected', () => {
    const stages = [{ name: 'Lead', value: '3' }];
    const { container, rerender } = render(<Funnel stages={stages} />);
    const stage = () => container.querySelector('[data-funnel-stage]')!;
    expect(stage().className).not.toContain('active:scale');
    rerender(<Funnel stages={stages} onSelect={vi.fn()} />);
    expect(stage()).toHaveClass('transition-transform', 'active:scale-[0.98]', 'motion-reduce:active:scale-100');
  });

  it('a linked figure tile dips when its link is pressed; a plain tile promises no press', () => {
    render(<MemoryRouter>
      <KPITile tone="blue" label="Linked" value="1" to="/projects" testId="linked" />
      <KPITile tone="blue" label="Plain" value="1" testId="plain" />
    </MemoryRouter>);
    const linked = screen.getByTestId('linked');
    // Bound to the tile's own link, so pressing the help control inside the tile does not move it.
    expect(linked).toHaveClass('has-[>a:active]:scale-[0.98]', 'motion-reduce:has-[>a:active]:scale-100');
    expect(linked.className).toMatch(/transition-\[[^\]]*\bscale\b/);
    expect(screen.getByTestId('plain').className).not.toContain('scale-');
  });
});

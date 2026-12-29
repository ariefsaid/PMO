import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { Breadcrumb } from '@/src/components/shell/Breadcrumb';
import { CardLink } from '@/src/components/dashboard/hub/company/CardLink';
import { ProjectHealthTable } from '@/src/components/dashboard/hub/company/ProjectHealthTable';
import { BlockAction } from '@/pages/project-detail/ProjectBlocks';
import type { AttentionProject } from '@/src/lib/db/dashboard';

/**
 * #2135 (WCAG 2.2 AA 2.5.8): the small text controls keep their text size and row height and get a hit area of at
 * least 24 by 24 px on any pointer. jsdom has no layout, so this proves the rule and its hooks; the rendered
 * geometry is measured in e2e/layout/hit-targets.layout.spec.ts.
 */
const css = readFileSync(resolve(process.cwd(), 'index.css'), 'utf8');

describe('#2135 hit-target', () => {
  it('index.css gives .hit-target a 24px overlay outside any media query, before the 44px touch overlay', () => {
    const rule = /^\.hit-target::before \{([^}]*)\}/m.exec(css);
    expect(rule?.[1]).toMatch(/min-width:\s*24px/);
    expect(rule?.[1]).toMatch(/min-height:\s*24px/);
    // Equal specificity: the later rule wins, so a touch screen still gets 44px.
    expect(rule!.index).toBeLessThan(css.indexOf('.touch-target::before'));
  });

  it('dashboard: the card link and the project row link carry it', () => {
    render(<MemoryRouter>
      <CardLink to="/projects">Open projects</CardLink>
      <ProjectHealthTable delivery={{}} rows={[{ id: 'p1', name: 'River project', status: 'Ongoing Project' } as AttentionProject]} />
    </MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Open projects' })).toHaveClass('hit-target');
    expect(screen.getByRole('link', { name: 'River project' })).toHaveClass('hit-target');
  });

  it('project record: block actions carry it, as a link and as a button', () => {
    render(<MemoryRouter><BlockAction to="/x">Open timeline</BlockAction><BlockAction onClick={() => {}}>Update phases</BlockAction></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Open timeline' })).toHaveClass('hit-target');
    expect(screen.getByRole('button', { name: 'Update phases' })).toHaveClass('hit-target');
  });

  it('project record: the parent crumb gets its height by padding, because it cuts long names and would cut an overlay', () => {
    render(<Breadcrumb parts={[{ label: 'Projects', href: '/projects' }, { label: 'Pump install' }]} />);
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveClass('py-1');
  });
});

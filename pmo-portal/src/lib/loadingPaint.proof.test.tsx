import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { RecordActionZone } from '@/src/components/templates/RecordActionZone';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import ProjectGantt from '@/pages/project-detail/ProjectGantt';

/** Every declaration that index.css gives a selector, also when it shares a rule. */
const declarationsFor = (selector: string) => {
  const found: Record<string, string> = {};
  postcss.parse(readFileSync('index.css', 'utf8')).walkRules((rule) => {
    if (rule.selectors.includes(selector)) rule.walkDecls((d) => { found[d.prop] = d.value; });
  });
  return found;
};

it('moves loading highlights with transform alone', () => {
  const css = postcss.parse(readFileSync('index.css', 'utf8'));
  const frames: Record<string, string[]> = {};
  css.walkAtRules('keyframes', (rule) => {
    if (['shimmer', 'pixel-on'].includes(rule.params)) {
      const properties: string[] = [];
      rule.walkDecls((declaration) => { properties.push(declaration.prop); });
      frames[rule.params] = properties;
    }
  });
  expect(Object.keys(frames)).toHaveLength(2);
  for (const properties of Object.values(frames)) expect(properties.every((property) => property === 'transform')).toBe(true);
});

it('keeps skeletons detectable and sticky action content free of backdrop blur', () => {
  const { container } = render(<><Skeleton /><RecordActionZone>Actions</RecordActionZone></>);
  expect(container.querySelector('[data-slot="skeleton"]')).toHaveClass('skel');
  expect(screen.getByTestId('record-action-zone').className).not.toContain('backdrop-blur');
});

it('gives the command palette the same loading highlight as every other skeleton', () => {
  const palette = declarationsFor('.cmdk-skeleton::after');
  expect(palette.animation).toMatch(/^shimmer /);
  expect(palette).toEqual(declarationsFor('.skel::after'));
  expect(readFileSync('index.css', 'utf8')).not.toContain('cmdkShimmer');
});

it('keeps the sticky Kanban column header free of backdrop blur', () => {
  const header = declarationsFor('.kcol-head-sticky');
  expect(header.position).toBe('sticky');
  expect(header).not.toHaveProperty('backdrop-filter');
});

it('moves the Gantt zoom control with transform, not with its position', () => {
  const task = {
    id: 'a', name: 'Pour slab', org_id: 'org-1', project_id: 'p1', status: 'To Do', assignee_id: null,
    milestone_id: null, created_by: null, parent_task_id: null, archived_at: null, assignee: null,
    dependencies: [], start_date: '2026-03-02', end_date: '2026-03-06',
  } as unknown as TaskWithRefs;
  const { container } = render(<ProjectGantt tasks={[task]} milestones={[]} onSwitchView={() => {}} />);
  const zoom = container.querySelector('[data-slot="gantt-zoom"]');
  expect(zoom).toHaveClass('end-3', 'transition-transform', '-translate-x-(--gantt-zoom-shift)', 'rtl:translate-x-(--gantt-zoom-shift)');
  expect(zoom?.className).not.toContain('inset-inline-end');
});

it('stops loading highlights and transitions under reduced motion', () => {
  const stopped: Record<string, string> = {};
  postcss.parse(readFileSync('index.css', 'utf8')).walkAtRules('media', (media) => {
    if (!media.params.includes('prefers-reduced-motion: reduce')) return;
    media.walkRules((rule) => {
      if (!['*', '*::after'].every((selector) => rule.selectors.includes(selector))) return;
      rule.walkDecls((d) => { if (d.important) stopped[d.prop] = d.value; });
    });
  });
  expect(stopped).toMatchObject({
    'animation-duration': '0.001ms', 'transition-duration': '0.001ms', 'animation-iteration-count': '1',
  });
});

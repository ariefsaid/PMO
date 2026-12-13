import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { RecordActionZone } from '@/src/components/templates/RecordActionZone';

it('moves loading highlights with transform alone', () => {
  const css = postcss.parse(readFileSync('index.css', 'utf8'));
  const frames: Record<string, string[]> = {};
  css.walkAtRules('keyframes', (rule) => {
    if (['shimmer', 'cmdkShimmer', 'pixel-on'].includes(rule.params)) {
      const properties: string[] = [];
      rule.walkDecls((declaration) => { properties.push(declaration.prop); });
      frames[rule.params] = properties;
    }
  });
  expect(Object.keys(frames)).toHaveLength(3);
  for (const properties of Object.values(frames)) expect(properties.every((property) => property === 'transform')).toBe(true);
});

it('keeps skeletons detectable and sticky action content free of backdrop blur', () => {
  const { container } = render(<><Skeleton /><RecordActionZone>Actions</RecordActionZone></>);
  expect(container.querySelector('[data-slot="skeleton"]')).toHaveClass('skel');
  expect(screen.getByTestId('record-action-zone').className).not.toContain('backdrop-blur');
});

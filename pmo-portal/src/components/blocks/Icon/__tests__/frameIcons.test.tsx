/**
 * #3617 (F4b): the startup files carry only the icons the frame draws. Each frame copy must match the full set, and every
 * icon name the startup code mentions must be in the frame set, or the frame would draw an empty icon until the set loads.
 */
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { closure } from '@/src/lib/build/importGraph.testkit';
import { ICON_NAMES, ICON_PATHS, type IconName } from '../iconPaths';
import { FRAME_ICON_PATHS } from '../frameIconPaths';
import { Icon } from '..';

const frameNames = Object.keys(FRAME_ICON_PATHS) as IconName[];

describe('frame icons', () => {
  it('each frame icon has the same geometry as the full set', () => {
    for (const name of frameNames) {
      expect(renderToStaticMarkup(<>{FRAME_ICON_PATHS[name]}</>), name).toBe(renderToStaticMarkup(<>{ICON_PATHS[name]}</>));
    }
  });

  it('every icon name in the startup files is a frame icon', () => {
    const startup = new Set([...closure('index.tsx'), ...closure('startupApp.tsx')]);
    const mentioned = new Set<string>();
    for (const file of startup) {
      if (file.includes('/blocks/Icon/')) continue;
      for (const match of readFileSync(file, 'utf8').matchAll(/['"`]([a-z][a-z0-9-]*)['"`]/g)) {
        if ((ICON_NAMES as readonly string[]).includes(match[1])) mentioned.add(match[1]);
      }
    }
    expect([...mentioned].filter((name) => !frameNames.includes(name as IconName))).toEqual([]);
    expect(frameNames.length).toBeLessThan(ICON_NAMES.length);
  });

  it('an icon outside the frame set draws once the full set loads', async () => {
    const name = ICON_NAMES.find((candidate) => !frameNames.includes(candidate))!;
    render(<Icon name={name} data-testid="late" />);
    await expect.poll(() => screen.getByTestId('late').children.length).toBeGreaterThan(0);
  });
});

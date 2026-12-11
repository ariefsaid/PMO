// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { acquireBackgroundInert } from './backgroundInert';

afterEach(() => { document.body.innerHTML = ''; });

function appShell() {
  const root = document.createElement('div');
  root.setAttribute('data-app-shell', 'root');
  document.body.append(root);
  return root;
}

describe('acquireBackgroundInert (AC-A11Y-MODAL-001)', () => {
  it('makes the app shell inert and a release makes it reachable again', () => {
    const shell = appShell();
    const release = acquireBackgroundInert();
    expect(shell.hasAttribute('inert')).toBe(true);
    release();
    expect(shell.hasAttribute('inert')).toBe(false);
  });

  it('keeps the shell inert until every dialog stacked on it has released', () => {
    const shell = appShell();
    const outer = acquireBackgroundInert();
    const inner = acquireBackgroundInert();
    inner();
    expect(shell.hasAttribute('inert')).toBe(true);
    outer();
    expect(shell.hasAttribute('inert')).toBe(false);
  });

  it('ignores a release that is called a second time', () => {
    const shell = appShell();
    const first = acquireBackgroundInert();
    const second = acquireBackgroundInert();
    second();
    second();
    expect(shell.hasAttribute('inert')).toBe(true);
    first();
    expect(shell.hasAttribute('inert')).toBe(false);
  });

  it('gives a no-op release where there is no app shell, as in a component test', () => {
    expect(() => acquireBackgroundInert()()).not.toThrow();
  });
});

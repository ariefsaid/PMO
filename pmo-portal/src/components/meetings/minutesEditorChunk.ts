import { preloadMinutesEditor } from './minutesEditorPreload';
import { createMinutesSlot } from './MinutesSlot';

type EditorModule = typeof import('./MinutesEditor');

// A failed import can stay in the browser's module map until navigation.
// Keep Vite's exact built editor path and give just the retry a fresh key.
export function editorRetryUrl(hrefs: string[], attempt: number): string | undefined {
  const prefix = location.origin + '/assets/';
  const file = hrefs.find((href) =>
    href.startsWith(prefix) && /^MinutesEditor-[\w-]+\.js$/.test(href.slice(prefix.length)));
  return file && file + '?retry=' + attempt;
}

// Only the meeting pages need the recovery path. The shell starts the
// shared preload without importing the editor controls.
let attempts = 0;
let recovery: Promise<EditorModule | null> | undefined;
function loadEditor(): Promise<EditorModule | null> {
  if (recovery) return recovery;
  if (attempts > 0) {
    const links = document.head.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]');
    const retry = editorRetryUrl(Array.from(links, (link) => link.href), attempts);
    if (retry) {
      recovery = import(/* @vite-ignore */ retry).catch(() => {
        recovery = undefined;
        attempts += 1;
        return null;
      });
      return recovery;
    }
  }
  return preloadMinutesEditor().then((editor) => {
    if (!editor) attempts += 1;
    return editor;
  });
}

export const MinutesEditor = createMinutesSlot(loadEditor);

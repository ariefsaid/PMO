import React, { Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMinutesSlot } from './MinutesSlot';
import { editorRetryUrl } from './minutesEditorChunk';
import { preloadMinutesEditor } from './minutesEditorPreload';

const load = vi.hoisted(() => vi.fn());
vi.mock('./MinutesEditor', () => load());

describe('meeting minutes download', () => {
  it('only retries a built editor preload from this app, using a fresh module key', () => {
    const key = '/assets/MinutesEditor-k4_-9LsA.js';
    const base = location.origin;
    expect(editorRetryUrl([base + key], 2)).toBe(base + key + '?retry=2');
    expect(editorRetryUrl(['https://example.invalid' + key, base + '/other' + key,
      base + key + '?q=1', base + '/assets/Other-1234.js'], 1)).toBeUndefined();
  });

  it('contains a failed preload and lets the field recover without mounting a second form', async () => {
    load.mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'));
    const preloaded = preloadMinutesEditor();
    const retryLoad = vi.fn().mockReturnValueOnce(preloaded)
      .mockResolvedValueOnce({ default: () => <textarea aria-label="Editor" /> });
    const MinutesEditor = createMinutesSlot(retryLoad);
    const props = {
      initialBlocks: [], editable: true, tasksExternal: false,
      onReady: vi.fn(), onChange: vi.fn(), onRequestAction: vi.fn(),
    };
    await act(async () => { render(<div>
      <input aria-label="Title" defaultValue="North Quay" />
      <Suspense fallback="Loading"><MinutesEditor {...props} /></Suspense>
    </div>); });
    const title = screen.getByLabelText('Title');
    fireEvent.change(title, { target: { value: 'Changed meeting' } });
    await expect(preloaded).resolves.toBeDefined();
    expect(await screen.findByRole('alert')).toHaveTextContent(/minutes/i);
    expect(load).toHaveBeenCalledTimes(1);
    const retry = screen.getByRole('button', { name: 'Retry editor' });
    await act(async () => { fireEvent.click(retry); });
    expect(await screen.findByLabelText('Editor')).toBeEnabled();
    expect(screen.getByLabelText('Title')).toBe(title);
    expect(title).toHaveValue('Changed meeting');
    expect(props.onChange).not.toHaveBeenCalled();
    expect(retryLoad).toHaveBeenCalledTimes(2);
  });
});

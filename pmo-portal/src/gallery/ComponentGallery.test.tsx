import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getActiveLocale } from '@/src/lib/locale/activeLocale';
import ComponentGallery from './ComponentGallery';
import { blocksAtoL } from './parts/blocks';
import { blocksMtoZ } from './parts/blocksMtoZ';
import { controlParts } from './parts/controls';
import { reuiParts } from './parts/reui';
import { shadcnParts } from './parts/shadcn';
import { tableParts } from './parts/tables';
import { templateParts } from './parts/templates';
import { GALLERY_TEXT, sampleFor } from './sample';

const PARTS = [...shadcnParts, ...reuiParts, ...blocksAtoL, ...blocksMtoZ, ...controlParts, ...templateParts, ...tableParts];
const draw = () => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ComponentGallery /></MemoryRouter></QueryClientProvider>);
const card = (id: string) => document.querySelector<HTMLElement>(`[data-gallery-part="${id}"]`)!;
/** All the words a person can read in the element: its text and what its fields hold. */
const words = (root: HTMLElement) => [root.textContent, ...[...root.querySelectorAll<HTMLInputElement>('input, textarea')].map((field) => field.value)].join(' ').replace(/\s+/g, ' ');
const failed = () => [...document.querySelectorAll('[data-gallery-failed]')].map((note) => note.closest('[data-gallery-part]')?.getAttribute('data-gallery-part'));

// jsdom has no scrolling; the calendar scrolls its hours into view when it mounts.
beforeAll(() => { Element.prototype.scrollTo ??= () => undefined; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('component gallery page (#2494)', () => {
  it('draws every part in English and Indonesian, and the switch changes the words and the amount', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const before = getActiveLocale();
    const { unmount } = draw();
    await act(async () => {});
    expect(failed()).toEqual([]);
    expect(document.querySelectorAll('[data-gallery-part]')).toHaveLength(PARTS.length);
    expect(words(document.body)).toContain(sampleFor('en').money.replace(/\s/g, ' '));
    expect(screen.getAllByRole('heading', { level: 1 })[0]).toHaveTextContent(GALLERY_TEXT.en.title);

    // By its text, not by role and name: that search reads the name of every button on the page, 14 of the test's 17 seconds.
    const indonesianButton = screen.getByText('Bahasa Indonesia').closest('button');
    expect(indonesianButton).not.toBeNull();
    await act(async () => { fireEvent.click(indonesianButton!); });
    expect(failed()).toEqual([]);
    expect(i18next.language).toBe('id');
    expect(screen.getAllByRole('heading', { level: 1 })[0]).toHaveTextContent(GALLERY_TEXT.id.title);
    const indonesian = sampleFor('id');
    expect(indonesian.money).toMatch(/9\.876\.543\.210\.123/);
    expect(words(card('blocks/figures/Figure'))).toContain(indonesian.money.replace(/\s/g, ' '));
    expect(words(card('blocks/ErrBanner'))).toContain(GALLERY_TEXT.id.longText);

    expect(errors.mock.calls).toEqual([]);
    unmount();
    expect(getActiveLocale()).toEqual(before);
    expect(i18next.language).toBe('en');
  }, 60_000);

  it('lets every sample area scroll sideways, so a long sample is not cut on a phone', async () => {
    draw();
    await act(async () => {});
    const areas = [...document.querySelectorAll('[data-gallery-sample]')];
    expect(areas.length).toBeGreaterThanOrEqual(PARTS.length);
    expect(areas.filter((area) => !area.classList.contains('overflow-x-auto'))).toEqual([]);
  }, 60_000);

  it('shows the long text or the long amount in every part that draws text', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    draw();
    await act(async () => {});
    const s = sampleFor('en');
    const shows = (text: string) => text.includes(s.long) || text.includes(s.money.replace(/\s/g, ' '));
    const missing: string[] = [];
    for (const part of PARTS.filter((entry) => !entry.textless)) {
      if (shows(words(card(part.id)))) continue;
      // An overlay draws its text outside the card, once a person opens it.
      const outside = words(document.body).split(s.long).length;
      const opener = card(part.id).querySelector<HTMLElement>('[data-gallery-opens], [data-gallery-hover], button[aria-haspopup], button[aria-expanded], [role="combobox"]');
      if (opener) {
        await act(async () => { opener.focus(); fireEvent.click(opener); });
        for (let tries = 0; tries < 20 && words(document.body).split(s.long).length <= outside; tries += 1) await act(async () => { await new Promise((done) => setTimeout(done, 25)); });
        const found = words(document.body).split(s.long).length > outside;
        await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); });
        if (found) continue;
      }
      missing.push(part.id);
    }
    expect(missing).toEqual([]);
    expect(errors.mock.calls).toEqual([]);
  }, 60_000);
});

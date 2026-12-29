import type { ReactNode } from 'react';
import type en from './locales/en.json';

export type GalleryLanguage = 'en' | 'id';
export type GalleryText = typeof en;
export type StateName = keyof GalleryText['states'];

/** The sample words and values every part draws, in the language of the page. */
export interface Sample {
  w: GalleryText['words'];
  /** One long sentence, for wrapping and clipping. */
  long: string;
  /** A long rupiah amount: the number, and its text as the app writes it. */
  amount: number;
  money: string;
  noop: () => void;
}

export interface GalleryState {
  state: StateName;
  draw: (s: Sample) => ReactNode;
}

export interface GalleryPart {
  /** The part's path under src/components. ComponentGallery.source.test.ts reads it from the source, so write it out in full. */
  id: string;
  states: GalleryState[];
  /** The part draws no text of its own (a line, a spinner), so it has no long text to show. */
  textless?: true;
}

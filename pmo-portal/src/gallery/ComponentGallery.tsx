import React, { useLayoutEffect, useState } from 'react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { TooltipProvider } from '@/src/components/shadcn/tooltip';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { getActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import type { GalleryLanguage, GalleryPart, GalleryText, Sample } from './galleryTypes';
import { blocksAtoL } from './parts/blocks';
import { blocksMtoZ } from './parts/blocksMtoZ';
import { controlParts } from './parts/controls';
import { reuiParts } from './parts/reui';
import { shadcnParts } from './parts/shadcn';
import { tableParts } from './parts/tables';
import { templateParts } from './parts/templates';
import { GALLERY_TEXT, sampleFor } from './sample';

const byName = (parts: GalleryPart[]) => [...parts].sort((a, b) => a.id.localeCompare(b.id));
const FOLDERS = [
  { name: 'shadcn', parts: byName(shadcnParts) },
  { name: 'reui', parts: byName(reuiParts) },
  { name: 'blocks', parts: byName([...blocksAtoL, ...blocksMtoZ, ...controlParts]) },
  { name: 'templates', parts: byName([...templateParts, ...tableParts]) },
] as const;

/** One broken part says so in its own place and leaves the rest of the page. */
class PartBoundary extends React.Component<{ message: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <StatusNotice tone="error" role="alert" data-gallery-failed>{this.props.message}</StatusNotice> : this.props.children; }
}

const PartCard = ({ part, s, text }: { part: GalleryPart; s: Sample; text: GalleryText }) => (
  <Card id={part.id} data-gallery-part={part.id} className="min-w-0">
    <CardHead level={3}>{part.id.slice(part.id.indexOf('/') + 1)}</CardHead>
    <CardPad className="flex min-w-0 flex-col gap-4">
      {part.states.map(({ state, draw }) => (
        <div key={state} className="min-w-0 space-y-2">
          <p className="text-control text-muted-foreground">{text.states[state]}</p>
          <PartBoundary message={text.failed}><div data-gallery-sample className="-m-2 min-w-0 overflow-x-auto p-2">{draw(s)}</div></PartBoundary>
        </div>
      ))}
    </CardPad>
  </Card>
);

/**
 * Every shared part in the states it has (#2494), in one order that does not change. Sample data only: no account, no read.
 * The development server and preview builds have this page; a production build does not (src/lib/build/componentGallery.ts).
 */
const ComponentGallery: React.FC = () => {
  const [before] = useState(() => ({ language: i18next.language, locale: getActiveLocale() }));
  const [language, setLanguage] = useState<GalleryLanguage>(before.language?.startsWith('id') ? 'id' : 'en');
  // The formatters read this holder while the parts render, so it is set before them.
  setActiveLocale({ ...before.locale, locale: language, numberLocale: language });
  useLayoutEffect(() => { void i18next.changeLanguage(language); }, [language]);
  useLayoutEffect(() => () => { setActiveLocale(before.locale); void i18next.changeLanguage(before.language); }, [before]);
  const text = GALLERY_TEXT[language];
  const s = sampleFor(language);
  return (
    <I18nextProvider i18n={i18next}>
      <TooltipProvider>
        <ToastProvider>
          {/* Not a <main>: a few parts draw a section row of their own, and a page may have one. */}
          <div role="main" lang={language} className="mx-auto w-full min-w-0 p-4" style={{ maxWidth: 1280 }}>
            <PageHeader title={text.title} subtitleLine={text.intro} keepActionBeside action={
              <ViewToggle<GalleryLanguage> semantics="toggle" variant="segmented" ariaLabel={text.language} value={language} onChange={setLanguage}
                options={[{ value: 'en', label: 'English' }, { value: 'id', label: 'Bahasa Indonesia' }]} />
            } />
            {FOLDERS.map(({ name, parts }) => (
              <section key={name} aria-label={name} className="mt-6 min-w-0 space-y-4">
                <h2 className="text-section font-semibold text-foreground">{name}</h2>
                {/* A new language draws the parts again, so a control that holds sample text holds it in that language. */}
                {parts.map((part) => <PartCard key={`${part.id}:${language}`} part={part} s={s} text={text} />)}
              </section>
            ))}
          </div>
        </ToastProvider>
      </TooltipProvider>
    </I18nextProvider>
  );
};

export default ComponentGallery;

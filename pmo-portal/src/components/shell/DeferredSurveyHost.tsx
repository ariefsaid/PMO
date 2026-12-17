import React, { Suspense, useEffect, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { afterPaintIdle } from '@/src/lib/afterPaintIdle';
import { useAfterFirstData } from './afterFirstDataContext';

const SurveyHost = lazyWithPreload(() =>
  import('@/src/components/feedback/SurveyHost').then((module) => ({ default: module.SurveyHost })),
);

/** Prompt policy and analytics are idle shell work; no prompt can run before this screen settles. */
export const DeferredSurveyHost: React.FC = () => {
  const ready = useAfterFirstData();
  const [requested, setRequested] = useState(false);

  useEffect(() => {
    if (!ready) return;
    return afterPaintIdle(() => {
      setRequested(true);
      void SurveyHost.preload().catch(() => undefined);
    });
  }, [ready]);

  return requested ? <Suspense fallback={null}><SurveyHost /></Suspense> : null;
};

import React, { Suspense, useEffect, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { afterPaintIdle } from '@/src/lib/afterPaintIdle';
import { useAfterFirstData } from './afterFirstDataContext';

const FeedbackWidget = lazyWithPreload(() =>
  import('@/src/components/feedback/FeedbackWidget').then((module) => ({ default: module.FeedbackWidget })),
);

/** Feedback controls are optional shell code and start after the first useful screen. */
export const DeferredFeedbackWidget: React.FC = () => {
  const ready = useAfterFirstData();
  const [requested, setRequested] = useState(false);

  useEffect(() => {
    if (!ready) return;
    return afterPaintIdle(() => {
      setRequested(true);
      void FeedbackWidget.preload().catch(() => undefined);
    });
  }, [ready]);

  return requested ? <Suspense fallback={null}><FeedbackWidget /></Suspense> : null;
};

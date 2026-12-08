'use client';

import * as React from 'react';
import { popupViewportBounds } from '@/domain/platform/popup-viewport.mjs';

/** A single fixed frame; the popup inside uses ordinary flex layout. */
export function PopupViewport({
  children,
  layout = 'center',
}: {
  children: React.ReactNode;
  layout?: 'center' | 'fullscreen';
}) {
  const frameRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const viewport = window.visualViewport;
    let request = 0;
    let settleTimer = 0;
    let previous = '';
    const measure = () => {
      request = 0;
      const bounds = popupViewportBounds(
        document.documentElement.clientWidth,
        window.innerHeight,
        viewport,
      );
      if (!bounds) return;
      const key = `${bounds.width}/${bounds.height}/${bounds.left}/${bounds.top}`;
      if (key === previous) return;
      previous = key;
      for (const [property, value] of Object.entries(bounds)) {
        element.style.setProperty(`--popup-viewport-${property}`, `${value}px`);
      }
    };
    const schedule = () => {
      if (!request) request = requestAnimationFrame(measure);
    };
    // Mobile browsers can dispatch the last resize before the keyboard or
    // browser chrome finishes moving. Read the settled bounds once as well.
    const synchronize = () => {
      schedule();
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(schedule, 500);
    };
    measure();
    synchronize();
    viewport?.addEventListener('resize', synchronize);
    viewport?.addEventListener('scroll', synchronize);
    window.addEventListener('resize', synchronize);
    window.addEventListener('orientationchange', synchronize);
    window.addEventListener('pageshow', synchronize);
    document.addEventListener('visibilitychange', synchronize);
    document.addEventListener('focusin', synchronize);
    document.addEventListener('focusout', synchronize);
    return () => {
      if (request) cancelAnimationFrame(request);
      window.clearTimeout(settleTimer);
      viewport?.removeEventListener('resize', synchronize);
      viewport?.removeEventListener('scroll', synchronize);
      window.removeEventListener('resize', synchronize);
      window.removeEventListener('orientationchange', synchronize);
      window.removeEventListener('pageshow', synchronize);
      document.removeEventListener('visibilitychange', synchronize);
      document.removeEventListener('focusin', synchronize);
      document.removeEventListener('focusout', synchronize);
    };
  }, []);
  return (
    <div ref={frameRef} data-slot="popup-viewport" data-popup-frame={layout}>
      {children}
    </div>
  );
}

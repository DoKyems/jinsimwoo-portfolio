'use client';

import * as React from 'react';

/** The only scrolling surface inside a popup. */
export function PopupBody({
  children,
  bodyRef,
}: {
  children: React.ReactNode;
  bodyRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      data-slot="dialog-body"
      className="dialog-body"
      tabIndex={-1}
      ref={bodyRef}
    >
      {children}
    </div>
  );
}

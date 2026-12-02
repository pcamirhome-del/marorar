import type React from 'react';

export function handleRevealPointerMove(e: React.PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  el.style.setProperty('--rx', `${x}px`);
  el.style.setProperty('--ry', `${y}px`);
}

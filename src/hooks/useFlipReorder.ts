import { useLayoutEffect, useRef } from 'react';

/**
 * Lightweight FLIP animation hook that smoothly glides reordered elements
 * (`data-flip-id`) into their new positions using GPU-accelerated transforms.
 */
export function useFlipReorder<T extends HTMLElement>(orderKey: string) {
  const containerRef = useRef<T | null>(null);
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const prevKeyRef = useRef<string>(orderKey);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-flip-id]'));
    const nextRects = new Map<string, DOMRect>();
    for (const el of nodes) {
      const id = el.dataset.flipId;
      if (id) nextRects.set(id, el.getBoundingClientRect());
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!reducedMotion && prevKeyRef.current !== orderKey && prevRectsRef.current.size > 0) {
      for (const el of nodes) {
        const id = el.dataset.flipId;
        if (!id) continue;
        const prev = prevRectsRef.current.get(id);
        const next = nextRects.get(id);
        if (!prev || !next) continue;
        const dx = prev.left - next.left;
        const dy = prev.top - next.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;

        el.style.transition = 'none';
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        // Force style flush before animating back to natural position
        void el.getBoundingClientRect();
        el.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
        el.style.transform = 'translate3d(0, 0, 0)';

        const cleanup = () => {
          el.style.transition = '';
          el.style.transform = '';
          el.removeEventListener('transitionend', cleanup);
        };
        el.addEventListener('transitionend', cleanup);
      }
    }

    prevRectsRef.current = nextRects;
    prevKeyRef.current = orderKey;
  }, [orderKey]);

  return containerRef;
}

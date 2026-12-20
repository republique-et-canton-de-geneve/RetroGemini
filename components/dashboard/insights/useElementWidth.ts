import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * The width of an element in CSS pixels, followed as it changes, so a chart
 * draws its marks at their real size: a bar stays 16px wide and a marker
 * round however wide the card is. `fallback` until the element is measured,
 * and wherever it cannot be (jsdom). The chart is drawn at 100% of its box
 * with this width as its viewBox, so the box never takes its width from the
 * drawing and the first frame only scales.
 */
export const useElementWidth = <T extends HTMLElement>(fallback: number): [RefObject<T | null>, number] => {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = () => {
      const measured = Math.round(element.getBoundingClientRect().width);
      if (measured > 0) setWidth(measured);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
};

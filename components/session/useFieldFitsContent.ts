import { useCallback, useRef, type MutableRefObject } from 'react';

/**
 * A card's editor as tall as its text (54.0). It was a field of two rows with
 * a scrollbar: a card of a few sentences was read and fixed two lines at a
 * time, through a field narrowed further by its own scrollbar (a field report
 * with a screenshot). The field now grows with its text, from its two rows up
 * to the cap its class sets (`max-h-*`, past which it scrolls), and shrinks
 * as text is taken out. The Review step's summary does the same (54.1), from
 * its five rows and with no cap: it scrolled inside itself too.
 *
 * Measured with the field at its rows' height and without a scrollbar, so the
 * text wraps as it will once the field fits it. Every box scrolled around the
 * field keeps its place: shortening the field to measure it can shorten a
 * column scrolled to its end, which the browser then scrolls back.
 */
export const fitFieldToContent = (field: HTMLTextAreaElement): void => {
  const scrolled: Array<[Element, number]> = [];
  for (let node: Element | null = field.parentElement; node; node = node.parentElement) {
    if (node.scrollTop > 0) scrolled.push([node, node.scrollTop]);
  }
  const overflowY = field.style.overflowY;
  field.style.overflowY = 'hidden';
  field.style.height = 'auto';
  // `border-box`: the height holds the borders, which scrollHeight leaves out.
  const borders = field.offsetHeight - field.clientHeight;
  field.style.height = `${field.scrollHeight + borders}px`;
  field.style.overflowY = overflowY;
  for (const [node, top] of scrolled) {
    if (node.scrollTop !== top) node.scrollTop = top;
  }
};

/**
 * The ref callback of a field that fits its text: fitted as it mounts, again
 * once the page's fonts are in, and again whenever its width changes (a
 * column resized, the participants panel collapsed, the window resized),
 * each of which wraps its text again. The field's
 * input and a value written into it by code call `fitFieldToContent`
 * themselves. `fieldRef` holds the field, for the code that reads it.
 *
 * The refit after a resize waits for the next frame: a size changed inside
 * the observer's own callback is reported as a loop by the browser.
 */
export const useFieldFitsContent = (
  fieldRef: MutableRefObject<HTMLTextAreaElement | null>
): ((field: HTMLTextAreaElement | null) => void) => {
  const observer = useRef<ResizeObserver | null>(null);
  const frame = useRef(0);
  return useCallback((field: HTMLTextAreaElement | null) => {
    fieldRef.current = field;
    observer.current?.disconnect();
    observer.current = null;
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = 0;
    if (!field) return;
    fitFieldToContent(field);
    // Measured with the font the page has now: a text font still coming in
    // (`font-display: swap`, index.css) wraps the text again once it is in.
    // Asked after the measure, whose layout is what starts its loading.
    void document.fonts?.ready.then(() => {
      if (fieldRef.current === field && field.isConnected) fitFieldToContent(field);
    });
    if (typeof ResizeObserver === 'undefined') return;
    let width = field.clientWidth;
    observer.current = new ResizeObserver(() => {
      if (field.clientWidth === width) return;
      width = field.clientWidth;
      if (frame.current) cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        if (field.isConnected) fitFieldToContent(field);
      });
    });
    observer.current.observe(field);
  }, [fieldRef]);
};

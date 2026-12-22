/**
 * The look of a poll's controls, the same in the side panel (PollCard) and on
 * a card (CardPolls): a small bordered button, its focus the brand's ring.
 */
export const POLL_FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';

const POLL_CONTROL_BOX = `inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold transition ${POLL_FOCUS_RING}`;

/** Show or hide the results, close the poll. */
export const POLL_CONTROL = `${POLL_CONTROL_BOX} bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-400`;

/**
 * The same control while it cannot act (the session not live). It keeps the
 * keyboard: `aria-disabled`, never `disabled`, which drops the focus it holds
 * to the page (docs/agents/accessibility.md, "A button that waits says why,
 * and keeps its place"). Its look is written whole, not as a variant, so that
 * a test measures what is painted.
 */
export const POLL_CONTROL_LOCKED = `${POLL_CONTROL_BOX} cursor-not-allowed bg-slate-100 text-slate-600`;

/**
 * An option's count, once the results are shown: it keeps the room of the
 * widest it can be, given in `data-widest` (everyone in the session on that
 * answer). A poll shows its results from the start, so the figures change with
 * every answer while the poll is pressed: from "0 · 0%" to "1 · 100%" a count
 * took 14px from the words beside it, and a long answer rewrapped and moved
 * what is under it. Drawn by the style sheet, the reserve is no text: nothing
 * reads it, and a poll's words stay its own.
 */
export const COUNT_ROOM = 'text-right before:invisible before:block before:h-0 before:content-[attr(data-widest)]';

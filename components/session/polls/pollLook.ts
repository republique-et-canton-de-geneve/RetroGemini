/**
 * The look of a poll's controls, the same in the side panel (PollCard) and on
 * a card (CardPolls): a small bordered button, its focus the brand's ring.
 */
export const POLL_FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';

/** Show or hide the results, close the poll. */
export const POLL_CONTROL = `inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-400 transition disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 ${POLL_FOCUS_RING}`;

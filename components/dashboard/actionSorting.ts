import { ActionItem } from '../../types';
import { readStoredDate } from './storedDate';

/**
 * An action enriched with the date of the session it originates from. Used as a
 * fallback ordering signal for legacy actions that predate the `createdAt`
 * field. Dashboard-created actions have no origin session, so `originDate` is
 * left undefined for them.
 */
export interface SortableAction extends ActionItem {
  originDate?: string;
}

/**
 * Compute a sortable creation timestamp for an action, preferring its precise
 * `createdAt` field and falling back to the originating session's date for
 * legacy actions. Actions with no usable date sort last (timestamp 0). Each
 * is read by `readStoredDate` (`storedDate.ts`): an ISO instant, or a day as
 * the session creator's browser wrote it ("6/19/2026", "19.06.2026"), and no
 * date for anything else, a value that is not text included.
 */
export const getActionTimestamp = (action: SortableAction): number =>
  readStoredDate(action.createdAt) ?? readStoredDate(action.originDate) ?? 0;

/**
 * Compute a sortable *closing* timestamp, preferring `closedAt` and falling
 * back to the creation timestamp.
 *
 * The fallback is not a nicety: `closedAt` is stamped only from this feature
 * onwards, so every action closed before it shipped has none and never will —
 * the moment was simply never recorded. Ordering those by creation keeps them
 * in a sensible relative order instead of collapsing them all onto 0.
 */
export const getActionClosureTimestamp = (action: SortableAction): number =>
  readStoredDate(action.closedAt) ?? getActionTimestamp(action);

/**
 * Return a new array of actions sorted with the most recent first, using
 * `score` to rank them. Stable: actions sharing a timestamp keep their original
 * relative order.
 */
const sortByDescending = <T extends SortableAction>(
  actions: T[],
  score: (action: SortableAction) => number
): T[] =>
  actions
    .map((action, index) => ({ action, index }))
    .sort((a, b) => {
      const diff = score(b.action) - score(a.action);
      return diff !== 0 ? diff : a.index - b.index;
    })
    .map((entry) => entry.action);

/**
 * Return a new array of actions sorted by creation date, most recent first.
 * The sort is stable, so actions sharing the same timestamp keep their original
 * relative order.
 */
export const sortActionsByRecency = <T extends SortableAction>(actions: T[]): T[] =>
  sortByDescending<T>(actions, getActionTimestamp);

/**
 * Return a new array of actions sorted by *closing* date, most recently closed
 * first.
 *
 * Used for the dashboard's Closed filter and nothing else. There is deliberately
 * no "Sort by" control: the filter's own name states the question, and answering
 * it with creation order is what made the list unreadable in the first place.
 */
export const sortActionsByClosure = <T extends SortableAction>(actions: T[]): T[] =>
  sortByDescending<T>(actions, getActionClosureTimestamp);

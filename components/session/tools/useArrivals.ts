import { useEffect, useLayoutEffect, useRef } from 'react';
import { QUIET_AFTER_LIVE_MS } from '../../../utils/sessionMotion';

/**
 * Tells its caller what arrived in a list of a session's tools
 * (docs/agents/session-tools.md): a kudos the viewer receives, a poll or a
 * proposal someone else made, an item that became news. The session tools
 * say it in their polite live region and ring the rail's item.
 *
 * What arrived is read from two states, never from an element appearing
 * (docs/agents/motion.md): the entries the last state did not hold. Nothing
 * is news before the server's first state since the session was last live is
 * drawn (`ready`), nor for the quiet seconds after it (`QUIET_AFTER_LIVE_MS`):
 * the screen is first drawn from the team cache, and after a reconnection
 * from the state of before the outage, so the snapshot that comes back holds
 * entries added meanwhile that are no news. They are counted as seen, and
 * never told later.
 *
 * What is said is said once: an entry told stays told, gone from the list and
 * back. A ring goes with a count, which comes back with what comes back
 * (`forgetGone`): a poll's results hidden, then shown again.
 */

interface Options<T extends { id: string }> {
  items: readonly T[];
  /** The session is connected and receiving. */
  isLive: boolean;
  /** The server's first state since the session was last live is drawn. */
  ready: boolean;
  /** An entry that leaves the list is new again when it comes back. */
  forgetGone?: boolean;
  onArrive: (arrived: T[]) => void;
}

export function useArrivals<T extends { id: string }>({ items, isLive, ready, forgetGone = false, onArrive }: Options<T>) {
  const seenRef = useRef<Set<string> | null>(null);
  const liveSinceRef = useRef<number | null>(null);
  const onArriveRef = useRef(onArrive);
  onArriveRef.current = onArrive;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  // The ids are what changes: a list built anew on every render runs nothing.
  const signature = items.map((entry) => entry.id).join('\n');

  // Stamped as the first state lands, put down with the connection: the next
  // state after a reconnection starts the count again.
  useLayoutEffect(() => {
    const receiving = isLive && ready;
    liveSinceRef.current = receiving ? Date.now() : null;
    if (!receiving) seenRef.current = null;
  }, [isLive, ready]);

  useEffect(() => {
    if (!isLive || !ready) return;
    const current = itemsRef.current;
    const seen = seenRef.current;
    if (seen === null) {
      seenRef.current = new Set(current.map((entry) => entry.id));
      return;
    }
    const arrived = current.filter((entry) => !seen.has(entry.id));
    if (forgetGone) seen.clear();
    for (const entry of current) seen.add(entry.id);
    if (arrived.length === 0) return;
    const since = liveSinceRef.current;
    if (since === null || Date.now() - since < QUIET_AFTER_LIVE_MS) return;
    onArriveRef.current(arrived);
  }, [signature, isLive, ready, forgetGone]);
}

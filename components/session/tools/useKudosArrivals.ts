import { useEffect, useLayoutEffect, useRef } from 'react';
import type { SessionKudos } from '../../../types';
import { readKudos } from '../../../utils/kudos.js';
import { QUIET_AFTER_LIVE_MS } from '../../../utils/sessionMotion';

/**
 * Tells its caller when the viewer receives a kudos (docs/agents/session-tools.md):
 * the session tools button plays a short ring and the header says it in a
 * polite live region.
 *
 * What arrived is read from two states, never from an element appearing
 * (docs/agents/motion.md): the kudos addressed to the viewer that the last
 * state did not hold. Nothing is news before the server's first state since
 * the session was last live is drawn (`ready`), nor for the quiet seconds
 * after it (`QUIET_AFTER_LIVE_MS`): the screen is first drawn from the team
 * cache, and after a reconnection from the state of before the outage, so
 * the snapshot that comes back holds kudos given meanwhile that are no news.
 * They are counted as seen, and never announced later.
 */

interface Options {
  kudos: unknown;
  viewerId: string;
  /** The session is connected and receiving. */
  isLive: boolean;
  /** The server's first state since the session was last live is drawn. */
  ready: boolean;
  onArrive: (arrived: SessionKudos[]) => void;
}

export function useKudosArrivals({ kudos, viewerId, isLive, ready, onArrive }: Options) {
  const seenRef = useRef<Set<string> | null>(null);
  const liveSinceRef = useRef<number | null>(null);
  const onArriveRef = useRef(onArrive);
  onArriveRef.current = onArrive;

  // Stamped as the first state lands, put down with the connection: the next
  // state after a reconnection starts the count again.
  useLayoutEffect(() => {
    const receiving = isLive && ready;
    liveSinceRef.current = receiving ? Date.now() : null;
    if (!receiving) seenRef.current = null;
  }, [isLive, ready]);

  useEffect(() => {
    const mine = (readKudos(kudos) as SessionKudos[]).filter((entry) => entry.toId === viewerId);
    if (!isLive || !ready) return;
    const seen = seenRef.current;
    if (seen === null) {
      seenRef.current = new Set(mine.map((entry) => entry.id));
      return;
    }
    const arrived = mine.filter((entry) => !seen.has(entry.id));
    if (arrived.length === 0) return;
    for (const entry of arrived) seen.add(entry.id);
    const since = liveSinceRef.current;
    if (since === null || Date.now() - since < QUIET_AFTER_LIVE_MS) return;
    onArriveRef.current(arrived);
  }, [kudos, viewerId, isLive, ready]);
}

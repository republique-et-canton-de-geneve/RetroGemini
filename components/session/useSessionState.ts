import { useCallback, useRef, useState } from 'react';

/**
 * The state a session screen draws, and the newest one it holds. One rule for
 * the retrospective and the health check.
 *
 * Two things change a session on a screen: what the viewer does, and what the
 * server sends. Both read the newest state (`sessionRef`), work out the next
 * one there and then, and hand it to `setSession`, which replaces it at once
 * and draws it when React gets to it. Never filled in from an effect: a child's
 * effects run before its parent's, so the shared timer's expiry was written on
 * the state before, the very one the server had just refused.
 *
 * Neither is ever worked out inside a React updater (`setSession(prev => …)`).
 * React runs an updater when it draws, not when it is queued, and may run it
 * twice. A state received just before a click was therefore merged after that
 * click, with the votes held before it; and the merge settles the own-change
 * ledger (mergeRemoteSession.ts), which is no part of React's state: it read
 * the older votes as confirmed and dropped the claim of the vote just given.
 * That vote had lost its race, being built on the state still drawn, and the
 * heal took it back: five votes given quickly ended as four.
 */
export const useSessionState = <S extends object>(open: () => S | undefined) => {
  const [session, drawSession] = useState<S | undefined>(open);
  const sessionRef = useRef(session);
  const setSession = useCallback((next: S) => {
    sessionRef.current = next;
    drawSession(next);
  }, []);
  return { session, sessionRef, setSession };
};

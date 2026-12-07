import { useEffect, useLayoutEffect, useRef } from 'react';
import { syncService } from '../../services/syncService';

/**
 * The name both session screens join their session under, kept current
 * without leaving it (AGENTS.md, *Avatars*, "Your own name").
 *
 * Each screen's join effect used to list `currentUser.name` among its
 * dependencies, so a rename ran its cleanup and joined again: the leave
 * marked the person as gone and back for everyone, and dropped every write
 * still queued for the session (`syncService.leaveSession`). The join effect
 * now reads the name from the ref this hook returns, and leaves the name out
 * of its dependencies; this hook joins the same session again under the new
 * name instead. `syncService.joinSession` on the session already joined keeps
 * its state and sends the join again (or queues it while the socket is down,
 * for the automatic re-join to send), and the server then lists the new name
 * in its roster and tells the room, which every screen folds into the
 * participant list (sessionRoster.ts).
 *
 * Only a new name of the same person in the same session: a new session or
 * another person is the join effect's to join, under the latest name. The ref
 * is set in a layout effect, which runs before every passive effect of the
 * same commit, so a join effect that runs with a new name reads it.
 */
export const useSessionJoinName = (sessionId: string, userId: string, name: string) => {
  const latest = useRef(name);
  useLayoutEffect(() => {
    latest.current = name;
  }, [name]);

  const joined = useRef<{ sessionId: string; userId: string; name: string } | null>(null);
  useEffect(() => {
    const previous = joined.current;
    joined.current = { sessionId, userId, name };
    if (!previous || previous.sessionId !== sessionId || previous.userId !== userId || previous.name === name) return;
    syncService.joinSession(sessionId, userId, name);
  }, [sessionId, userId, name]);

  return latest;
};

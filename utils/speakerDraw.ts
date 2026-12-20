import type { SpeakerDraw } from '../types';

/**
 * Drawing who answers the icebreaker next (docs/agents/content-library.md).
 *
 * The facilitator draws at random among the people connected who have not had
 * a turn in this round; once everyone has gone, the next draw starts a new
 * round. The draw lives on the session (`RetroSession.speakerDraw`), written by
 * the facilitator only (server/services/sessionGuard.js), so every screen shows
 * the same person and a reconnection or a pod restart finds it again.
 *
 * A stored draw is read through `readSpeakerDraw` everywhere: the field may
 * come from a newer release, an older client's write or a crafted blob, and it
 * must read as a draw or as none, never throw while a screen renders.
 */

/**
 * How many turns a round remembers. A round of more than this many people
 * forgets its oldest turns, which can then come up again: a bound on what a
 * crafted blob can make every client hold, far above a retrospective's size.
 */
export const MAX_DRAWN_SPEAKERS = 500;

const isId = (value: unknown): value is string => typeof value === 'string' && value !== '';

const uniqueIds = (values: readonly unknown[]): string[] => [...new Set(values.filter(isId))];

/** The stored draw, repaired where it can be; `null` for none or for anything that is not one. */
export const readSpeakerDraw = (value: unknown): SpeakerDraw | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { currentId, drawnIds, round } = value as Record<string, unknown>;
  if (!Array.isArray(drawnIds)) return null;
  if (currentId !== null && currentId !== undefined && typeof currentId !== 'string') return null;
  const current = isId(currentId) ? currentId : null;
  const drawn = uniqueIds(drawnIds);
  // A current speaker the list lacks has had their turn all the same.
  if (current && !drawn.includes(current)) drawn.push(current);
  return {
    currentId: current,
    drawnIds: drawn.slice(-MAX_DRAWN_SPEAKERS),
    round: typeof round === 'number' && Number.isInteger(round) && round >= 1 ? round : 1,
  };
};

/**
 * Who can be drawn at all: the session's participants connected right now and
 * not marked as having left, the facilitator included, in the order listed.
 * Someone connected whom the session does not list yet is not drawn: no screen
 * could name them.
 */
export const drawableIds = (
  participants: ReadonlyArray<{ id: string }>,
  leftUsers: readonly string[] | undefined,
  connectedUsers: ReadonlySet<string>
): string[] => {
  const left = new Set(leftUsers ?? []);
  return participants.filter(person => connectedUsers.has(person.id) && !left.has(person.id)).map(person => person.id);
};

/** The people the next draw picks from: those connected who have not had a turn in this round. */
export const remainingSpeakers = (draw: SpeakerDraw | null, eligibleIds: readonly string[]): string[] => {
  const drawn = new Set(draw?.drawnIds ?? []);
  return uniqueIds(eligibleIds).filter(id => !drawn.has(id));
};

/**
 * The draw after one more person is drawn. When everyone connected has had a
 * turn, a new round starts, and its first draw is not the person who just
 * answered (unless they are alone). With nobody connected, nothing changes.
 */
export const drawNextSpeaker = (
  previous: unknown,
  eligibleIds: readonly string[],
  random: () => number = Math.random
): SpeakerDraw | null => {
  const current = readSpeakerDraw(previous);
  const eligible = uniqueIds(eligibleIds);
  if (eligible.length === 0) return current;

  let base: SpeakerDraw = current ?? { currentId: null, drawnIds: [], round: 1 };
  let pool = remainingSpeakers(base, eligible);
  if (pool.length === 0) {
    base = { currentId: null, drawnIds: [], round: base.round + 1 };
    const others = eligible.filter(id => id !== current?.currentId);
    pool = others.length > 0 ? others : eligible;
  }
  const picked = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  return {
    currentId: picked,
    drawnIds: [...base.drawnIds, picked].slice(-MAX_DRAWN_SPEAKERS),
    round: base.round,
  };
};

/** Starting over: no name on anyone's screen, nobody has had a turn, in a round of its own. */
export const clearSpeakerDraw = (previous: unknown): SpeakerDraw => ({
  currentId: null,
  drawnIds: [],
  round: (readSpeakerDraw(previous)?.round ?? 0) + 1,
});

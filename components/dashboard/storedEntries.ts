/**
 * The lists and maps of a team record as the server answered them, read
 * without trusting their shape: the Dashboard reads every session's actions,
 * cards, groups, dimensions and ratings on every render, and one session that
 * misses a list, or holds an entry that is not an object, threw in its body
 * and took the whole Dashboard down for every member — its delete button with
 * it. The persist routes now store the lists every screen reads
 * (server/services/persistedSessionGuard.js, docs/agents/data-persistence.md
 * → *Session persists*); these readers keep a record stored before them, or
 * by any other path, readable.
 */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The entries of a stored list: anything but a list reads as an empty one,
 * and an entry that is not a plain object is skipped. Typed as the record's
 * types say; read as the record may hold.
 */
export const entriesOf = <T extends object>(list: readonly (T | null | undefined)[] | null | undefined): T[] =>
  Array.isArray(list) ? list.filter((entry): entry is T => isRecord(entry)) : [];

/** A stored map: anything but a plain object reads as an empty one. */
export const recordOf = <T>(map: Record<string, T> | null | undefined): Record<string, T> =>
  isRecord(map) ? (map as Record<string, T>) : {};

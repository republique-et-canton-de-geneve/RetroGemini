import type { SessionKudos, SessionPoll, SessionToolFields } from '../../../types';
import { readKudos } from '../../../utils/kudos.js';
import { answerOf, pollPlace, readPolls } from '../../../utils/polls.js';

/**
 * Kudos and quick polls in the own-change ledger (mergeRemoteSession.ts,
 * docs/agents/realtime.md, docs/agents/session-tools.md): one slice per own
 * new kudos, per own new poll, per own answer, per poll whose results the
 * viewer showed or hid, per poll they closed or deleted (its author or the
 * facilitator), and the facilitator's kudos switch.
 * `registerOwnRetroChanges` and `registerOwnHealthCheckChanges` claim them
 * through `registerOwnToolChanges`; both merges re-apply them through
 * `mergeOwnToolChanges`, which only ever touches what the viewer did.
 *
 * Four rules decide a race:
 *  - a poll someone else deleted is never brought back by a control the
 *    viewer had claimed on it, and a poll the viewer deleted is taken out of a
 *    broadcast that still carries it;
 *  - closing is final: a broadcast that closed the poll keeps it closed
 *    whatever control the viewer re-applies, and the viewer's answer is no
 *    longer re-applied to it; and a broadcast older than the state on screen
 *    (several pods) never reopens a poll the screen holds closed, whoever
 *    closed it. The server holds the newer state then, so nothing is re-sent
 *    for it, as for the review summary in mergeRemoteSession.ts;
 *  - a close says nothing of the results: every poll starts with them shown,
 *    and a close re-applied with them showed again what someone else had
 *    hidden at the same moment;
 *  - a poll that goes with its card is not claimed, as a card's deletion is
 *    not: a refused write brings the card back, and the poll asked with it
 *    must come back too (cardExtras.ts, `deleteCard`).
 */

const kudosKey = (kudosId: string) => `kudos:${kudosId}`;
const pollKey = (pollId: string) => `poll:${pollId}`;
const answerKey = (pollId: string) => `pollAnswer:${pollId}`;
const revealKey = (pollId: string) => `pollReveal:${pollId}`;
const controlKey = (pollId: string) => `pollControl:${pollId}`;
const KUDOS_SWITCH_KEY = 'kudosSwitch';

type ToolSession = SessionToolFields & {
  settings?: { kudosDisabled?: boolean } | null;
  /** A retrospective's cards: whether a poll went with the card it was asked on. */
  tickets?: unknown;
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const idOf = (entry: unknown): string | undefined =>
  (isPlainObject(entry) && typeof entry.id === 'string' ? entry.id : undefined);

// What the author or the facilitator controls on a poll, an absent flag read as `false`.
const sameResults = (a: Partial<SessionPoll>, b: Partial<SessionPoll>) => (a.revealed === true) === (b.revealed === true);
const sameClose = (a: Partial<SessionPoll>, b: Partial<SessionPoll>) => (a.closed === true) === (b.closed === true);

const holdsCard = (session: ToolSession, ticketId: string): boolean =>
  Array.isArray(session.tickets) && session.tickets.some((entry) => idOf(entry) === ticketId);

// Whether this change took the poll away with the card it was asked on.
const wentWithItsCard = (poll: SessionPoll, before: ToolSession, after: ToolSession): boolean => {
  const place = pollPlace(poll);
  return !!place && 'ticketId' in place && holdsCard(before, place.ticketId) && !holdsCard(after, place.ticketId);
};

const switchOf = (session: ToolSession): boolean | undefined =>
  (isPlainObject(session.settings) && typeof session.settings.kudosDisabled === 'boolean' ? session.settings.kudosDisabled : undefined);

/**
 * Drops the kudos switch's claim: the merges call it once the viewer no longer
 * facilitates the session, as they drop the agreement decisions'. The switch is
 * facilitator-only (sessionGuard.js) and the server puts it back whenever this
 * user writes it.
 */
export const dropFacilitatorToolClaims = (ledger: Map<string, unknown>) => {
  ledger.delete(KUDOS_SWITCH_KEY);
};

/** Claims the kudos and poll slices one local change touched. */
export const registerOwnToolChanges = (
  before: ToolSession,
  after: ToolSession,
  userId: string,
  claim: (key: string) => void
) => {
  const knownKudos = new Set(readKudos(before.kudos).map((entry: SessionKudos) => entry.id));
  for (const entry of readKudos(after.kudos) as SessionKudos[]) {
    if (!knownKudos.has(entry.id) && entry.fromId === userId) claim(kudosKey(entry.id));
  }

  const previous = new Map((readPolls(before.polls) as SessionPoll[]).map((poll) => [poll.id, poll]));
  const next = new Map((readPolls(after.polls) as SessionPoll[]).map((poll) => [poll.id, poll]));
  for (const [id, poll] of next) {
    const was = previous.get(id);
    if (!was) {
      if (poll.authorId === userId) claim(pollKey(id));
    } else {
      if (!sameResults(was, poll)) claim(revealKey(id));
      if (!sameClose(was, poll)) claim(controlKey(id));
    }
    if (answerOf(was, userId) !== answerOf(poll, userId)) claim(answerKey(id));
  }
  // Deleted by this change, on its own: the viewer is its author or the facilitator.
  for (const [id, poll] of previous) {
    if (!next.has(id) && !wentWithItsCard(poll, before, after)) claim(controlKey(id));
  }

  if (switchOf(before) !== switchOf(after)) claim(KUDOS_SWITCH_KEY);
};

/**
 * Re-applies the viewer's claimed kudos and poll slices from `prev` onto
 * `merged` (built from the broadcast). `wins(key, matches)` is the ledger's own
 * rule (`ownValueWins`): `matches` says the broadcast already agrees, which
 * settles the claim. `older` says the broadcast is older than `prev`
 * (`isOlderState`): a poll `prev` holds closed then stays closed. Returns
 * whether anything was re-applied, which a poll kept closed is not.
 */
export const mergeOwnToolChanges = (
  merged: ToolSession,
  prev: ToolSession,
  userId: string,
  wins: (key: string, matches: boolean) => boolean,
  older = false
): boolean => {
  let changed = false;

  // --- My kudos the broadcast does not carry yet.
  const incomingKudos: unknown[] = Array.isArray(merged.kudos) ? merged.kudos : [];
  const carried = new Set(incomingKudos.map(idOf));
  const missingKudos = (readKudos(prev.kudos) as SessionKudos[]).filter(
    (entry) => entry.fromId === userId && wins(kudosKey(entry.id), carried.has(entry.id))
  );
  if (missingKudos.length) {
    merged.kudos = [...(incomingKudos as SessionKudos[]), ...missingKudos];
    changed = true;
  }

  // --- Polls.
  const mine = new Map((readPolls(prev.polls) as SessionPoll[]).map((poll) => [poll.id, poll]));
  const incomingPolls: unknown[] = Array.isArray(merged.polls) ? merged.polls : [];
  let pollsChanged = false;
  let keptClosed = false;

  // A poll this screen no longer holds but the broadcast does: either new from
  // someone else (no claim: kept) or deleted here (claimed: taken out).
  let polls = incomingPolls.filter((entry) => {
    const id = idOf(entry);
    if (id === undefined || mine.has(id)) return true;
    if (!wins(controlKey(id), false)) return true;
    pollsChanged = true;
    return false;
  });

  // My new polls the broadcast does not carry yet.
  const present = new Set(polls.map(idOf));
  for (const own of mine.values()) {
    if (own.authorId !== userId) continue;
    if (wins(pollKey(own.id), present.has(own.id))) {
      polls = [...polls, own];
      pollsChanged = true;
    }
  }

  // What I controlled, and my answer, on the polls both hold.
  polls = polls.map((entry) => {
    const id = idOf(entry);
    const own = id === undefined ? undefined : mine.get(id);
    if (!own || !isPlainObject(entry) || id === undefined) return entry;
    let next: Record<string, unknown> = entry;
    if (wins(revealKey(id), sameResults(own, entry as Partial<SessionPoll>))) {
      next = { ...next, revealed: own.revealed === true };
      pollsChanged = true;
    }
    if (wins(controlKey(id), sameClose(own, entry as Partial<SessionPoll>))) {
      next = { ...next, closed: true };
      pollsChanged = true;
    }
    // Closing is final: a broadcast older than the screen's state never
    // reopens a poll, whoever closed it.
    if (older && own.closed === true && next.closed !== true) {
      next = { ...next, closed: true };
      keptClosed = true;
    }
    const ownAnswer = answerOf(own, userId);
    const shownAnswer = answerOf(entry, userId);
    if (entry.closed === true) {
      // Closed by the broadcast: answers are over, the claim is settled.
      wins(answerKey(id), true);
    } else if (wins(answerKey(id), ownAnswer === shownAnswer)) {
      const answers = { ...(isPlainObject(entry.answers) ? entry.answers : {}) };
      if (ownAnswer === undefined) delete answers[userId];
      else answers[userId] = ownAnswer;
      next = { ...next, answers };
      pollsChanged = true;
    }
    return next;
  });

  if (pollsChanged || keptClosed) merged.polls = polls as SessionPoll[];
  if (pollsChanged) changed = true;

  // --- The facilitator's kudos switch.
  const ownSwitch = switchOf(prev);
  if (wins(KUDOS_SWITCH_KEY, switchOf(merged) === ownSwitch)) {
    const settings: Record<string, unknown> = { ...(isPlainObject(merged.settings) ? merged.settings : {}) };
    if (ownSwitch === undefined) delete settings.kudosDisabled;
    else settings.kudosDisabled = ownSwitch;
    merged.settings = settings as ToolSession['settings'];
    changed = true;
  }

  return changed;
};

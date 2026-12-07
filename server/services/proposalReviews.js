// The AI's check of every action added in a session (49.0).
//
// As soon as anyone adds an action — a proposal in Discuss, in the ROTI
// follow-up or in a health check, or an action the facilitator adds directly —
// the server asks the AI whether it is one, and stores the answer on the
// action (`aiReview`, read through utils/actionCheck.js). Every screen draws
// it. Before 49.0 only the facilitator could ask, from their own screen, and an
// inattentive facilitator let actions through that were none.
//
// Only the server writes the field. `actions` is not a protected session field:
// every client writes whole actions, so a check written by any of them would be
// shown to the whole team as the AI's words. `keepStoredChecks` therefore runs
// on every `update-session` write, the facilitator's included, before the save.
//
// How a text gets its check, with no screen involved (a screen that started
// the analysis would lose it with a reload):
//
//   update-session write ─▶ keepStoredChecks ─▶ claim: each due action stamped
//   pending { key, at, claim } in this same write ─▶ saveSessionState (CAS: one
//   writer, one pod holds a claim) ─▶ ack ─▶ start, detached: buildCheckContext
//   ─▶ aiService.checkAction (≤ 90 s) ─▶ livePatch: fillClaim writes done or
//   failed, only into its own claim of the same text ─▶ the room gets it. The
//   outcomes of one session go one patch at a time, those ready together.
//
// The state of one action's check:
//
//   (none) ─ due, claimed in a write ─▶ pending ─ run answered ─▶ done
//                                          │  └─ run failed ─▶ failed
//                                          └─ 2 min, a write (the pod is gone) ─▶ pending again
//   failed ─ 2 min, a write ─▶ pending;   any state ─ text changed ─▶ due again
//
// A stale or degraded write starts no run: its claims were not saved (stale),
// or the live session cannot be patched (degraded); a later write claims the
// text again once the claim is two minutes old. There is no cost bound on
// purpose (owner's decision D12, docs/agents/api.md).

import { randomBytes } from 'crypto';
import { valuesEqual } from './sessionGuard.js';
import { createRepeatCoalescer } from './logCoalescer.js';
import {
  ACTION_CHECK_REASON_MAX_LENGTH,
  actionTextKey,
  isActionCheckVerdict,
  normaliseActionText,
  readActionCheck
} from '../../utils/actionCheck.js';
import { cutCodeUnits } from '../../utils/textCut.js';

/** The time limits of the automatic check (owner's decision D12). */
const ACTION_CHECK_TIMING = Object.freeze({
  // A claim in progress lives this long; a later write may then claim the
  // text again (the pod that held it was restarted, or its run was lost).
  claimLifetimeMs: 2 * 60 * 1000,
  // A failed check is tried again this long after the failure, on a write.
  retryAfterMs: 2 * 60 * 1000,
  // A run that has no answer by then is a failure.
  runDeadlineMs: 90 * 1000,
  // The super admin's AI switch is read at most this often per pod.
  aiSwitchCacheMs: 30 * 1000
});

// What the AI may be handed about one action: the limits of the 48.0 review
// route (`/api/ai/review-actions`), which reads them from here too.
const REVIEW_LIMITS = Object.freeze({
  proposals: 20,
  proposalChars: 500,
  cards: 30,
  cardChars: 1000,
  comments: 10,
  commentChars: 500,
  otherTopics: 30,
  topicChars: 500,
  otherTopicChars: 200,
  retroNameChars: 200
});

// The link of a proposal made after the ROTI vote, to improve the team's
// sessions (components/session/retroConstants.ts → ROTI_FOLLOW_UP_LINK_ID;
// `__tests__/proposalReviews.test.ts` keeps the two equal).
const ROTI_FOLLOW_UP_LINK = '__roti_follow_up__';

const isPlainObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const asArray = (value) => (Array.isArray(value) ? value : []);
const hasCheck = (action) => hasOwn(action, 'aiReview') && action.aiReview != null;

/**
 * The write as it may be saved: each action keeps exactly the check the stored
 * state holds for it (the same id), and an action the stored state holds
 * without one, or does not hold, is saved without one. With nothing stored —
 * the session's first write — no check is kept. Answers `{ blob, changed }`;
 * `blob` is the very object given when nothing changed, a copy otherwise (the
 * given blob is never modified). Total: it reads any blob without throwing.
 *
 * @param {unknown} incoming
 * @param {unknown} stored
 * @returns {{ blob: any, changed: boolean }}
 */
const keepStoredChecks = (incoming, stored) => {
  if (!isPlainObject(incoming) || !Array.isArray(incoming.actions)) return { blob: incoming, changed: false };

  const storedChecks = new Map();
  if (isPlainObject(stored) && Array.isArray(stored.actions)) {
    for (const action of stored.actions) {
      if (isPlainObject(action) && typeof action.id === 'string' && hasCheck(action)) {
        storedChecks.set(action.id, action.aiReview);
      }
    }
  }

  let changed = false;
  const actions = incoming.actions.map((action) => {
    if (!isPlainObject(action)) return action;
    const storedCheck = typeof action.id === 'string' ? storedChecks.get(action.id) : undefined;
    if (storedCheck === undefined) {
      if (!hasCheck(action)) return action;
      changed = true;
      const { aiReview: _notTheServers, ...rest } = action;
      return rest;
    }
    if (hasCheck(action) && valuesEqual(action.aiReview, storedCheck)) return action;
    changed = true;
    return { ...action, aiReview: storedCheck };
  });

  return changed ? { blob: { ...incoming, actions }, changed } : { blob: incoming, changed };
};

/**
 * The actions as the team record stores them: without any AI check. A check
 * lives in the live session, where the server writes it; a team-record persist
 * carries a whole session blob from any participant's client, so a check it
 * holds was not the server's. Total: anything but an array is returned as is.
 *
 * @param {unknown} actions
 * @returns {unknown}
 */
const withoutChecks = (actions) => {
  if (!Array.isArray(actions)) return actions;
  return actions.map((action) => {
    if (!isPlainObject(action) || !hasOwn(action, 'aiReview')) return action;
    const { aiReview: _sessionOnly, ...rest } = action;
    return rest;
  });
};

// --- The claim: which actions need a check, stamped in the write ----------

/**
 * Whether the session's facilitator left the automatic check on (the session
 * setting `aiActionReview`, on unless set to false).
 *
 * @param {unknown} session
 */
const isAutoCheckOn = (session) =>
  !isPlainObject(session) || !isPlainObject(session.settings) || session.settings.aiActionReview !== false;

/**
 * Whether `action` needs a check at time `now`: a proposal or an action added
 * in the session (`type` 'proposal' or 'new'), not rejected, with words, and no
 * check for its text — or one in progress for longer than a claim lives, or a
 * failure older than the retry delay.
 *
 * @param {unknown} action
 * @param {number} now
 * @param {{ claimLifetimeMs: number, retryAfterMs: number }} [timing]
 */
const isCheckDue = (action, now, timing = ACTION_CHECK_TIMING) => {
  if (!isPlainObject(action) || typeof action.id !== 'string' || action.id === '') return false;
  if (action.type !== 'proposal' && action.type !== 'new') return false;
  if (action.rejected === true || !normaliseActionText(action.text)) return false;
  const check = readActionCheck(action.aiReview);
  if (!check || check.key !== actionTextKey(action.text)) return true;
  if (check.state === 'done') return false;
  const at = check.at === null ? Number.NaN : Date.parse(check.at);
  if (!Number.isFinite(at)) return true;
  return now - at >= (check.state === 'pending' ? timing.claimLifetimeMs : timing.retryAfterMs);
};

const hasDueCheck = (blob, now, timing) =>
  isPlainObject(blob) && Array.isArray(blob.actions) && isAutoCheckOn(blob) &&
  blob.actions.some((action) => isCheckDue(action, now, timing));

/**
 * The write with each due action stamped in progress, with a claim of its own:
 * `{ blob, claims: [{ actionId, key, claim }] }`. `blob` is the very object
 * given when nothing is due. Total.
 *
 * @param {unknown} blob
 * @param {{ now: number, newClaim: () => string, timing?: { claimLifetimeMs: number, retryAfterMs: number } }} options
 */
const claimDueChecks = (blob, { now, newClaim, timing = ACTION_CHECK_TIMING }) => {
  if (!hasDueCheck(blob, now, timing)) return { blob, claims: [] };
  const at = new Date(now).toISOString();
  const claims = [];
  const claimed = new Set();
  const actions = blob.actions.map((action) => {
    if (!isCheckDue(action, now, timing) || claimed.has(action.id)) return action;
    claimed.add(action.id);
    const claim = { actionId: action.id, key: actionTextKey(action.text), claim: newClaim() };
    claims.push(claim);
    return { ...action, aiReview: { state: 'pending', key: claim.key, at, claim: claim.claim } };
  });
  return { blob: { ...blob, actions }, claims };
};

/**
 * What a run writes into the live session: its outcome (`{ state: 'done',
 * verdict, reason }` or `{ state: 'failed' }`) on the action, only while the
 * action still holds this very claim for this very text. `null` otherwise —
 * another claim holds the text, the text changed, the action is gone.
 *
 * @param {unknown} current
 * @param {{ actionId: string, key: string, claim: string }} claim
 * @param {{ state: 'done', verdict: string, reason: string } | { state: 'failed' }} outcome
 * @param {string} at
 */
const fillClaim = (current, { actionId, key, claim }, outcome, at) => {
  if (!isPlainObject(current) || !Array.isArray(current.actions)) return null;
  let filled = false;
  const actions = current.actions.map((action) => {
    if (filled || !isPlainObject(action) || action.id !== actionId) return action;
    const check = readActionCheck(action.aiReview);
    if (!check || check.state !== 'pending' || check.claim !== claim || check.key !== key) return action;
    if (actionTextKey(action.text) !== key) return action;
    filled = true;
    const aiReview = outcome.state === 'done'
      ? { state: 'done', key, at, verdict: outcome.verdict, reason: outcome.reason }
      : { state: 'failed', key, at };
    return { ...action, aiReview };
  });
  return filled ? { ...current, actions } : null;
};

// --- The context: what the AI reads about one action ----------------------

const boundedText = (value, max) => (typeof value === 'string' ? cutCodeUnits(value.trim(), max) : '');

/** The cards of a retro topic as the AI reads them: text and comments, never an author. */
const cardsOf = (tickets) => tickets
  .filter((ticket) => isPlainObject(ticket) && boundedText(ticket.text, REVIEW_LIMITS.cardChars))
  .slice(0, REVIEW_LIMITS.cards)
  .map((ticket) => ({
    text: boundedText(ticket.text, REVIEW_LIMITS.cardChars),
    comments: asArray(ticket.comments)
      .filter((comment) => isPlainObject(comment) && boundedText(comment.text, REVIEW_LIMITS.commentChars))
      .slice(0, REVIEW_LIMITS.comments)
      .map((comment) => boundedText(comment.text, REVIEW_LIMITS.commentChars))
  }));

/** The Discuss topics of a retro, as its screen orders them: most votes first. */
const discussTopics = (session) => {
  const topics = [];
  for (const ticket of asArray(session.tickets)) {
    if (isPlainObject(ticket) && typeof ticket.id === 'string' && !ticket.groupId) {
      topics.push({ id: ticket.id, title: ticket.text, votes: asArray(ticket.votes).length });
    }
  }
  for (const group of asArray(session.groups)) {
    if (isPlainObject(group) && typeof group.id === 'string') {
      topics.push({ id: group.id, title: group.title, votes: asArray(group.votes).length });
    }
  }
  return topics.sort((a, b) => b.votes - a.votes);
};

const titles = (topics) => topics
  .map((topic) => boundedText(topic.title, REVIEW_LIMITS.otherTopicChars))
  .filter(Boolean)
  .slice(0, REVIEW_LIMITS.otherTopics);

const columnTitle = (session, colId) => {
  const column = asArray(session.columns).find((candidate) => isPlainObject(candidate) && candidate.id === colId);
  const title = column ? boundedText(column.title, REVIEW_LIMITS.otherTopicChars) : '';
  return title ? { column: title } : {};
};

const retroTopic = (session, link) => {
  if (link === ROTI_FOLLOW_UP_LINK) return { topic: { kind: 'follow_up' }, cards: [], otherTopics: [] };
  const topics = discussTopics(session);
  const others = titles(topics.filter((topic) => topic.id !== link));
  const group = link === null ? null : asArray(session.groups).find((candidate) => isPlainObject(candidate) && candidate.id === link);
  if (group) {
    const tickets = asArray(session.tickets).filter((ticket) => isPlainObject(ticket) && ticket.groupId === link);
    return {
      topic: { kind: 'group', title: boundedText(group.title, REVIEW_LIMITS.topicChars), ...columnTitle(session, group.colId) },
      cards: cardsOf(tickets),
      otherTopics: others
    };
  }
  const ticket = link === null ? null : asArray(session.tickets).find((candidate) => isPlainObject(candidate) && candidate.id === link);
  if (ticket) {
    return {
      topic: { kind: 'card', title: boundedText(ticket.text, REVIEW_LIMITS.topicChars), ...columnTitle(session, ticket.colId) },
      cards: cardsOf([ticket]),
      otherTopics: others
    };
  }
  return { topic: { kind: 'none' }, cards: [], otherTopics: others };
};

const healthCheckTopic = (session, link) => {
  if (link === ROTI_FOLLOW_UP_LINK) return { topic: { kind: 'follow_up' }, cards: [], otherTopics: [] };
  const dimensions = asArray(session.dimensions).filter((dimension) => isPlainObject(dimension));
  const others = titles(dimensions.filter((dimension) => dimension.id !== link).map((dimension) => ({ title: dimension.name })));
  const dimension = link === null ? null : dimensions.find((candidate) => candidate.id === link);
  if (!dimension) return { topic: { kind: 'none' }, cards: [], otherTopics: others };
  // What the team wrote when rating this dimension, as the cards of the topic.
  const remarks = [];
  if (isPlainObject(session.ratings)) {
    for (const byDimension of Object.values(session.ratings)) {
      if (!isPlainObject(byDimension) || !hasOwn(byDimension, link)) continue;
      const rating = byDimension[link];
      if (isPlainObject(rating)) remarks.push({ text: rating.comment });
    }
  }
  return {
    topic: {
      kind: 'dimension',
      title: boundedText(dimension.name, REVIEW_LIMITS.topicChars),
      good: boundedText(dimension.goodDescription, REVIEW_LIMITS.topicChars),
      bad: boundedText(dimension.badDescription, REVIEW_LIMITS.topicChars)
    },
    cards: cardsOf(remarks),
    otherTopics: others
  };
};

/**
 * The session's language for what the AI writes onto it: a retro's template
 * language (English for one from before it, or in a language this release does
 * not know); a health check's built-in template's, and none (`null`, the
 * action's own language) for a team's own template.
 */
const contentLanguage = (session, isHealthCheck) => {
  if (!isHealthCheck) return session.templateLanguage === 'fr' ? 'fr' : 'en';
  if (session.templateId === 'team_health_fr') return 'fr';
  if (session.templateId === 'team_health_en') return 'en';
  return null;
};

/**
 * What the AI reads about one action of a stored session: the session, the
 * topic the action is linked to (a Discuss card or group, a health check
 * dimension, the ROTI follow-up, or none) with what the team wrote on it, the
 * other topics and the topic's other proposals for context, and the action.
 * Bounded as REVIEW_LIMITS says; never an author's name. `null` for an action
 * the session does not hold, or one with no words. Total.
 *
 * @param {unknown} session
 * @param {unknown} actionId
 */
const buildCheckContext = (session, actionId) => {
  if (!isPlainObject(session) || !Array.isArray(session.actions)) return null;
  const action = session.actions.find((candidate) => isPlainObject(candidate) && candidate.id === actionId);
  if (!action || typeof action.id !== 'string' || !normaliseActionText(action.text)) return null;

  const isHealthCheck = Array.isArray(session.dimensions);
  const link = typeof action.linkedTicketId === 'string' ? action.linkedTicketId : null;
  const { topic, cards, otherTopics } = isHealthCheck ? healthCheckTopic(session, link) : retroTopic(session, link);
  const otherProposals = link === null
    ? []
    : session.actions
      .filter((other) => isPlainObject(other) && other !== action && other.id !== action.id &&
        other.linkedTicketId === link && boundedText(other.text, REVIEW_LIMITS.proposalChars))
      .slice(0, REVIEW_LIMITS.proposals)
      .map((other) => boundedText(other.text, REVIEW_LIMITS.proposalChars));

  return {
    sessionKind: isHealthCheck ? 'healthcheck' : 'retrospective',
    sessionName: boundedText(session.name, REVIEW_LIMITS.retroNameChars),
    language: contentLanguage(session, isHealthCheck),
    topic,
    cards,
    otherTopics,
    otherProposals,
    action: { id: action.id, text: boundedText(action.text, REVIEW_LIMITS.proposalChars), accepted: action.type === 'new' }
  };
};

// --- The service: the claim before the save, the run after the answer -----

const withDeadline = (run, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`no answer within ${Math.round(ms / 1000)} s`)), ms);
  if (typeof timer?.unref === 'function') timer.unref();
  Promise.resolve()
    .then(run)
    .then((value) => { clearTimeout(timer); resolve(value); }, (err) => { clearTimeout(timer); reject(err); });
});

/**
 * The automatic check, as the socket handlers use it (`server.js` wires it):
 *
 *  - `claim(blob)`, before the save: the write with its due actions claimed,
 *    `{ blob, claims }`. The AI switch is read only when an action is due, at
 *    most once per `aiSwitchCacheMs`; AI off or unreadable claims nothing.
 *  - `start(sessionId, savedState, claims)`, after the answer: runs each claim
 *    detached, writes its outcome with `livePatch` (createLiveSessionPatch),
 *    one patch at a time per session with the outcomes ready by then, and
 *    answers a promise that settles once every run has, for the tests.
 *  - `forgetAiSwitch()`, once the super-admin saved the AI settings on this
 *    pod (superAdminRoutes.js): the next due write reads the switch again, so
 *    turning AI on or off applies at once here, within the cache elsewhere.
 *
 * Neither throws, nor rejects: the write path calls `claim` before its answer
 * and `start` after it.
 *
 * @typedef {{ actionId: string, key: string, claim: string }} CheckClaim
 * @typedef {{
 *   claim: <T>(blob: T) => Promise<{ blob: T, claims: CheckClaim[] }>,
 *   start: (sessionId: string, savedState: unknown, claims: unknown) => Promise<void>,
 *   forgetAiSwitch: () => void
 * }} ProposalReviews
 * @param {{
 *   aiService: { getAiSettings: () => Promise<unknown>, checkAction: (context: unknown) => Promise<unknown> },
 *   livePatch: (patch: { teamId: unknown, sessionId: string, purpose: string, mutate: (current: unknown) => unknown }) => Promise<unknown>,
 *   now?: () => number,
 *   newClaim?: () => string,
 *   runDeadlineMs?: number,
 *   aiSwitchCacheMs?: number,
 *   log?: { warn: (line: string) => void }
 * }} options
 * @returns {ProposalReviews}
 */
const createProposalReviews = ({
  aiService,
  livePatch,
  now = Date.now,
  newClaim = () => randomBytes(6).toString('base64url'),
  runDeadlineMs = ACTION_CHECK_TIMING.runDeadlineMs,
  aiSwitchCacheMs = ACTION_CHECK_TIMING.aiSwitchCacheMs,
  log = console
}) => {
  // An AI outage fails every check it is asked: one line per window, not one
  // per action (logCoalescer.js).
  const failures = createRepeatCoalescer({ emit: (_level, line) => log.warn(line) });
  const reportFailure = (sessionId, err) => {
    const detail = err?.message || String(err);
    failures.report({
      group: 'ai-check',
      key: 'failed',
      message: `[Server] AI check of an action in session ${JSON.stringify(sessionId)} failed: ${detail}`,
      label: '[Server] AI check of an action failed'
    });
  };

  let aiSwitch = { on: false, readAt: Number.NEGATIVE_INFINITY };
  const isAiOn = async () => {
    if (now() - aiSwitch.readAt < aiSwitchCacheMs) return aiSwitch.on;
    let on = false;
    try {
      on = !!(await aiService.getAiSettings());
    } catch (err) {
      reportFailure(null, err);
    }
    aiSwitch = { on, readAt: now() };
    return on;
  };

  const claim = async (blob) => {
    try {
      if (!hasDueCheck(blob, now(), ACTION_CHECK_TIMING)) return { blob, claims: [] };
      if (!(await isAiOn())) return { blob, claims: [] };
      return claimDueChecks(blob, { now: now(), newClaim });
    } catch (err) {
      reportFailure(null, err);
      return { blob, claims: [] };
    }
  };

  // The outcomes of one session are written one patch at a time. A burst of
  // actions is answered at about the same moment: one patch per outcome, all
  // read from the same revision, would lose the compare-and-swap to each other
  // and exhaust the patch's attempts, leaving the losers pending until the
  // claim expires. So the outcomes that are ready while a patch is in flight go
  // together into the next one. A session's queue exists only while it drains.
  /** @type {Map<string, { waiting: Array<{ teamId: unknown, held: CheckClaim, outcome: object, done: () => void }> }>} */
  const queues = new Map();

  const drain = async (sessionId, queue) => {
    while (queue.waiting.length > 0) {
      const { teamId } = queue.waiting[0];
      const batch = queue.waiting.filter((item) => item.teamId === teamId);
      queue.waiting = queue.waiting.filter((item) => item.teamId !== teamId);
      try {
        await livePatch({
          teamId,
          sessionId,
          purpose: 'AI check',
          mutate: (current) => {
            const at = new Date(now()).toISOString();
            let next = null;
            for (const item of batch) next = fillClaim(next ?? current, item.held, item.outcome, at) ?? next;
            return next;
          }
        });
      } catch (err) {
        reportFailure(sessionId, err);
      }
      for (const item of batch) item.done();
    }
    queues.delete(sessionId);
  };

  const fillLater = (sessionId, teamId, held, outcome) => new Promise((done) => {
    const item = { teamId, held, outcome, done };
    const queue = queues.get(sessionId);
    if (queue) {
      queue.waiting.push(item);
      return;
    }
    const fresh = { waiting: [item] };
    queues.set(sessionId, fresh);
    void drain(sessionId, fresh);
  });

  const runOne = async (sessionId, saved, held) => {
    let outcome = { state: 'failed' };
    try {
      const context = buildCheckContext(saved, held.actionId);
      if (context) {
        const answer = await withDeadline(() => aiService.checkAction(context), runDeadlineMs);
        if (isPlainObject(answer) && isActionCheckVerdict(answer.verdict)) {
          const reason = typeof answer.reason === 'string' ? cutCodeUnits(answer.reason, ACTION_CHECK_REASON_MAX_LENGTH) : '';
          outcome = { state: 'done', verdict: answer.verdict, reason };
        }
      }
    } catch (err) {
      reportFailure(sessionId, err);
    }
    await fillLater(sessionId, saved.teamId, held, outcome);
  };

  const start = (sessionId, savedState, claims) => {
    try {
      if (!isPlainObject(savedState) || !Array.isArray(claims) || claims.length === 0) return Promise.resolve();
      const held = claims.filter((entry) => isPlainObject(entry) && typeof entry.actionId === 'string' &&
        typeof entry.key === 'string' && typeof entry.claim === 'string');
      return Promise.allSettled(held.map((entry) => runOne(sessionId, savedState, entry))).then(() => undefined);
    } catch (err) {
      reportFailure(sessionId, err);
      return Promise.resolve();
    }
  };

  const forgetAiSwitch = () => {
    aiSwitch = { on: false, readAt: Number.NEGATIVE_INFINITY };
  };

  return { claim, start, forgetAiSwitch };
};

/**
 * The default of the socket handlers' test harnesses: no claim, no run.
 * @type {ProposalReviews}
 */
const NO_OP_PROPOSAL_REVIEWS = Object.freeze({
  claim: async (blob) => ({ blob, claims: [] }),
  start: () => Promise.resolve(),
  forgetAiSwitch: () => {}
});

export {
  ACTION_CHECK_TIMING,
  NO_OP_PROPOSAL_REVIEWS,
  REVIEW_LIMITS,
  ROTI_FOLLOW_UP_LINK,
  buildCheckContext,
  claimDueChecks,
  createProposalReviews,
  fillClaim,
  isAutoCheckOn,
  isCheckDue,
  keepStoredChecks,
  withoutChecks
};

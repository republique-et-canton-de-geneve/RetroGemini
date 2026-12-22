import { randomBytes } from 'crypto';
import { rateLimit } from 'express-rate-limit';
import { credentialOf, opensFacilitatorSeat } from '../services/facilitatorSeat.js';
import {
  AGREEMENTS_MAX_ACTIVE,
  AGREEMENTS_MAX_STORED,
  AGREEMENT_SOURCE_KINDS,
  cleanAgreementSourceName,
  cleanAgreementText,
  isAgreementId,
  readAgreements,
  sessionAgreementMirror
} from '../../utils/agreements.js';
import { NO_OP_LIVE_SESSION_PATCH } from '../services/liveSessionRename.js';

/**
 * The team's working agreements (docs/agents/agreements.md): the only writers
 * of the team record's `agreements` list. `/update` ignores the list
 * (`OWNED_LIST_FIELDS`), and the routes that persist a session never touch it.
 *
 * Each write is one `atomicUpdateTeam`, decided against the record as it is
 * under the lock. Who may write: the facilitator seat — the team password, or
 * a session token minted by the password or by a facilitator's single sign-on
 * link — takes every action; the member a session names as its facilitator
 * (51.0), who may hold an invitation link or a participant's single sign-on
 * link, only adds, from that session. An invitation link never
 * acts for the team's own facilitator. Not a privileged action
 * (docs/agents/audit-trail.md): an agreement is team content, like a template
 * or an action.
 *
 * After answering, best-effort, the session the request named and the newest
 * in progress of each kind are given the new list (`teamAgreements`), through
 * the session compare-and-swap, so everyone in them sees the change at once;
 * an acceptance also records the decision on the proposal it came from
 * (`agreementDecisions`). Both are facilitator-only session fields
 * (sessionGuard.js). Two writes close together can leave a session's copy one
 * write behind (docs/agents/agreements.md, *Stated residuals*).
 */

const SESSION_ID_MAX_LENGTH = 128;
// A team runs a few sessions at a time; a record holding more in progress is
// stale, and telling the newest ones of each kind is enough.
const LIVE_SESSIONS_TOLD = 10;

// A session id is stored as an agreement's `source.id`, so it keeps the rule
// of every text in the team record: no control character and no half a
// character (a lone surrogate). PostgreSQL's `::jsonb` refuses the escapes
// Node writes for a NUL and a lone surrogate, and one such row fails every
// read that projects the team records (docs/agents/data-persistence.md).
const isWellFormedId = (value) => {
  // By code point: a pair of surrogates comes out whole, a lone one alone.
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0x1f || codePoint === 0x7f || (codePoint >= 0xd800 && codePoint <= 0xdfff)) return false;
  }
  return true;
};
const isSessionId = (value) =>
  typeof value === 'string' && value.length > 0 && value.length <= SESSION_ID_MAX_LENGTH && isWellFormedId(value);
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const newAgreementId = () => `agr_${randomBytes(9).toString('base64url')}`;


const sessionEntryOf = (team, sessionId) => {
  for (const [list, kind] of [['retrospectives', 'retrospective'], ['healthChecks', 'healthcheck']]) {
    const entry = (Array.isArray(team[list]) ? team[list] : []).find((item) => isPlainObject(item) && item.id === sessionId);
    if (entry) return { entry, kind };
  }
  return null;
};

/**
 * Whether this caller may take `action` on the team's agreements, decided
 * from the record under the lock. `credential` is the door the caller came
 * through. The facilitator seat takes every action. The member a session
 * names as its facilitator only adds, from that session: the entry naming
 * them is written by any team token (the session persist routes), so the
 * agreements the team already holds are never theirs to change, archive,
 * restore or delete.
 */
const mayWriteAgreements = ({ action, team, credential, actorId, sessionId }) => {
  // The facilitator seat (server/services/facilitatorSeat.js): the password,
  // or a token it or a facilitator's single sign-on link minted.
  if (opensFacilitatorSeat(credential)) return true;
  if (action !== 'add') return false;
  if (!isSessionId(sessionId) || typeof actorId !== 'string' || !actorId) return false;
  const onRoster = (Array.isArray(team.members) ? team.members : []).some((member) => member?.id === actorId);
  const session = sessionEntryOf(team, sessionId);
  return onRoster && Boolean(session) && session.entry.facilitatorId === actorId;
};

const sourceOf = (team, input) => {
  if (!input.sessionId) return undefined;
  const found = sessionEntryOf(team, input.sessionId);
  const kind = found ? found.kind : input.sessionKind;
  const rawName = found && typeof found.entry.name === 'string' ? found.entry.name : input.sessionName;
  // Cleaned and cut whole, the record's name as the client's: a lone surrogate
  // or a NUL would make PostgreSQL's ::jsonb refuse the team row.
  const name = cleanAgreementSourceName(rawName);
  return {
    kind,
    id: input.sessionId,
    name,
    ...(input.proposalId ? { proposalId: input.proposalId } : {})
  };
};

const activeCount = (agreements) => agreements.filter((entry) => !entry.archivedAt).length;

// --- One plan per route: `read` checks the body (an error code, or the input),
// `apply` decides against the stored list (an error code, the agreements to
// store, or `unchanged`).

const readAdd = (body) => {
  const text = cleanAgreementText(body.text);
  if (!text.ok) return { error: 'invalid_text' };
  const { sessionId, sessionKind, sessionName, proposalId, requestId } = body;
  if (sessionId !== undefined && !isSessionId(sessionId)) return { error: 'invalid_request' };
  if (proposalId !== undefined && (!isAgreementId(proposalId) || sessionId === undefined)) return { error: 'invalid_request' };
  if (requestId !== undefined && !isAgreementId(requestId)) return { error: 'invalid_request' };
  if (sessionKind !== undefined && !AGREEMENT_SOURCE_KINDS.includes(sessionKind)) return { error: 'invalid_request' };
  if (sessionName !== undefined && typeof sessionName !== 'string') return { error: 'invalid_request' };
  return { input: { text: text.text, sessionId, sessionKind, sessionName, proposalId, requestId } };
};

const applyAdd = (team, agreements, input, now) => {
  if (input.proposalId) {
    // A proposal is accepted once: a retry, or two clicks, answer the first.
    const accepted = agreements.find((entry) =>
      isPlainObject(entry.source) && entry.source.id === input.sessionId && entry.source.proposalId === input.proposalId);
    if (accepted) return { unchanged: true, agreement: accepted };
  }
  if (input.requestId) {
    // An add is made once per request id: the client re-sends a write whose
    // answer it lost (postAcrossRolloutFor), which may follow one made here.
    const made = agreements.find((entry) => entry.requestId === input.requestId);
    if (made) return { unchanged: true, agreement: made };
  }
  if (activeCount(agreements) >= AGREEMENTS_MAX_ACTIVE || agreements.length >= AGREEMENTS_MAX_STORED) {
    return { error: 'agreements_limit' };
  }
  const source = sourceOf(team, input);
  if (source && !AGREEMENT_SOURCE_KINDS.includes(source.kind)) return { error: 'invalid_request' };
  let id = newAgreementId();
  while (agreements.some((entry) => entry.id === id)) id = newAgreementId();
  const agreement = {
    id,
    text: input.text,
    createdAt: now,
    ...(source ? { source } : {}),
    ...(input.requestId ? { requestId: input.requestId } : {})
  };
  return { agreements: [...agreements, agreement], agreement };
};

const readTarget = (body) => (isAgreementId(body.agreementId) ? { input: { agreementId: body.agreementId } } : { error: 'invalid_agreement' });

const readEdit = (body) => {
  const target = readTarget(body);
  if (target.error) return target;
  const text = cleanAgreementText(body.text);
  if (!text.ok) return { error: 'invalid_text' };
  return { input: { ...target.input, text: text.text } };
};

const changeOne = (agreements, agreementId, change) => {
  const index = agreements.findIndex((entry) => entry.id === agreementId);
  if (index < 0) return { error: 'agreement_not_found' };
  const outcome = change(agreements[index]);
  if (outcome.error) return outcome;
  if (!outcome.agreement) return { unchanged: true, agreement: agreements[index] };
  const next = agreements.slice();
  next[index] = outcome.agreement;
  return { agreements: next, agreement: outcome.agreement };
};

const applyEdit = (_team, agreements, input, now) =>
  changeOne(agreements, input.agreementId, (entry) =>
    (entry.text === input.text ? {} : { agreement: { ...entry, text: input.text, updatedAt: now } }));

const applyArchive = (_team, agreements, input, now) =>
  changeOne(agreements, input.agreementId, (entry) => (entry.archivedAt ? {} : { agreement: { ...entry, archivedAt: now } }));

const applyRestore = (_team, agreements, input) =>
  changeOne(agreements, input.agreementId, (entry) => {
    if (!entry.archivedAt) return {};
    if (activeCount(agreements) >= AGREEMENTS_MAX_ACTIVE) return { error: 'agreements_limit' };
    const { archivedAt: _archivedAt, ...restored } = entry;
    return { agreement: restored };
  });

// A delete is the one write whose end state does not depend on the entry: an
// agreement already gone answers the list, since the client re-sends a write
// whose answer it lost (postAcrossRolloutFor) and the first one may have landed.
const applyDelete = (_team, agreements, input) => {
  if (!agreements.some((entry) => entry.id === input.agreementId)) return { unchanged: true };
  return { agreements: agreements.filter((entry) => entry.id !== input.agreementId) };
};

const PLANS = {
  add: { read: readAdd, apply: applyAdd },
  edit: { read: readEdit, apply: applyEdit },
  archive: { read: readTarget, apply: applyArchive },
  restore: { read: readTarget, apply: applyRestore },
  delete: { read: readTarget, apply: applyDelete }
};

const STATUS_OF = {
  invalid_text: 400,
  invalid_request: 400,
  invalid_agreement: 400,
  agreements_forbidden: 403,
  agreement_not_found: 404,
  agreements_limit: 409
};

/** What a session in progress should hold after this write: the mirror, and an acceptance's decision. */
const withAgreements = (session, agreements, decision) => {
  if (!isPlainObject(session)) return null;
  const mirror = sessionAgreementMirror(agreements, session.id);
  const sameMirror = JSON.stringify(session.teamAgreements) === JSON.stringify(mirror);
  const decisions = isPlainObject(session.agreementDecisions) ? session.agreementDecisions : {};
  const sameDecision = !decision || JSON.stringify(decisions[decision.proposalId]) === JSON.stringify(decision.value);
  if (sameMirror && sameDecision) return null;
  return {
    ...session,
    teamAgreements: mirror,
    ...(decision ? { agreementDecisions: { ...decisions, [decision.proposalId]: decision.value } } : {})
  };
};

/**
 * The sessions to tell: the one the write came from, and the newest in
 * progress of each kind, up to `LIVE_SESSIONS_TOLD` each. Each list is newest
 * first; counted together, retrospectives a record still holds in progress
 * (never closed) took every place before any health check.
 */
const sessionsToTell = (team, sessionId) => {
  const ids = [];
  if (isSessionId(sessionId)) ids.push(sessionId);
  for (const list of ['retrospectives', 'healthChecks']) {
    let told = 0;
    for (const entry of Array.isArray(team[list]) ? team[list] : []) {
      if (told >= LIVE_SESSIONS_TOLD) break;
      if (!isPlainObject(entry) || entry.status !== 'IN_PROGRESS' || !isSessionId(entry.id)) continue;
      told += 1;
      if (!ids.includes(entry.id)) ids.push(entry.id);
    }
  }
  return ids;
};

const registerTeamAgreementRoutes = ({
  app,
  authenticateTeam,
  atomicUpdateTeam,
  tokenService,
  liveSessionPatch = NO_OP_LIVE_SESSION_PATCH
}) => {
  // Created here, like every route module's own limiter (see the template
  // routes for why it is not passed in). Same budget as the team writes.
  const agreementWriteLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    message: { error: 'too_many_requests', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false
  });

  for (const [action, plan] of Object.entries(PLANS)) {
    app.post(`/api/team/:teamId/agreements/${action}`, agreementWriteLimiter, async (req, res) => {
      try {
        const { teamId } = req.params;
        const body = isPlainObject(req.body) ? req.body : {};
        const { password, sessionToken, actorId, sessionId } = body;

        // The credential first, so an anonymous caller learns nothing.
        const { error, via } = await authenticateTeam(teamId, password, sessionToken, { needsTeam: false });
        if (error) return res.status(401).json({ error });

        const read = plan.read(body);
        if (read.error) return res.status(STATUS_OF[read.error]).json({ error: read.error });

        const credential = credentialOf({ authVia: via, sessionToken, tokenService });

        let outcome = null;
        let refusal = null;
        let team = null;
        const now = Date.now();
        const result = await atomicUpdateTeam(teamId, (currentTeam) => {
          outcome = null;
          refusal = null;
          team = currentTeam;
          if (!mayWriteAgreements({ action, team: currentTeam, credential, actorId, sessionId })) {
            refusal = 'agreements_forbidden';
            return null;
          }
          const decided = plan.apply(currentTeam, readAgreements(currentTeam.agreements), read.input, now);
          if (decided.error) {
            refusal = decided.error;
            return null;
          }
          outcome = decided;
          if (decided.unchanged) return null;
          team = { ...currentTeam, agreements: decided.agreements };
          return team;
        });

        if (!result.success) return res.status(500).json({ error: result.error || 'failed_to_update' });
        if (refusal) return res.status(STATUS_OF[refusal] || 400).json({ error: refusal });

        const agreements = outcome.agreements ?? readAgreements(team.agreements);
        res.json({ success: true, ...(outcome.agreement ? { agreement: outcome.agreement } : {}), agreements });

        // After the answer, best-effort, in its own catch (a handler must not
        // throw once it has answered).
        const proposalId = action === 'add' ? read.input.proposalId : undefined;
        const decision = proposalId && outcome.agreement
          ? { proposalId, value: { status: 'accepted', agreementId: outcome.agreement.id } }
          : null;
        for (const liveId of sessionsToTell(team, sessionId)) {
          Promise.resolve()
            .then(() => liveSessionPatch({
              teamId,
              sessionId: liveId,
              purpose: 'Agreements',
              mutate: (current) => withAgreements(current, agreements, liveId === sessionId ? decision : null)
            }))
            .catch((patchErr) => {
              console.warn('[Server] Failed to carry the team agreements into a live session', patchErr);
            });
        }
      } catch (err) {
        console.error(`[Server] Failed to ${action} a team agreement`, err);
        if (!res.headersSent) res.status(500).json({ error: 'failed_to_update' });
      }
    });
  }
};

export { registerTeamAgreementRoutes, mayWriteAgreements, withAgreements };

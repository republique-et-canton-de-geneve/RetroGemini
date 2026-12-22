import { rateLimit } from 'express-rate-limit';
// The context of the automatic check of 49.0, which the rewording reads.
import { buildCheckContext } from '../services/proposalReviews.js';
import { currentActionCheck } from '../../utils/actionCheck.js';

const MAX_RELEASE_ANALYSIS_RETROSPECTIVES = 50;
const MAX_RELEASE_ANALYSIS_PROMPT_CHARS = 4000;


/** A session or action id as a request names it: words, of a sane length. */
const isRequestId = (value) => typeof value === 'string' && value !== '' && value.length <= 200;

const revOf = (state) => Number(state?._rev ?? 0);

const registerAiRoutes = ({ app, tokenService, teamService, aiService, dataStore, sessionCache }) => {
  // Product decision: authenticated team members are never rate limited on AI
  // actions (a facilitator grouping tickets must not lock up mid-session).
  // The per-IP budget only throttles unauthenticated callers, whose requests
  // fail authentication with 401 anyway.
  const aiActionLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    message: { error: 'too_many_attempts', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => !!tokenService.validateSessionToken(req.body?.sessionToken)
  });

  // AI endpoints are only reachable with a valid team session token whose team
  // still exists, so anonymous network callers cannot drive the internal LLM.
  // Decision D3b: and whose epoch no password rotation replaced, answered
  // `session_revoked` so the client can tell its user why. The verdict reads
  // the team's small auth row (`teamService.verifySessionToken`); the record
  // itself, which nothing here uses, is never loaded.
  //
  // The limiter above still skips on the signature alone: a revoked holder
  // bypasses it and pays one tiny read and a 401 per call, less than the full
  // record load every call used to cost.
  const authenticateTeamRequest = async (req, res) => {
    const { sessionToken } = req.body || {};
    const { claims, error } = await teamService.verifySessionToken(sessionToken);
    if (error) {
      res.status(401).json({ error: error === 'session_revoked' ? 'session_revoked' : 'unauthorized' });
      return null;
    }

    return claims;
  };

  // Audit H21: an upstream AI failure describes the deployment's internal LLM.
  // A Node transport error names its host, IP and port
  // (`connect ECONNREFUSED 10.20.30.40:8080`), and `aiService`'s
  // `AI API error <status>: <first 200 chars of the body>` forwards whatever
  // the gateway answered, API-key diagnostics included. These routes need only
  // a team session token — on a shared team password, anyone who ever received
  // an invite link — and `ReleaseAnalysisModal` renders `message` on screen, so
  // the detail never goes in the response. It stays in the pod log and in the
  // super-admin log ring, and `/api/super-admin/test-ai` remains the diagnostic
  // path that does return it, gated by the super-admin credential.
  //
  // `console.error` is the whole delivery mechanism, deliberately: `server.js`
  // calls `logService.attachConsole()` before registering any route, and that
  // wrapper already mirrors every `console.error` into the super-admin ring.
  // Calling `addServerLog` here as well would write two entries per failure —
  // and since an authenticated caller skips the AI rate limiter, an upstream
  // outage would fill the bounded 1 000-entry ring at twice the rate, evicting
  // unrelated diagnostics (Codex review, PR #404).
  const failAiRequest = (res, context, err) => {
    const detail = err?.message || err?.cause?.message || 'AI request failed';
    console.error(`[Server] ${context} failed:`, detail);
    res.status(500).json({ error: 'ai_error' });
  };

  app.post('/api/ai/suggest-group-title', aiActionLimiter, async (req, res) => {
    try {
      if (!(await authenticateTeamRequest(req, res))) return;

      const { ticketTexts } = req.body || {};
      if (!Array.isArray(ticketTexts) || ticketTexts.length === 0) {
        return res.status(400).json({ error: 'missing_ticket_texts' });
      }
      const title = await aiService.suggestGroupTitle(ticketTexts);
      if (title === null) {
        return res.status(404).json({ error: 'ai_not_enabled' });
      }
      res.json({ title });
    } catch (err) {
      failAiRequest(res, 'AI suggest group title', err);
    }
  });

  app.post('/api/ai/suggest-groups', aiActionLimiter, async (req, res) => {
    try {
      if (!(await authenticateTeamRequest(req, res))) return;

      const { tickets } = req.body || {};
      if (!Array.isArray(tickets) || tickets.length === 0) {
        return res.status(400).json({ error: 'missing_tickets' });
      }
      const safeTickets = tickets
        .filter(t => t && typeof t.id === 'string' && typeof t.text === 'string')
        .map(t => ({
          id: t.id,
          text: t.text,
          colId: typeof t.colId === 'string' ? t.colId : undefined,
          colTitle: typeof t.colTitle === 'string' ? t.colTitle : undefined
        }))
        .slice(0, 200);
      if (safeTickets.length < 2) {
        return res.json({ groups: [] });
      }
      const result = await aiService.suggestTicketGroups(safeTickets);
      if (result === null) {
        return res.status(404).json({ error: 'ai_not_enabled' });
      }
      res.json(result);
    } catch (err) {
      failAiRequest(res, 'AI suggest groups', err);
    }
  });

  app.post('/api/ai/generate-retro-summary', aiActionLimiter, async (req, res) => {
    try {
      if (!(await authenticateTeamRequest(req, res))) return;

      const { sessionData } = req.body || {};
      if (!sessionData) {
        return res.status(400).json({ error: 'missing_session_data' });
      }
      const summary = await aiService.generateRetroSummary(sessionData);
      if (summary === null) {
        return res.status(404).json({ error: 'ai_not_enabled' });
      }
      res.json({ summary });
    } catch (err) {
      failAiRequest(res, 'AI generate retro summary', err);
    }
  });

  // The freshest copy of a session: the stored row, or this pod's copy when
  // it is ahead (a write accepted while the store was down) or the store does
  // not answer (loadSessionState answers null on a read failure), as the
  // socket handlers read it.
  const freshestSession = async (sessionId) => {
    const persisted = await dataStore.loadSessionState(sessionId);
    const cached = sessionCache?.get(sessionId) ?? null;
    if (!cached) return persisted;
    if (!persisted) return cached;
    return revOf(cached) > revOf(persisted) ? cached : persisted;
  };

  // The rewording of one action (49.0): 2 to 3 texts that would replace the
  // action's own, asked from its row by the facilitator or by its author (a
  // screen rule, as the facilitator's edit is: docs/agents/api.md). Nothing is
  // stored: the asker's screen shows the choices, and the one chosen is an
  // ordinary write of the action's text. By ids: the server reads the action,
  // its topic and what the team wrote on it from the stored session, with the
  // context builder of the automatic check, so both read the same context and
  // no text a client sends reaches the AI. Another team's session answers as
  // a missing one.
  app.post('/api/ai/reword-action', aiActionLimiter, async (req, res) => {
    try {
      const claims = await authenticateTeamRequest(req, res);
      if (!claims) return;

      const { sessionId, actionId } = req.body || {};
      if (!isRequestId(sessionId) || !isRequestId(actionId)) {
        return res.status(400).json({ error: 'missing_ids' });
      }
      const session = await freshestSession(sessionId);
      if (!session?.teamId || session.teamId !== claims.teamId) {
        return res.status(404).json({ error: 'session_not_found' });
      }
      const context = buildCheckContext(session, actionId);
      if (!context) {
        return res.status(404).json({ error: 'action_not_found' });
      }
      const action = session.actions.find((candidate) => candidate?.id === actionId);
      const current = currentActionCheck(action);
      const check = current?.state === 'done' ? { verdict: current.verdict, reason: current.reason } : null;

      const result = await aiService.rewordAction({ ...context, check });
      if (result === null) {
        return res.status(404).json({ error: 'ai_not_enabled' });
      }
      res.json(result);
    } catch (err) {
      failAiRequest(res, 'AI reword action', err);
    }
  });

  app.post('/api/ai/generate-release-analysis', aiActionLimiter, async (req, res) => {
    try {
      if (!(await authenticateTeamRequest(req, res))) return;

      const { retrospectives, releaseLabel, mode, additionalInstructions, customPrompt, members } = req.body || {};
      if (!Array.isArray(retrospectives) || retrospectives.length === 0) {
        return res.status(400).json({ error: 'missing_retrospectives' });
      }

      // Roster used to resolve ticket authors / action assignees into names.
      const safeMembers = Array.isArray(members)
        ? members
            .filter(m => m && typeof m.id === 'string' && typeof m.name === 'string')
            .map(m => ({ id: m.id, name: m.name.slice(0, 120) }))
            .slice(0, 500)
        : [];

      if (retrospectives.length > MAX_RELEASE_ANALYSIS_RETROSPECTIVES) {
        return res.status(400).json({
          error: 'too_many_retrospectives',
          maxRetrospectives: MAX_RELEASE_ANALYSIS_RETROSPECTIVES
        });
      }

      const safeAdditionalInstructions = typeof additionalInstructions === 'string'
        ? additionalInstructions.slice(0, MAX_RELEASE_ANALYSIS_PROMPT_CHARS)
        : additionalInstructions;
      const safeCustomPrompt = typeof customPrompt === 'string'
        ? customPrompt.slice(0, MAX_RELEASE_ANALYSIS_PROMPT_CHARS)
        : customPrompt;

      const analysis = await aiService.generateReleaseAnalysis({
        retrospectives,
        releaseLabel,
        mode,
        additionalInstructions: safeAdditionalInstructions,
        customPrompt: safeCustomPrompt,
        members: safeMembers
      });
      if (analysis === null) {
        return res.status(404).json({ error: 'ai_not_enabled_or_empty' });
      }
      res.json({ analysis });
    } catch (err) {
      failAiRequest(res, 'AI generate release analysis', err);
    }
  });
};

export { registerAiRoutes };

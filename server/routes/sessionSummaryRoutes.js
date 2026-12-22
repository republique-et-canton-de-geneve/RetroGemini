import { rateLimit } from 'express-rate-limit';
import { parseEmailInput } from '../../utils/emailAddress.js';
import { sessionRoleOf } from '../../utils/sessionFacilitator.js';
import { buildHealthCheckSummary, buildRetroSummary, isSummaryReady } from '../../utils/sessionSummary.js';
import { buildSessionSummaryEmail } from '../services/sessionSummaryEmail.js';
import { NO_OP_SECURITY_EVENTS, SECURITY_ACTIONS } from '../services/securityEvents.js';

/**
 * The summary e-mail of a session (docs/agents/export-share.md,
 * docs/agents/api.md): the facilitator sends the summary of a retrospective
 * or a health check to members of the team.
 *
 * ## Not a relay
 *
 * The request names a session, the sender and members, by id; nothing it
 * carries is written into the mail but the language, which only selects one
 * of two sets of words. The server reads the session from the team record (or
 * its fresher live row), builds the summary with the module the downloads use
 * (`utils/sessionSummary.js`), and mails it to the members it names, at the
 * addresses the team roster holds: never to an address the request carries,
 * never to someone outside the roster. Each member gets a mail of their own,
 * so no recipient sees another's address.
 *
 * ## Facilitator-only, as soft as a session's facilitator
 *
 * The sender must be on the active roster and facilitate the session, or be
 * the team's facilitator (`sessionRoleOf`, not `'participant'`), the role read
 * from the roster and never from the request. Which member the caller is rests
 * on the id it claims, as every facilitator check of a live session does
 * (decision D2, docs/agents/session-shared.md): the team credential is the
 * boundary, and the audit row records which credential sent it.
 *
 * ## Limits
 *
 * A per-address meter on rejected credentials (401 only, as
 * `/api/send-invite`), and a per-team budget of sent summaries an hour. Both
 * are per pod. The route keeps the budget itself: a unit is taken just before
 * the mails go, after every refusal, and given back when none went. So a
 * refused request spends nothing, an anonymous caller learns nothing of the
 * budget, two requests in flight cannot both take the last unit, and a caller
 * who hangs up before the answer is charged, since its mails still go
 * (express-rate-limit's `skipFailedRequests` gave the unit back on a closed
 * connection).
 */

const SESSION_TYPES = Object.freeze({
  retrospective: Object.freeze({ list: 'retrospectives', kind: 'retrospective' }),
  healthcheck: Object.freeze({ list: 'healthChecks', kind: 'healthCheck' })
});

const ID_MAX_LENGTH = 128;
export const SESSION_SUMMARY_MAX_RECIPIENTS = 200;
const SEND_CONCURRENCY = 4;
const SEND_WINDOW_MS = 60 * 60 * 1000;

const isId = (value) => typeof value === 'string' && value.length > 0 && value.length <= ID_MAX_LENGTH;
const isRecipientList = (value) =>
  Array.isArray(value) && value.length > 0 && value.length <= SESSION_SUMMARY_MAX_RECIPIENTS && value.every(isId);
const sessionTypeOf = (value) =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(SESSION_TYPES, value) ? SESSION_TYPES[value] : null;
const revOf = (session) => (typeof session?._rev === 'number' ? session._rev : 0);

/** Runs `task` on each item, at most `limit` at a time. */
const eachLimited = async (items, limit, task) => {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await task(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
};

/**
 * A budget of `max` units per key over a fixed window, in this pod's memory.
 * Synchronous, so two requests in flight never both take the last unit. Only
 * a request that got past the credential takes one, so the keys are teams'.
 */
const createWindowBudget = ({ windowMs, max }) => {
  const windows = new Map();
  const windowOf = (key, now) => {
    let entry = windows.get(key);
    if (!entry || entry.resetAt <= now) {
      for (const [other, stale] of windows) {
        if (stale.resetAt <= now) windows.delete(other);
      }
      entry = { used: 0, resetAt: now + windowMs };
      windows.set(key, entry);
    }
    return entry;
  };
  return {
    /** Takes a unit: 0 when taken, otherwise the milliseconds until one is free. */
    take(key) {
      const now = Date.now();
      const entry = windowOf(key, now);
      if (entry.used >= max) return Math.max(1, entry.resetAt - now);
      entry.used += 1;
      return 0;
    },
    giveBack(key) {
      const entry = windows.get(key);
      if (entry && entry.used > 0 && entry.resetAt > Date.now()) entry.used -= 1;
    }
  };
};

export const registerSessionSummaryRoutes = ({
  app,
  dataStore,
  authenticateTeam,
  mailerService,
  securityEvents = NO_OP_SECURITY_EVENTS,
  // What the route tests lower, to reach the team budget in a few requests.
  sendLimiterMax = 20
}) => {
  // Metered on rejected credentials only: nothing a legitimate caller does
  // counts, and an anonymous prober pays for each guess.
  const credentialLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: { error: 'too_many_attempts', retryAfter: '15 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401
  });

  // The team's budget of summaries sent, whoever sends them (*Limits* above).
  const sendBudget = createWindowBudget({ windowMs: SEND_WINDOW_MS, max: sendLimiterMax });

  const mailConfigured = () => Boolean(mailerService?.smtpEnabled && mailerService.mailer);

  // The session as the team record lists it under its type, or its live row
  // when that is ahead (the Review step writes the session before the record
  // catches up). Another team's row, or a row the store cannot read, is not
  // used.
  const storedSession = async (team, type, sessionId) => {
    const list = Array.isArray(team[type.list]) ? team[type.list] : [];
    const listed = list.find((session) => session && typeof session === 'object' && session.id === sessionId);
    if (!listed) return null;
    let live = null;
    if (typeof dataStore?.loadSessionState === 'function') {
      try {
        live = await dataStore.loadSessionState(sessionId);
      } catch {
        live = null;
      }
    }
    const isSame = live && typeof live === 'object' && live.teamId === team.id && (live.id === undefined || live.id === sessionId);
    return isSame && revOf(live) > revOf(listed) ? live : listed;
  };

  // Whether this server can send the summary e-mail, for the screens to offer
  // it or not. Behind the team credential, like every team route.
  app.post('/api/team/:teamId/session-summary/status', credentialLimiter, async (req, res) => {
    try {
      const { password, sessionToken } = req.body || {};
      if (!password && !sessionToken) return res.status(401).json({ error: 'unauthenticated' });
      const { error } = await authenticateTeam(req.params.teamId, password, sessionToken, { needsTeam: false });
      if (error) return res.status(401).json({ error: 'unauthenticated' });
      res.set('Cache-Control', 'no-store');
      res.json({ email: mailConfigured() });
    } catch (err) {
      console.error('[Server] Session summary status failed', err?.message);
      if (!res.headersSent) res.status(500).json({ error: 'status_failed' });
    }
  });

  app.post('/api/team/:teamId/session-summary/email', credentialLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, sessionToken, sessionType, sessionId, memberId, recipientIds, language } = req.body || {};

      // The credential first: an anonymous caller learns nothing about the
      // deployment, the sessions or the members.
      if (!password && !sessionToken) return res.status(401).json({ error: 'unauthenticated' });
      const { team, error, via } = await authenticateTeam(teamId, password, sessionToken);
      if (error || !team) return res.status(401).json({ error: 'unauthenticated' });

      const type = sessionTypeOf(sessionType);
      if (!type || !isId(sessionId) || !isId(memberId) || !isRecipientList(recipientIds)) {
        return res.status(400).json({ error: 'invalid_request' });
      }
      if (!mailConfigured()) return res.status(501).json({ error: 'email_not_configured' });

      const session = await storedSession(team, type, sessionId);
      if (!session) return res.status(404).json({ error: 'session_not_found' });
      if (!isSummaryReady(type.kind, session)) return res.status(409).json({ error: 'summary_not_ready' });

      const members = (Array.isArray(team.members) ? team.members : []).filter(
        (member) => member && typeof member === 'object' && typeof member.id === 'string'
      );
      const sender = members.find((member) => member.id === memberId);
      if (!sender || sessionRoleOf({ session, userId: memberId, teamRole: sender.role }) === 'participant') {
        return res.status(403).json({ error: 'facilitator_only' });
      }

      // The roster's addresses, each once, by the rule every mail path shares
      // (`utils/emailAddress.js`).
      const wanted = new Set(recipientIds);
      const addresses = new Set();
      const recipients = [];
      for (const member of members) {
        if (!wanted.has(member.id)) continue;
        const address = parseEmailInput(member.email);
        if (!address.ok || !address.email || addresses.has(address.email.toLowerCase())) continue;
        addresses.add(address.email.toLowerCase());
        recipients.push(address.email);
      }
      if (recipients.length === 0) return res.status(400).json({ error: 'no_recipients' });

      // The team's unit, taken last, once nothing is left to refuse, and kept
      // whatever becomes of the caller: given back only when no mail went.
      const budgetKey = `session-summary:${teamId}`;
      const wait = sendBudget.take(budgetKey);
      if (wait > 0) {
        res.set('Retry-After', String(Math.ceil(wait / 1000)));
        return res.status(429).json({ error: 'too_many_summaries', retryAfter: '1 hour' });
      }

      let sent = 0;
      let failed = 0;
      try {
        const summary = type.kind === 'retrospective' ? buildRetroSummary(session, team) : buildHealthCheckSummary(session, team);
        const mail = buildSessionSummaryEmail({ summary, language, senderName: typeof sender.name === 'string' ? sender.name : '' });
        const from = process.env.FROM_EMAIL || process.env.SMTP_USER;
        await eachLimited(recipients, SEND_CONCURRENCY, async (to) => {
          try {
            await mailerService.mailer.sendMail({ from, to, subject: mail.subject, text: mail.text, html: mail.html });
            sent += 1;
          } catch (err) {
            failed += 1;
            console.error('[Server] Failed to send a session summary', err?.message);
          }
        });
      } finally {
        if (sent === 0) sendBudget.giveBack(budgetKey);
      }
      const skipped = wanted.size - sent - failed;

      // Recorded before the answer, as the other team routes do; a failed
      // audit write never fails the send it records. Never an address.
      try {
        await securityEvents.record(req, {
          action: SECURITY_ACTIONS.TEAM_SESSION_SUMMARY_EMAIL,
          actor: `team:${teamId}`,
          outcome: sent > 0 ? 'success' : 'failure',
          target: teamId,
          detail: { sessionType, sessionId, sent, failed, credential: via }
        });
      } catch (err) {
        console.error('[Server] Failed to record a session summary e-mail', err?.message);
      }

      if (sent === 0) return res.status(502).json({ error: 'send_failed', sent, failed, skipped });
      res.json({ sent, failed, skipped });
    } catch (err) {
      console.error('[Server] Session summary e-mail failed', err?.message);
      if (!res.headersSent) res.status(500).json({ error: 'summary_failed' });
    }
  });
};

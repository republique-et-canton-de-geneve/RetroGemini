import { randomBytes } from 'crypto';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { hashPassword } from '../services/passwordHashing.js';
import { isPasswordLongEnough, PASSWORD_TOO_SHORT_ERROR } from '../../utils/passwordPolicy.js';
import {
  isValidImpactVote,
  isValidRaterId,
  mergeActionImpactState,
  reconcileStoredActions,
  withoutUnstoredJiraLinks,
  withRaterVote,
  withRecordedJiraLink
} from '../../utils/actionImpact.js';
import { withoutDisplayFields } from '../../utils/actionState.js';
import { guardPersistedSession, hasSessionShape } from '../services/persistedSessionGuard.js';
import { credentialOf, opensFacilitatorSeat } from '../services/facilitatorSeat.js';
import { INVALID_EMAIL_ERROR, RECOVERY_EMAIL_REQUIRED_ERROR, parseEmailInput } from '../../utils/emailAddress.js';
import { getTeamInviteEpoch } from '../services/teamService.js';
import { cleanRosterEmails } from '../services/emailMigration.js';
import { SECURITY_ACTIONS, NO_OP_SECURITY_EVENTS } from '../services/securityEvents.js';
import { NO_OP_LIVE_SESSION_PATCH, NO_OP_LIVE_SESSION_RENAME } from '../services/liveSessionRename.js';
import { NO_OP_SESSION_REVOCATION } from '../services/sessionRevocation.js';
import { withoutCheck, withoutChecks } from '../services/proposalReviews.js';
import {
  claimTeamNameKey,
  nameHeldByAnotherRecord,
  releaseTeamNameKey,
  releaseTeamNameKeys
} from '../services/teamNameIndex.js';
import { deleteTeamAndPreserveFeedbacks } from '../services/teamDeletion.js';
import {
  registerTeamTemplateRoutes,
  mergeLegacyRetroTemplates,
  mergeLegacyHealthCheckTemplates
} from './teamTemplateRoutes.js';
import { registerJiraTeamRoutes } from './jiraRoutes.js';
import { registerTeamAvatarRoutes } from './teamAvatarRoutes.js';
import { keepRenamedNames, registerTeamMemberNameRoutes, storedMemberRows } from './teamMemberNameRoutes.js';
import { registerSessionSummaryRoutes } from './sessionSummaryRoutes.js';
import { registerTeamAgreementRoutes } from './teamAgreementRoutes.js';

// The team-record lists that only their own granular routes may change. See
// the `/update` handler for why a whole-list write is refused. The feedbacks
// are written by `/api/feedbacks/*` — by the previous release's client too,
// which never sent them here on its own.
const OWNED_LIST_FIELDS = [
  'retrospectives',
  'healthChecks',
  'globalActions',
  'teamFeedbacks',
  // The team's working agreements (`teamAgreementRoutes.js`).
  'agreements'
];

// The template lists are owned by `teamTemplateRoutes.js` as well, but the
// previous release saves a template *only* through `/update`, so a whole list
// sent here is merged add-only rather than ignored (see the handler).
const LEGACY_MERGED_LIST_FIELDS = ['customTemplates', 'customHealthCheckTemplates'];

// The Jira fields of a team record, which `/update` ignores like `mergedFrom`.
// `jiraTarget` is a team setting written by `/jira/target`, which validates it;
// `jiraClaims` is the server's record of the issues being created right now,
// and a client that could clear it could have the same issue created twice.
// `jiraParents` (each session's parent issue in `sessionParent` mode) and
// `jiraParentClaims` (the parents being created right now) are written by
// `/jira/issues` alone, for the same two reasons: a stale tab must not put an
// old parent back, and clearing a claim could create a parent twice.
// `jiraUsers` (whom each member's issues are assigned to) is written by
// `/jira/users`, which finds each user in Jira: a stale tab must not put an
// old one back, nor any client a user Jira never named.
const JIRA_TEAM_FIELDS = ['jiraTarget', 'jiraClaims', 'jiraParents', 'jiraParentClaims', 'jiraUsers'];

// Each member's avatar, written by `/member/avatar` alone (teamAvatarRoutes.js)
// with the server's clock: a stale tab sending its cached map here would put
// older choices back over newer ones.
const AVATAR_TEAM_FIELDS = ['memberAvatars'];

// The actions of a full-blob persist, as the team record may store them: the
// closed-action guard first (stored `done`, ratings, deferral and Jira link
// win), then every Jira link the store does not hold is dropped. Only the Jira
// route writes a link, on the team record first, so a link the store lacks
// was planted by a session write (`actions` is not a protected session field)
// — on a new action, or on a session the store does not hold yet, too. No AI
// check is stored either (49.0): it lives in the live session, where only the
// server writes it (proposalReviews.js).
const guardPersistedActions = (storedActions, incomingActions) =>
  withoutChecks(withoutUnstoredJiraLinks(storedActions, reconcileStoredActions(storedActions, incomingActions).actions).actions);

// The actions of a session the store does not hold yet: every Jira link and
// every AI check on them was planted.
const newSessionActions = (actions) => withoutChecks(withoutUnstoredJiraLinks([], actions).actions);

// Whether a full-blob persist (`/retrospective/:id`, `/healthcheck/:id`) must
// leave the stored entry alone.
//
// The first rule is the original rev guard: a blob built on an older session
// revision than the stored one is stale. It needs both sides to carry a
// revision, so on its own it let a blob with *no* revision through — and that
// is exactly what the placeholder of incident ISS was: a participant's client,
// finding no such retro in its cache, built one named "Retrospective" with no
// `_rev` and persisted it over the real one. A stored entry that has been
// through a live session has a revision, and nothing without one may replace
// it; an entry that never had one (a retro never run) still takes rev-less
// edits.
const isStalePersist = (stored, incoming) => {
  const existingRev = Number(stored?._rev);
  const incomingRev = Number(incoming?._rev);
  if (Number.isFinite(existingRev) && Number.isFinite(incomingRev) && incomingRev < existingRev) return true;
  return Number.isFinite(stored?._rev) && !Number.isFinite(incoming?._rev);
};

// The stored copy's name wins over a full-blob persist. Only creation and the
// `/name` routes set a name: a client's cached blob can carry the title from
// before a Dashboard rename (incident ISS), and a full persist from it used to
// put the old title back.
const keepStoredName = (merged, stored) => {
  if (typeof stored?.name === 'string') merged.name = stored.name;
  return merged;
};

// Moves the actions of a deleted retrospective or health check into the
// backlog, so deleting a session never deletes the work it decided on. Each
// action is unshifted in turn and one already in the backlog keeps its backlog
// copy — the rule `dataService.deleteRetrospective` applies to the local
// cache, so the two agree on the resulting order.
const promoteActionsToBacklog = (team, actions) => {
  if (!Array.isArray(team.globalActions)) team.globalActions = [];
  for (const action of Array.isArray(actions) ? actions : []) {
    if (!action || team.globalActions.some((existing) => existing && existing.id === action.id)) continue;
    team.globalActions.unshift({ ...action });
  }
};

const registerTeamRoutes = ({
  app,
  dataStore,
  teamService,
  tokenService,
  mailerService,
  logService,
  escapeHtml,
  teamReadLimiterMax = 120,
  // Audit H45 — see the note on the same parameter in `superAdminRoutes.js`
  // for why the default is a no-op and what asserts the real wiring.
  securityEvents = NO_OP_SECURITY_EVENTS,
  // Incident ISS — carries a rename into the live session. A no-op by default
  // for the same reason as `securityEvents`, so the wiring in `server.js` is
  // the load-bearing part; `__tests__/liveSessionRename.test.ts` asserts it.
  liveSessionRename = NO_OP_LIVE_SESSION_RENAME,
  // The same carry for the Jira routes registered below (an issue key stamped
  // on an action reaches the live session). Same default, same source check.
  liveSessionPatch = NO_OP_LIVE_SESSION_PATCH,
  // Decision D3b — cuts the live-session sockets of a team whose password
  // changed, on every pod (`sessionRevocation.js`). A no-op by default for the
  // same reason as `securityEvents`; `__tests__/sessionRevocationWiring`
  // asserts the wiring in `server.js`.
  sessionRevocation = NO_OP_SESSION_REVOCATION,
  // True once the pod is draining (`shutdown.isShuttingDown`): the Jira batch
  // starts no new creation then, and answers the rest as not attempted, for
  // the next click to send to a pod that stays. Defaults to "never" for the
  // test harnesses, so the wiring in `server.js` is the load-bearing part;
  // `__tests__/jiraIssues.test.ts` asserts it.
  isShuttingDown = () => false,
  // What the Jira route tests inject into the Jira client (short timeouts)
  // and into the batch (its clock, time budget, claim lifetime, link retries).
  jiraClientOptions = {},
  jiraIssuesOptions = {}
}) => {
  // Allow tests / development to raise the auth-write limiter via env var
  // without affecting production defaults.
  const authLimiterMax = (() => {
    const raw = process.env.AUTH_RATE_LIMIT_MAX;
    if (!raw) return 5;
    const parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 5;
  })();

  // Metered on rejected credentials only, like `/api/send-invite`
  // (publicRoutes.js). Counting every request made this an availability risk
  // rather than a safeguard: `/api/team/restore-session` runs on *every page
  // load* for a returning user (App.tsx), so with the default of 5 a handful of
  // reloads from one egress IP locked real people out of a running
  // retrospective for fifteen minutes — and since the limiter is per pod, the
  // ceiling was neither predictable nor generous.
  //
  // `requestWasSuccessful` narrows the meter to 401 alone, so nothing a
  // legitimate user can do ever counts: a restored session (200), a page load
  // with no stored token (400), a team deleted since (404), a facilitator
  // colliding on an existing team name (409). What remains metered is exactly
  // what the limiter exists for — an anonymous prober guessing session tokens,
  // each guess costing a data-store read (CodeQL `js/missing-rate-limiting`).
  //
  // A token revoked by a password rotation (decision D3b) is not counted
  // either: it is signature-valid, so it is no guess, and its refusal costs
  // one tiny read. Counting it made a rotation an office-wide lockout: six
  // people reloading spent the per-IP budget, every *valid* restore from that
  // address then got 429 for fifteen minutes, and the client deleted each
  // saved session.
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: authLimiterMax,
    message: { error: 'too_many_attempts', retryAfter: '15 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401 || res.locals.sessionRevoked === true
  });

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: { error: 'too_many_attempts', retryAfter: '15 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => {
      const teamName = typeof req.body?.teamName === 'string' ? req.body.teamName.toLowerCase() : '';
      return `${ipKeyGenerator(req)}:${teamName}`;
    }
  });

  const teamReadLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: teamReadLimiterMax,
    message: { error: 'too_many_requests', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false
  });

  const teamWriteLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    message: { error: 'too_many_requests', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false
  });
  const { sanitizeTeamForClient, authenticateTeam, atomicUpdateTeam } = teamService;

  registerTeamTemplateRoutes({ app, authenticateTeam, atomicUpdateTeam });
  registerTeamAvatarRoutes({ app, authenticateTeam, atomicUpdateTeam, liveSessionPatch });
  registerTeamMemberNameRoutes({ app, authenticateTeam, atomicUpdateTeam, liveSessionPatch });
  registerSessionSummaryRoutes({ app, dataStore, authenticateTeam, mailerService, securityEvents });
  registerTeamAgreementRoutes({ app, authenticateTeam, atomicUpdateTeam, tokenService, liveSessionPatch });

  // The team's Jira status, token, target, issue types and issue creation
  // (`jiraRoutes.js`). Registered here rather than from `server.js`, so they
  // receive this registrar's audit recorder and live-session wiring, which the
  // `server.js` source checks cover — a new top-level registrar would need
  // checks of its own, and a forgotten one would leave every suite green.
  registerJiraTeamRoutes({
    app,
    dataStore,
    tokenService,
    authenticateTeam,
    atomicUpdateTeam,
    securityEvents,
    liveSessionPatch,
    isShuttingDown,
    jiraClientOptions,
    jiraIssuesOptions
  });

  app.post('/api/team/login', loginLimiter, async (req, res) => {
    try {
      const { teamName, password, inviteCredential } = req.body || {};

      // A missing/blank team name simply resolves to no team below and is
      // reported as team_not_found. There is deliberately no early
      // `if (!teamName)` guard: an input-presence branch that tests a
      // request field before the credential verification is what CodeQL
      // (js/user-controlled-bypass) flags — the name never lets a caller
      // skip authentication, so the guard was a false-positive magnet with
      // no security value (the team lookup already validates the name).
      const index = await dataStore.loadTeamIndex();
      const teamId = index.get((teamName || '').toLowerCase());

      if (!teamId) {
        return res.status(401).json({ error: 'team_not_found' });
      }

      // Decision D3b: the epoch the token is minted with is read *before* the
      // record whose password is verified. Read after it, a rotation committed
      // between the two would hand out a token under the new epoch for a
      // password that is no longer the team's. This way the worst a login
      // racing a rotation gets is a token refused at once, and a second login.
      const authState = await dataStore.loadTeamAuthState(teamId);

      const team = await dataStore.loadTeam(teamId);

      if (!team) {
        return res.status(401).json({ error: 'team_not_found' });
      }

      // Both credential verifications always run — each one rejects a
      // missing/blank credential internally — so no user-supplied field
      // decides whether authentication executes. This is the fix for the
      // CodeQL js/user-controlled-bypass alert: the credential-presence check
      // below only selects the error response, it never gates the auth.
      //
      // Invite-credential joins (stage 7e): new invite links carry a signed,
      // team-scoped credential instead of the plaintext password. It must be
      // minted for this exact team and for the team's current invite epoch —
      // a password rotation bumps the epoch and revokes every older link.
      const inviteClaims = tokenService.validateInviteCredential(inviteCredential);
      const inviteAuthenticated = !!inviteClaims &&
        inviteClaims.teamId === team.id &&
        inviteClaims.epoch === getTeamInviteEpoch(team);

      // Dual-verify (stage 7c): hashed records verify via scrypt, legacy
      // plaintext records via constant-time compare and are upgraded to a
      // hash on this successful login (rehash-on-login). Old invite links
      // that embed the plaintext password keep joining through this path
      // until stage 7d retires it.
      const passwordAuthenticated = await teamService.verifyTeamPassword(team, password);

      if (!inviteAuthenticated && !passwordAuthenticated) {
        // Auth already ran and failed above; this only picks the status code.
        if (!password && !inviteCredential) {
          return res.status(400).json({ error: 'missing_credentials' });
        }
        return res.status(401).json({
          error: password ? 'invalid_password' : 'invalid_invite_credential'
        });
      }

      // `via` tells the single sign-on link route which access this login
      // proved: the team password is the facilitator's, an invitation link
      // a participant's (`docs/agents/sso.md`). An old link that embeds the
      // password proves the password.
      const sessionToken = tokenService.createSessionToken(team.id, null, {
        sessionEpoch: authState.sessionEpoch,
        via: passwordAuthenticated ? 'team-password' : 'invite'
      });

      res.json({
        team: sanitizeTeamForClient(team),
        sessionToken
      });
    } catch (err) {
      console.error('[Server] Failed to login team', err);
      res.status(500).json({ error: 'login_failed' });
    }
  });

  app.post('/api/team/restore-session', authLimiter, async (req, res) => {
    try {
      const { sessionToken } = req.body || {};

      if (!sessionToken) {
        return res.status(400).json({ error: 'missing_token' });
      }

      // Decision D3b: a token a password rotation revoked is answered
      // `session_revoked`, and is not counted by the meter above (see
      // `authLimiter`).
      const { claims, error } = await teamService.verifySessionToken(sessionToken);
      if (error === 'invalid_token') {
        return res.status(401).json({ error: 'invalid_or_expired_token' });
      }
      if (error === 'session_revoked') {
        res.locals.sessionRevoked = true;
        return res.status(401).json({ error: 'session_revoked' });
      }

      const team = error ? null : await dataStore.loadTeam(claims.teamId);

      if (!team) {
        tokenService.invalidateSessionToken(sessionToken);
        return res.status(404).json({ error: 'team_not_found' });
      }

      // Stage 7e: the password is never echoed back, even for legacy
      // plaintext records. Restored sessions no longer need it — invite
      // links are minted from a server-derived invite credential and
      // changing the team password prompts for the current one.
      res.json({
        team: sanitizeTeamForClient(team)
      });
    } catch (err) {
      console.error('[Server] Failed to restore session', err);
      res.status(500).json({ error: 'restore_failed' });
    }
  });

  app.post('/api/team/create', authLimiter, async (req, res) => {
    try {
      const { name, password, facilitatorEmail } = req.body || {};

      if (typeof name !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: 'missing_fields' });
      }

      // The rename path below trims; creation must too, or the two disagree
      // about what the same name means. Untrimmed, "Alpha " and "Alpha" are
      // two distinct index keys — two teams that render identically in the
      // login picker — and a whitespace-only name satisfies the form's
      // `required` attribute and creates a team with a blank label.
      const trimmedName = name.trim();

      if (!trimmedName || !password) {
        return res.status(400).json({ error: 'missing_fields' });
      }

      // Audit H39 — one minimum, read from `utils/passwordPolicy.js` rather
      // than restated here. The rule binds on write only: `/api/team/login`
      // deliberately never consults it, so a team whose password predates the
      // rule keeps authenticating (decision D18, option (a)).
      if (!isPasswordLongEnough(password)) {
        return res.status(400).json({ error: PASSWORD_TOO_SHORT_ERROR });
      }

      // The recovery address follows the shared rule (`utils/emailAddress.js`),
      // checked before the name is claimed so a refusal writes nothing. It used
      // to be stored as sent, which is how `…@etat.ge.ch;` became a value the
      // reset route could never match. It is **required** here: a team created
      // without one has no way back from a forgotten password. Only creation
      // insists — `/update` still lets a team clear its address.
      const recoveryEmail = parseEmailInput(facilitatorEmail);
      if (!recoveryEmail.ok) {
        return res.status(400).json({ error: INVALID_EMAIL_ERROR });
      }
      if (!recoveryEmail.email) {
        return res.status(400).json({ error: RECOVERY_EMAIL_REQUIRED_ERROR });
      }

      const newTeam = {
        // The team id is embedded as a claim in issued session tokens, so it
        // must not come from Math.random() (CodeQL js/insecure-randomness).
        id: randomBytes(5).toString('hex'),
        name: trimmedName,
        passwordHash: await hashPassword(password),
        facilitatorEmail: recoveryEmail.email,
        members: [
          {
            id: 'admin-' + randomBytes(3).toString('hex'),
            name: 'Facilitator',
            color: 'bg-indigo-500',
            role: 'facilitator'
          }
        ],
        archivedMembers: [],
        customTemplates: [],
        retrospectives: [],
        globalActions: []
      };

      const nameKey = trimmedName.toLowerCase();
      try {
        await dataStore.atomicTeamIndexUpdate((index) => {
          if (index.has(nameKey)) {
            return null;
          }
          index.set(nameKey, newTeam.id);
          return index;
        });

        const currentIndex = await dataStore.loadTeamIndex();
        if (currentIndex.get(nameKey) !== newTeam.id) {
          return res.status(409).json({ error: 'team_name_exists' });
        }
      } catch {
        return res.status(409).json({ error: 'team_name_exists' });
      }

      // Decision D3b: the epoch the creator's token is minted with. It is '0'
      // for a new team, except for an auth row left behind under a recycled
      // random id: reading it is what keeps that token from being refused on
      // its first use. Read before the record, inside the block that releases
      // the claim, so that a failed read leaves no team behind — read after
      // the save, it answered 500 for a team that existed, and the retry the
      // screen invites was refused with 409 team_name_exists. Nothing writes
      // the auth row of an id that has no record yet, so the order changes
      // nothing about the value.
      let authState;
      try {
        authState = await dataStore.loadTeamAuthState(newTeam.id);
        await dataStore.saveTeam(newTeam.id, newTeam);
      } catch (saveErr) {
        // Compensating release, in the spirit of the rename rollback below.
        // The name is claimed in the index *before* the record exists, so a
        // failed write here would otherwise leave a claim pointing at nothing:
        // creation answers 409 from the index alone, login resolves an id whose
        // record is missing (401), and `/api/team/list` scans records so the
        // team is not even visible. The name would be unusable for good, with
        // no route back from the UI.
        //
        // Keyed on our own id: a concurrent creation that legitimately won the
        // name must never be evicted by our cleanup.
        await dataStore.atomicTeamIndexUpdate((index) => {
          if (index.get(nameKey) !== newTeam.id) {
            return null;
          }
          index.delete(nameKey);
          return index;
        }).catch((rollbackErr) => {
          console.error('[Server] Failed to release team-index claim after create failure', rollbackErr);
        });
        throw saveErr;
      }

      if (mailerService.smtpEnabled && mailerService.mailer) {
        try {
          const settings = await dataStore.loadGlobalSettings();
          if (settings.notifyNewTeam && settings.adminEmail) {
            const safeTeamName = escapeHtml(newTeam.name);
            const createdAt = new Date().toLocaleString();
            await mailerService.mailer.sendMail({
              from: process.env.FROM_EMAIL || process.env.SMTP_USER,
              to: settings.adminEmail,
              subject: `New team created: ${newTeam.name}`,
              html: `
              <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px;">
                <h2 style="color: #334155;">New Team Created</h2>
                <div style="background: #f1f5f9; border-radius: 8px; padding: 16px; margin: 16px 0;">
                  <p style="margin: 0 0 8px 0;"><strong>Team name:</strong> ${safeTeamName}</p>
                  <p style="margin: 0 0 8px 0;"><strong>Team ID:</strong> ${newTeam.id}</p>
                  <p style="margin: 0;"><strong>Created at:</strong> ${createdAt}</p>
                </div>
                <p style="color: #64748b; font-size: 12px;">This is an automated notification from RetroGemini.</p>
              </div>
            `,
              text: `New team created:\n\nTeam name: ${newTeam.name}\nTeam ID: ${newTeam.id}\nCreated at: ${createdAt}`
            });
            logService.addServerLog('info', 'email', `New team notification sent to ${settings.adminEmail} for team: ${newTeam.name}`);
          }
        } catch (emailErr) {
          logService.addServerLog('warn', 'email', `Failed to send new team notification: ${emailErr.message}`);
        }
      }

      return res.status(201).json({
        team: sanitizeTeamForClient(newTeam),
        sessionToken: tokenService.createSessionToken(newTeam.id, null, { sessionEpoch: authState.sessionEpoch, via: 'team-password' })
      });
    } catch (err) {
      console.error('[Server] Failed to create team', err);
      res.status(500).json({ error: 'failed_to_create' });
    }
  });

  app.get('/api/team/list', teamReadLimiter, async (_req, res) => {
    try {
      // Summary projection avoids deserializing every team's full retro history
      // just to render the login screen's team picker.
      const summaries = await dataStore.loadTeamSummaries();
      const teamList = summaries
        .map((team) => ({
          id: team.id,
          name: team.name,
          memberCount: Array.isArray(team.members) ? team.members.length : 0,
          lastConnectionDate: team.lastConnectionDate
        }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      res.json({ teams: teamList });
    } catch (err) {
      console.error('[Server] Failed to list teams', err);
      res.status(500).json({ error: 'failed_to_list' });
    }
  });

  app.post('/api/team/:teamId', teamReadLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, sessionToken } = req.body || {};

      const { team, error } = await authenticateTeam(teamId, password, sessionToken);

      if (error) {
        return res.status(401).json({ error });
      }

      res.json({
        team: sanitizeTeamForClient(team)
      });
    } catch (err) {
      console.error('[Server] Failed to get team', err);
      res.status(500).json({ error: 'failed_to_load' });
    }
  });

  // Stage 7e: any authenticated session (password or session token) can
  // derive the team's current invite credential on demand. The credential is
  // what invite links embed instead of the plaintext password, so a restored
  // token-only session keeps minting working links without the client ever
  // persisting the password again.
  app.post('/api/team/:teamId/invite-credential', teamReadLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, sessionToken } = req.body || {};

      const { team, error } = await authenticateTeam(teamId, password, sessionToken);

      if (error) {
        return res.status(401).json({ error });
      }

      res.json({
        inviteCredential: tokenService.createInviteCredential(team.id, getTeamInviteEpoch(team))
      });
    } catch (err) {
      console.error('[Server] Failed to create invite credential', err);
      res.status(500).json({ error: 'failed_to_create' });
    }
  });

  app.post('/api/team/:teamId/update', teamWriteLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, sessionToken, updates } = req.body || {};

      const { team, error, via: credential } = await authenticateTeam(teamId, password, sessionToken);

      if (error) {
        return res.status(401).json({ error });
      }

      if (!updates || typeof updates !== 'object') {
        return res.status(400).json({ error: 'invalid_updates' });
      }

      // inviteEpoch is stripped like passwordHash: letting a client write it
      // back could restore an older epoch and re-validate invite links that a
      // password rotation revoked.
      //
      // mergedFrom too: it is written by the super-admin merge alone, and it
      // decides where a merge source's feedbacks go when that source is deleted
      // (`teamDeletion.js`). A team that could set it would name any other team
      // as its source and receive that team's feedbacks the day it is deleted.
      const {
        passwordHash: _ignoredHash,
        id: _ignoredId,
        inviteEpoch: _ignoredEpoch,
        mergedFrom: _ignoredProvenance,
        ...requestedUpdates
      } = updates;

      // The retrospective, health-check and action lists are not this route's
      // to write (incident ISS, 2026-10-12). It replaced them wholesale from
      // whatever the caller had cached, with no revision to check against, so
      // a facilitator's second tab left on a stale Dashboard erased a live
      // retro it had never seen just by deleting an old one. Each list is now
      // changed one entry at a time — the persist, rename and delete routes
      // below and `/action` — and a client from before this change that still
      // sends a list merely sees its delete not stick, which is the safe way to
      // be wrong.
      //
      // The same holds for the feedbacks (`/api/feedbacks/*`) and the two
      // template lists: a stale tab adding or deleting a template erased every
      // template saved elsewhere since it loaded. Templates now go through the
      // template routes (teamTemplateRoutes.js).
      //
      // The template lists are not simply ignored, though. The previous
      // release's Dashboard, still open in tabs through a rolling update,
      // saves a template only by sending its whole list here — ignoring it
      // discarded the template, and the answer below wiped it from that tab's
      // cache too. Those two lists are merged into the stored ones inside the
      // compare-and-swap, add-only (the template module says why nothing is
      // ever removed).
      const has = (field) => Object.prototype.hasOwnProperty.call(requestedUpdates, field);

      // The recovery address follows the shared rule (`utils/emailAddress.js`).
      // Judged before anything is written — the name claim below included — so
      // a refused address costs the request nothing else. `null`, `''` and a
      // blank value clear it: the Dashboard sends `null`, because the
      // `undefined` it used to send vanished in JSON.stringify and the field
      // could never be emptied. A client from before this check still saves on
      // every keystroke; its partial values are refused and only logged there,
      // and the last valid one lands, which is the safe way to be wrong.
      let recoveryEmail = null;
      if (has('facilitatorEmail')) {
        recoveryEmail = parseEmailInput(requestedUpdates.facilitatorEmail);
        if (!recoveryEmail.ok) {
          return res.status(400).json({ error: INVALID_EMAIL_ERROR });
        }
      }

      const strippedLists = OWNED_LIST_FIELDS.filter(has);
      const mergedLists = LEGACY_MERGED_LIST_FIELDS.filter(has);
      const ignoredJiraFields = JIRA_TEAM_FIELDS.filter(has);
      const ignoredAvatarFields = AVATAR_TEAM_FIELDS.filter(has);
      const safeUpdates = { ...requestedUpdates };
      for (const field of [...strippedLists, ...mergedLists, ...ignoredJiraFields, ...ignoredAvatarFields]) delete safeUpdates[field];
      // Applied in the updater below, never spread: a clear must remove the key.
      delete safeUpdates.facilitatorEmail;
      if (strippedLists.length > 0 || mergedLists.length > 0 || ignoredJiraFields.length > 0 || ignoredAvatarFields.length > 0) {
        const parts = [];
        if (strippedLists.length > 0) {
          parts.push(`ignored ${strippedLists.join(', ')} (written through their own routes)`);
        }
        if (ignoredJiraFields.length > 0) {
          parts.push(`ignored ${ignoredJiraFields.join(', ')} (written by the Jira routes alone)`);
        }
        if (ignoredAvatarFields.length > 0) {
          parts.push(`ignored ${ignoredAvatarFields.join(', ')} (written by /member/avatar alone)`);
        }
        if (mergedLists.length > 0) {
          parts.push(`merged ${mergedLists.join(', ')} add-only (a client from before the template routes; nothing is removed)`);
        }
        console.warn(`[Server] /api/team/:teamId/update ${parts.join('; ')}`);
      }

      // Claim the new name, keep the old one until the record write lands.
      //
      // The reverse — freeing the old key in the same write that claims the new
      // one — is what made the rollback below dangerous. For the width of the
      // record write the old name was unclaimed, so a concurrent creation or
      // rename could legitimately take it, and the rollback then *restored* it
      // unconditionally: the winner kept its record and lost its name, reachable
      // by nothing (`/api/team/login` resolves the other team, and no UI can
      // free the name again). The same rollback pointed the old name at a
      // deleted record when a deletion landed in that window. Both are the
      // terminal state invariant 15 exists to prevent, and both come from a
      // compensating write that *widens* the index — see the deletion path
      // below, and `server/services/teamNameIndex.js`.
      //
      // With the claim first, every failure path only removes a mapping this
      // request added itself: the team is reachable under its old name
      // throughout, and the old key is freed only once the record carries the
      // new name.
      let claimedNameKey = null;
      let nameKeysToRelease = [];
      // Audit H45. Compared against the *stored* name rather than against the
      // index key: a change of casing alone keeps the same key but is still a
      // rename the user sees, and it is the displayed name an investigation is
      // reconciling. Every dashboard edit — a member added, an action closed —
      // comes through this route, so recording anything broader would bury the
      // real renames.
      let renamedTo = null;
      if (Object.prototype.hasOwnProperty.call(safeUpdates, 'name')) {
        const requestedName = typeof safeUpdates.name === 'string' ? safeUpdates.name.trim() : '';
        if (!requestedName) {
          return res.status(400).json({ error: 'team_name_empty' });
        }
        safeUpdates.name = requestedName;
        if (requestedName !== team.name) renamedTo = requestedName;

        const oldNameKey = (team.name || '').toLowerCase();
        const newNameKey = requestedName.toLowerCase();

        // A rename that only changes the casing keeps the same key: there is
        // nothing to claim, and nothing to release afterwards — releasing it
        // would delete the team's only mapping.
        if (newNameKey !== oldNameKey) {
          // A record can outlive its index entry (a deletion whose last step
          // failed), and renaming a merged team to a deleted source's name is
          // the usual end of a merge: two records sharing that name would leave
          // one of them unreachable once a restore rebuilds the index.
          if (await nameHeldByAnotherRecord(dataStore, teamId, newNameKey)) {
            return res.status(409).json({ error: 'team_name_exists' });
          }
          const claim = await claimTeamNameKey(dataStore, teamId, newNameKey);
          if (!claim.claimed) {
            return res.status(409).json({ error: 'team_name_exists' });
          }
          // Only a claim this request *added* may be taken back on failure: the
          // name can already be the team's own — a retry after a lost release —
          // and releasing it then would drop a mapping this request never made.
          claimedNameKey = claim.added ? newNameKey : null;
          // Every other key the team held, not just the current name. A rename
          // whose final release was lost leaves an alias behind, and releasing
          // the old name alone left it claimed for good: nobody else could ever
          // take that name, and it kept resolving to the team (Codex, PR #413).
          nameKeysToRelease = claim.previousKeys;
        }
      }

      let recoveryEmailChanged = false;
      const result = await atomicUpdateTeam(teamId, (currentTeam) => {
        const next = {
          ...currentTeam,
          ...safeUpdates,
          id: currentTeam.id,
          passwordHash: currentTeam.passwordHash,
          inviteEpoch: getTeamInviteEpoch(currentTeam)
        };
        // Assigned on entry rather than accumulated: atomicTeamUpdate runs the
        // updater once, under the row lock, and this keeps it true if that
        // ever changes.
        recoveryEmailChanged = Boolean(recoveryEmail) && (currentTeam.facilitatorEmail || null) !== (recoveryEmail.email || null);
        // The member lists are `/members`' to write, but this route still
        // spreads them: the same rule as there keeps every name date the one
        // `/member/name` wrote (`keepRenamedNames`), against this attempt's
        // record.
        if (has('members') || has('archivedMembers')) {
          const storedRows = storedMemberRows(currentTeam);
          if (has('members')) next.members = keepRenamedNames(requestedUpdates.members, storedRows);
          if (has('archivedMembers')) next.archivedMembers = keepRenamedNames(requestedUpdates.archivedMembers, storedRows);
        }
        if (recoveryEmail?.email) {
          next.facilitatorEmail = recoveryEmail.email;
        } else if (recoveryEmail) {
          delete next.facilitatorEmail;
        }
        // Merged against `currentTeam`, the record this attempt writes, never
        // against `team` from authentication: a template saved in between
        // would otherwise be dropped by the very merge meant to keep it.
        if (mergedLists.includes('customTemplates')) {
          const merge = mergeLegacyRetroTemplates(currentTeam.customTemplates, requestedUpdates.customTemplates);
          if (merge.added > 0) next.customTemplates = merge.list;
        }
        if (mergedLists.includes('customHealthCheckTemplates')) {
          const merge = mergeLegacyHealthCheckTemplates(
            currentTeam.customHealthCheckTemplates,
            requestedUpdates.customHealthCheckTemplates
          );
          if (merge.added > 0 || merge.replaced > 0) next.customHealthCheckTemplates = merge.list;
        }
        return next;
      });

      if (!result.success) {
        if (claimedNameKey) {
          // Release only what this request claimed. The team never stopped
          // holding its old name, so there is nothing to restore.
          await releaseTeamNameKey(dataStore, teamId, claimedNameKey).catch((releaseErr) => {
            console.error('[Server] Failed to release team-index claim after update failure', releaseErr);
          });
        }
        return res.status(500).json({ error: result.error });
      }

      if (nameKeysToRelease.length > 0) {
        // The record now carries the new name, so every key the team held before
        // is free to give up. If this write is lost the team simply answers to
        // its old names too until the next rename or deletion sweeps them —
        // reachable either way, and every mapping still points at a record that
        // exists, which is the property that matters.
        await releaseTeamNameKeys(dataStore, teamId, nameKeysToRelease).catch((releaseErr) => {
          console.error('[Server] Failed to release the previous team names from the index', releaseErr);
        });
      }

      if (recoveryEmailChanged) {
        await securityEvents.record(req, {
          action: SECURITY_ACTIONS.TEAM_RECOVERY_EMAIL_CHANGE,
          actor: `team:${teamId}`,
          outcome: 'success',
          target: teamId,
          detail: {
            cleared: !recoveryEmail.email,
            // Which credential authenticated, as `authenticateTeam` decided it.
            credential
          }
        });
      }

      if (renamedTo) {
        await securityEvents.record(req, {
          action: SECURITY_ACTIONS.TEAM_RENAME,
          actor: `team:${teamId}`,
          outcome: 'success',
          target: teamId,
          detail: { from: team.name, to: renamedTo }
        });
      }

      res.json({
        team: sanitizeTeamForClient(result.team)
      });
    } catch (err) {
      console.error('[Server] Failed to update team', err);
      res.status(500).json({ error: 'failed_to_update' });
    }
  });

  // The live session of this team a persist is judged against, or null: none,
  // or another team's. A read failure throws (`strict`), and the save is
  // answered 503 rather than judged against the record's older copy.
  const liveSessionOf = async (teamId, sessionId) => {
    if (typeof dataStore.loadSessionState !== 'function') return null;
    const row = await dataStore.loadSessionState(sessionId, { strict: true });
    return row && row.teamId === teamId ? row : null;
  };

  // What a session persist may store, decided under the lock: the shape, the
  // facilitator-only fields, the revision and the lists every screen reads
  // (persistedSessionGuard.js).
  const persistedSession = ({ kind, incoming, stored, live, currentTeam, actorId, seat }) =>
    guardPersistedSession({ kind, incoming, stored: stored ?? null, live, team: currentTeam, actorId, seat });

  app.post('/api/team/:teamId/retrospective/:retroId', teamWriteLimiter, async (req, res) => {
    try {
      const { teamId, retroId } = req.params;
      const { password, sessionToken, retrospective, actorId } = req.body || {};

      const { error, via } = await authenticateTeam(teamId, password, sessionToken, { needsTeam: false });

      if (error) {
        return res.status(401).json({ error });
      }

      if (!retrospective) {
        return res.status(400).json({ error: 'missing_retrospective' });
      }
      if (!hasSessionShape(retrospective)) {
        return res.status(400).json({ error: 'invalid_session' });
      }

      const seat = opensFacilitatorSeat(credentialOf({ authVia: via, sessionToken, tokenService }));
      let live;
      try {
        live = await liveSessionOf(teamId, retroId);
      } catch (readErr) {
        console.warn('[Server] Could not read the live retrospective a persist is judged against', readErr);
        return res.status(503).json({ error: 'session_read_failed' });
      }

      let refusal = null;
      const result = await atomicUpdateTeam(teamId, (currentTeam) => {
        refusal = null;
        if (!currentTeam.retrospectives) currentTeam.retrospectives = [];

        const idx = currentTeam.retrospectives.findIndex((r) => r.id === retroId);
        const guarded = persistedSession({ kind: 'retrospective', incoming: retrospective, stored: currentTeam.retrospectives[idx], live, currentTeam, actorId, seat });
        if (guarded.error) {
          refusal = guarded.error;
          return null;
        }
        if (idx !== -1) {
          // Rev guard: this HTTP persist is the second way a stale client blob
          // can clobber a live retro. If the incoming copy was built on an
          // older session revision than the one already stored — or carries
          // no revision at all over a stored copy that has one — keep the
          // stored copy (skip the write). See isStalePersist.
          if (isStalePersist(currentTeam.retrospectives[idx], guarded.blob)) {
            return null;
          }
          const merged = keepStoredName({ ...guarded.blob, id: retroId, teamId }, currentTeam.retrospectives[idx]);
          // Closed-action guard, shared with the health-check handler and the
          // client (utils/actionImpact.js): closing, rating, deferring and
          // creating in Jira all go through granular routes that do NOT advance
          // this retro's _rev, so a blob built before any of them would clear
          // those fields while passing the revision check above.
          merged.actions = guardPersistedActions(currentTeam.retrospectives[idx]?.actions, merged.actions);
          currentTeam.retrospectives[idx] = merged;
        } else {
          // Nothing stored to compare with: every Jira link on it was planted.
          const created = { ...guarded.blob, id: retroId, teamId };
          if (Array.isArray(created.actions)) created.actions = newSessionActions(created.actions);
          currentTeam.retrospectives.unshift(created);
        }

        return currentTeam;
      });

      if (!result.success) {
        return res.status(500).json({ error: result.error });
      }
      if (refusal) {
        return res.status(400).json({ error: refusal });
      }

      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to update retrospective', err);
      res.status(500).json({ error: 'failed_to_update' });
    }
  });

  app.post('/api/team/:teamId/healthcheck/:hcId', teamWriteLimiter, async (req, res) => {
    try {
      const { teamId, hcId } = req.params;
      const { password, sessionToken, healthCheck, actorId } = req.body || {};

      const { error, via } = await authenticateTeam(teamId, password, sessionToken, { needsTeam: false });

      if (error) {
        return res.status(401).json({ error });
      }

      if (!healthCheck) {
        return res.status(400).json({ error: 'missing_healthcheck' });
      }
      if (!hasSessionShape(healthCheck)) {
        return res.status(400).json({ error: 'invalid_session' });
      }

      const seat = opensFacilitatorSeat(credentialOf({ authVia: via, sessionToken, tokenService }));
      let live;
      try {
        live = await liveSessionOf(teamId, hcId);
      } catch (readErr) {
        console.warn('[Server] Could not read the live health check a persist is judged against', readErr);
        return res.status(503).json({ error: 'session_read_failed' });
      }

      let refusal = null;
      const result = await atomicUpdateTeam(teamId, (currentTeam) => {
        refusal = null;
        if (!currentTeam.healthChecks) currentTeam.healthChecks = [];

        const idx = currentTeam.healthChecks.findIndex((h) => h.id === hcId);
        const guarded = persistedSession({ kind: 'healthCheck', incoming: healthCheck, stored: currentTeam.healthChecks[idx], live, currentTeam, actorId, seat });
        if (guarded.error) {
          refusal = guarded.error;
          return null;
        }
        if (idx !== -1) {
          // Rev guard (see the retrospective handler): drop a stale HTTP persist
          // so an out-of-date client blob can't overwrite a newer health check.
          if (isStalePersist(currentTeam.healthChecks[idx], guarded.blob)) {
            return null;
          }
          // Same guard as the retrospective handler. Health-check actions can
          // be closed, rated and created in Jira exactly like retro ones, and
          // this path replaced the whole session, so a stale blob erased their
          // done state, closing date, ratings and deferral with nothing
          // reporting a problem.
          const mergedHealthCheck = keepStoredName({ ...guarded.blob, id: hcId, teamId }, currentTeam.healthChecks[idx]);
          mergedHealthCheck.actions = guardPersistedActions(currentTeam.healthChecks[idx]?.actions, mergedHealthCheck.actions);
          currentTeam.healthChecks[idx] = mergedHealthCheck;
        } else {
          // Nothing stored to compare with: every Jira link on it was planted.
          const created = { ...guarded.blob, id: hcId, teamId };
          if (Array.isArray(created.actions)) created.actions = newSessionActions(created.actions);
          currentTeam.healthChecks.unshift(created);
        }

        return currentTeam;
      });

      if (!result.success) {
        return res.status(500).json({ error: result.error });
      }
      if (refusal) {
        return res.status(400).json({ error: refusal });
      }

      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to update health check', err);
      res.status(500).json({ error: 'failed_to_update' });
    }
  });

  /**
   * Renaming a retrospective or a health check is its own endpoint for the same
   * reason closing an action is (audit H35, reported from the field: renamed
   * retros went back to their original title).
   *
   * The Dashboard used to rename by persisting the **whole** blob through
   * `/retrospective/:retroId`, carrying whatever `_rev` its cached copy held.
   * Any retro that was actually run has had its stored revision advanced by the
   * live session since the Dashboard loaded, so that blob is stale by
   * definition and the rev guard dropped the entire write — correctly, on the
   * wrong payload. The route then answered `{ success: true }`, because an
   * aborted updater reads as "nothing to change", and the client persist is
   * fire-and-forget, so nothing reported a problem.
   *
   * A granular write carries no `_rev` and touches one field, so there is
   * nothing for the guard to reject and nothing for it to protect. It
   * deliberately does **not** bump the stored revision either: a title change
   * must not make every live client lose its next optimistic-concurrency race.
   */
  const registerRenameRoute = (path, collection, notFoundError) => {
    app.post(path, teamWriteLimiter, async (req, res) => {
      try {
        const { teamId, targetId } = req.params;
        const { password, sessionToken, name } = req.body || {};

        const { error } = await authenticateTeam(teamId, password, sessionToken, { needsTeam: false });

        if (error) {
          return res.status(401).json({ error });
        }

        // Trimmed and required, like the team-name paths (invariant 16): an
        // empty or whitespace-only title satisfies the form's `required`
        // attribute but leaves an unidentifiable entry on the Dashboard.
        const trimmed = typeof name === 'string' ? name.trim() : '';
        if (!trimmed) {
          return res.status(400).json({ error: 'missing_name' });
        }

        // Audit H34: success follows the write. The updater aborts when the id
        // matches nothing, which the store reports as "nothing to change" —
        // indistinguishable from a rename that landed unless we track it. A
        // rename to the name it already has is a *found* target, so it stays a
        // success rather than becoming a 404.
        let found = false;
        const result = await atomicUpdateTeam(teamId, (currentTeam) => {
          found = false;
          const list = currentTeam[collection];
          if (!Array.isArray(list)) return null;
          const idx = list.findIndex((entry) => entry && entry.id === targetId);
          if (idx === -1) return null;
          found = true;
          if (list[idx].name === trimmed) return null;
          list[idx].name = trimmed;
          return currentTeam;
        });

        if (!result.success) {
          return res.status(500).json({ error: result.error });
        }

        if (!found) {
          return res.status(404).json({ error: notFoundError });
        }

        res.json({ success: true });

        // After the answer, never before it: the rename the facilitator asked
        // for has landed, and carrying it into the live session is
        // best-effort (see liveSessionRename.js). Also when the team record
        // already had this name — a session that kept an older one, as in
        // incident ISS, is healed by renaming again.
        Promise.resolve()
          .then(() => liveSessionRename({ teamId, sessionId: targetId, name: trimmed }))
          .catch((propagationErr) => {
            console.warn('[Server] Failed to carry a rename into the live session', propagationErr);
          });
      } catch (err) {
        console.error('[Server] Failed to rename session', err);
        res.status(500).json({ error: 'failed_to_update' });
      }
    });
  };

  registerRenameRoute(
    '/api/team/:teamId/retrospective/:targetId/name',
    'retrospectives',
    'retrospective_not_found'
  );
  registerRenameRoute(
    '/api/team/:teamId/healthcheck/:targetId/name',
    'healthChecks',
    'healthcheck_not_found'
  );

  /**
   * Deleting one retrospective or health check (incident ISS).
   *
   * The Dashboard used to delete by sending its whole cached list to `/update`,
   * which stored it as is. A tab that had been open since before a retro was
   * created therefore deleted that retro too, live session and all, just by
   * deleting something else. This names one entry and removes that one, inside
   * the team record's write lock, so it can only ever remove what it names.
   *
   * The entry's actions move to the backlog first (promoteActionsToBacklog),
   * exactly as the client-side delete always did.
   */
  const registerSessionDeleteRoute = (path, collection, notFoundError) => {
    app.post(path, teamWriteLimiter, async (req, res) => {
      try {
        const { teamId, targetId } = req.params;
        const { password, sessionToken } = req.body || {};

        const { error } = await authenticateTeam(teamId, password, sessionToken, { needsTeam: false });

        if (error) {
          return res.status(401).json({ error });
        }

        // Success follows the write (audit H34): an updater that finds nothing
        // aborts, which the store reports as "nothing to change".
        let found = false;
        const result = await atomicUpdateTeam(teamId, (currentTeam) => {
          found = false;
          const list = currentTeam[collection];
          if (!Array.isArray(list)) return null;
          const idx = list.findIndex((entry) => entry && entry.id === targetId);
          if (idx === -1) return null;
          found = true;
          promoteActionsToBacklog(currentTeam, list[idx].actions);
          list.splice(idx, 1);
          return currentTeam;
        });

        if (!result.success) {
          return res.status(500).json({ error: result.error });
        }

        if (!found) {
          return res.status(404).json({ error: notFoundError });
        }

        res.json({ success: true });
      } catch (err) {
        console.error('[Server] Failed to delete session', err);
        res.status(500).json({ error: 'failed_to_delete' });
      }
    });
  };

  registerSessionDeleteRoute(
    '/api/team/:teamId/retrospective/:targetId/delete',
    'retrospectives',
    'retrospective_not_found'
  );
  registerSessionDeleteRoute(
    '/api/team/:teamId/healthcheck/:targetId/delete',
    'healthChecks',
    'healthcheck_not_found'
  );

  // Deleting one action, wherever it lives: the backlog, a retrospective, a
  // health check — an id can be in more than one at once, since deleting a
  // session copies its actions into the backlog. Same reason as the routes
  // above: the whole-list write it replaces could erase entries the caller had
  // never seen.
  app.post('/api/team/:teamId/action/delete', teamWriteLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, sessionToken, actionId } = req.body || {};

      const { error } = await authenticateTeam(teamId, password, sessionToken, { needsTeam: false });

      if (error) {
        return res.status(401).json({ error });
      }

      if (!actionId) {
        return res.status(400).json({ error: 'missing_action' });
      }

      let found = false;
      const result = await atomicUpdateTeam(teamId, (currentTeam) => {
        found = false;
        const without = (actions) => {
          if (!Array.isArray(actions)) return actions;
          const kept = actions.filter((action) => !(action && action.id === actionId));
          if (kept.length !== actions.length) found = true;
          return kept;
        };
        currentTeam.globalActions = without(currentTeam.globalActions);
        for (const retro of currentTeam.retrospectives || []) {
          if (retro) retro.actions = without(retro.actions);
        }
        for (const healthCheck of currentTeam.healthChecks || []) {
          if (healthCheck) healthCheck.actions = without(healthCheck.actions);
        }
        return found ? currentTeam : null;
      });

      if (!result.success) {
        return res.status(500).json({ error: result.error });
      }

      if (!found) {
        return res.status(404).json({ error: 'action_not_found' });
      }

      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to delete action', err);
      res.status(500).json({ error: 'failed_to_delete' });
    }
  });

  app.post('/api/team/:teamId/action', teamWriteLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, sessionToken, action, retroId, healthCheckId } = req.body || {};

      const { error } = await authenticateTeam(teamId, password, sessionToken, { needsTeam: false });

      if (error) {
        return res.status(401).json({ error });
      }

      if (!action || !action.id) {
        return res.status(400).json({ error: 'missing_action' });
      }

      const result = await atomicUpdateTeam(teamId, (currentTeam) => {
        if (!currentTeam.globalActions) currentTeam.globalActions = [];

        // Every branch folds the incoming action onto the stored one rather
        // than replacing it. `impactRatings` has one writer per participant, so
        // a caller holding a copy fetched before its neighbour voted would
        // otherwise erase that vote; `closedAt` and `impactDeferredBy` decide
        // which actions the next rating round asks about, so losing either
        // silently changes the round. See utils/actionImpact.js.
        //
        // The Jira link is the record's, never the caller's: only the Jira
        // route writes one, and a link written here would make that route
        // answer "already linked" for an issue that does not exist. Nor is an
        // AI check stored here: the Review phase sends the live session's copy
        // of the action, its check included, and the team record keeps none
        // (proposalReviews.js → withoutCheck).
        // Nor what a screen adds to the copy it shows (`originRetro`,
        // `originDate`, `contextText`; utils/actionState.js).
        const fold = (stored) =>
          withoutCheck(withRecordedJiraLink(currentTeam, stored, mergeActionImpactState(stored, withoutDisplayFields(action))));

        const globalIdx = currentTeam.globalActions.findIndex((a) => a.id === action.id);
        if (globalIdx !== -1) {
          currentTeam.globalActions[globalIdx] = fold(currentTeam.globalActions[globalIdx]);
          return currentTeam;
        }

        if (retroId && currentTeam.retrospectives) {
          const retro = currentTeam.retrospectives.find((r) => r.id === retroId);
          if (retro && retro.actions) {
            const retroActionIdx = retro.actions.findIndex((a) => a.id === action.id);
            if (retroActionIdx !== -1) {
              retro.actions[retroActionIdx] = fold(retro.actions[retroActionIdx]);
              return currentTeam;
            }
          }
        }

        if (healthCheckId && currentTeam.healthChecks) {
          const hc = currentTeam.healthChecks.find((h) => h.id === healthCheckId);
          if (hc && hc.actions) {
            const hcActionIdx = hc.actions.findIndex((a) => a.id === action.id);
            if (hcActionIdx !== -1) {
              hc.actions[hcActionIdx] = fold(hc.actions[hcActionIdx]);
              return currentTeam;
            }
          }
        }

        currentTeam.globalActions.unshift(fold(undefined));
        return currentTeam;
      });

      if (!result.success) {
        return res.status(500).json({ error: result.error });
      }

      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to update action', err);
      res.status(500).json({ error: 'failed_to_update' });
    }
  });

  /**
   * Record one participant's impact vote on one closed action.
   *
   * Deliberately narrow, for the same reason
   * `/api/team/:teamId/retrospective/:retroId/name` is: the whole-action route
   * sends an entire action built from whatever the caller last read, and the
   * ratings on it have one writer per participant. Two people voting in the
   * same second would race, and the loser's vote would vanish with nothing
   * reporting a problem.
   *
   * This request names a single key. `atomicTeamUpdate` serialises the two
   * updaters, each sets its own `impactRatings[userId]`, and both land. It
   * carries no revision and touches no other field, so it can never be the
   * reason some unrelated edit is dropped.
   *
   * `userId` comes from the body, like every other session write: the team
   * session token authenticates the *team*, not the individual, and the whole
   * collaborative model already rests on that. This adds no new trust.
   */
  app.post('/api/team/:teamId/action/impact', teamWriteLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, sessionToken, actionId, userId, vote, reset } = req.body || {};

      const { error } = await authenticateTeam(teamId, password, sessionToken, { needsTeam: false });

      if (error) {
        return res.status(401).json({ error });
      }

      if (!actionId) {
        return res.status(400).json({ error: 'missing_action_vote' });
      }

      // `reset` drops the whole map for one action, which is what a *later*
      // retrospective does when it puts a postponed action back to the team:
      // "Rate later" promises the question is asked again, and a vote left in
      // place is pre-filled next time, so that person is never re-asked.
      //
      // It lives on this route rather than in a new one because
      // `impactRatings` is owned here and nowhere else — the whole-action route
      // deliberately cannot touch the field (see mergeActionImpactState), so a
      // clear written anywhere else would be a second owner and the two would
      // eventually disagree.
      //
      // Clearing at re-presentation rather than at the deferral keeps the
      // "Rate later" toggle lossless: a mis-click stays undoable, and the votes
      // only go when the round that would have shown them actually reopens.
      const isReset = reset === true;

      // The vote is stored under this id as an object key, so it is validated
      // before it is ever used as one: `__proto__` would change the map's
      // prototype instead of recording a vote, and an unbounded string would
      // persist junk into the team record (CodeQL js/remote-property-injection).
      if (!isReset && !isValidRaterId(userId)) {
        return res.status(400).json({ error: 'invalid_user' });
      }

      // Refused rather than coerced: a '2' stored as a string would drop out of
      // every average silently, and surface months later as a wrong number.
      if (!isReset && !isValidImpactVote(vote === undefined ? null : vote)) {
        return res.status(400).json({ error: 'invalid_vote' });
      }

      let found = false;
      let notRateable = false;

      const result = await atomicUpdateTeam(teamId, (currentTeam) => {
        // Deliberately no retro/health-check hint from the caller: the scan is
        // cheap at a team's scale, and a hint would be a second way to locate
        // an action that could disagree with this one — a vote silently dropped
        // because the client named the wrong home is worse than a short scan.
        const buckets = [
          currentTeam.globalActions || [],
          ...(currentTeam.retrospectives || []).map((r) => r.actions || []),
          ...(currentTeam.healthChecks || []).map((h) => h.actions || [])
        ];

        for (const bucket of buckets) {
          const action = bucket.find((a) => a && a.id === actionId);
          if (!action) continue;

          // The row can still be on a participant's screen after the
          // facilitator re-opens the action. Accepting the vote then would
          // publish an impact score for unfinished work, so the target has to
          // still be what the round asked about.
          if (!action.done || !action.closedAt || action.type === 'proposal') {
            notRateable = true;
            return null;
          }

          found = true;

          if (isReset) {
            // Nothing stored: abort rather than rewrite the record untouched,
            // and still report success — re-presenting an action nobody rated
            // is the ordinary case, not a failure.
            if (!action.impactRatings) return null;
            delete action.impactRatings;
            return currentTeam;
          }

          const ratings = withRaterVote(action.impactRatings, userId, vote);

          if (Object.keys(ratings).length > 0) action.impactRatings = ratings;
          else delete action.impactRatings;

          return currentTeam;
        }

        // Nothing to change: abort the update rather than writing the record
        // back untouched.
        return null;
      });

      if (!result.success) {
        return res.status(500).json({ error: result.error });
      }

      // Success follows the write, never the preliminary read: an aborted
      // updater reads as "nothing to change", so the handler must report the
      // 404 rather than a 200 for a vote stored nowhere.
      if (notRateable) {
        return res.status(409).json({ error: 'action_not_rateable' });
      }

      if (!found) {
        return res.status(404).json({ error: 'action_not_found' });
      }

      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to record action impact vote', err);
      res.status(500).json({ error: 'failed_to_update' });
    }
  });

  app.post('/api/team/:teamId/members', teamWriteLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, sessionToken, members, archivedMembers } = req.body || {};

      const { error } = await authenticateTeam(teamId, password, sessionToken, { needsTeam: false });

      if (error) {
        return res.status(401).json({ error });
      }

      const result = await atomicUpdateTeam(teamId, (currentTeam) => {
        // Member addresses are identities on the client, so they are cleaned by
        // the shared rule — the one the startup heal applies to stored rosters.
        // Cleaned, never refused: a roster write carries joins, and refusing it
        // over one member's address would drop the people joining with it. A
        // value that does not parse, or whose cleaned form another member
        // already holds, is stored as sent (`cleanRosterEmails` says why). A
        // list the request leaves out is still read, from the stored record,
        // so a member it holds counts when another is checked against it.
        // A name its owner changed (`/member/name`) is dated, and only that
        // route writes the date: a copy that does not carry exactly the
        // stored date keeps the stored name, and no date a copy brings is
        // stored. A roster cached before the rename never puts the old name
        // back (teamMemberNameRoutes.js, `keepRenamedNames`).
        const storedRows = storedMemberRows(currentTeam);
        const roster = cleanRosterEmails(
          members !== undefined ? keepRenamedNames(members, storedRows) : currentTeam.members,
          archivedMembers !== undefined ? keepRenamedNames(archivedMembers, storedRows) : currentTeam.archivedMembers
        );
        if (members !== undefined) {
          currentTeam.members = roster.members;
        }
        if (archivedMembers !== undefined) {
          currentTeam.archivedMembers = roster.archivedMembers;
        }
        return currentTeam;
      });

      if (!result.success) {
        return res.status(500).json({ error: result.error });
      }

      // Every join writes the roster, and the joiner's client never read the
      // answer (`persistMembers` reads only `error`, in every release since
      // the route exists): sending the whole team back cost each new
      // participant a second copy of the history.
      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to update members', err);
      res.status(500).json({ error: 'failed_to_update' });
    }
  });

  app.post('/api/team/:teamId/password', teamWriteLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, newPassword } = req.body || {};

      // Changing the credential requires the current credential: a session
      // token is deliberately not accepted here, so a leaked or stolen token
      // can never rotate the team password and durably take over the team
      // (stage-7c resolution of the open decision recorded after stage 7b).
      const { error } = await authenticateTeam(teamId, password, undefined);

      if (error) {
        return res.status(401).json({ error });
      }

      // Audit H39. Deliberately *after* `authenticateTeam` above: the policy
      // must not answer 400 to a caller who has not proved it holds the current
      // credential, or the route tells an anonymous prober which passwords the
      // rule would accept.
      if (!isPasswordLongEnough(newPassword)) {
        return res.status(400).json({ error: PASSWORD_TOO_SHORT_ERROR });
      }

      const newPasswordHash = await hashPassword(newPassword);
      // Decision D3b: the same transaction gives the team a new session
      // epoch, so every session token minted before — on every device, in
      // every live session — stops working at once.
      const result = await atomicUpdateTeam(teamId, (currentTeam) => {
        currentTeam.passwordHash = newPasswordHash;
        // Rotating the password revokes every outstanding invite link by
        // bumping the invite epoch (stage 7e) — matching the pre-7e behavior
        // where rotation broke links because they embedded the old password.
        currentTeam.inviteEpoch = getTeamInviteEpoch(currentTeam) + 1;
        return currentTeam;
      }, { rotateSessionEpoch: true });

      if (!result.success) {
        return res.status(500).json({ error: result.error });
      }

      await securityEvents.record(req, {
        action: SECURITY_ACTIONS.TEAM_PASSWORD_CHANGE,
        actor: `team:${teamId}`,
        outcome: 'success',
        target: teamId,
        detail: { sessionsRevoked: true }
      });
      // The caller proved it holds the current credential and set the new
      // one, so it alone is handed a token under the new epoch: the
      // facilitator who changed the password keeps working, and their client
      // shares it with its other tabs. A 41.0 client ignores the field and
      // keeps authenticating by the new password it holds.
      // This route takes the current password and nothing else, so the new
      // session is a password session: it may link the team to the caller's
      // single sign-on again, under the new epoch (`docs/agents/sso.md`).
      const sessionToken = tokenService.createSessionToken(teamId, null, { sessionEpoch: result.sessionEpoch, via: 'team-password' });
      res.json({ success: true, sessionToken });
      // After the answer and best-effort, like the live-session rename: HTTP
      // is revoked already (every request reads the epoch); this cuts the live
      // sockets, here and on the other pods.
      sessionRevocation.revokeTeamSessions(teamId).catch((err) => {
        console.warn('[Server] Session revocation after a password change failed', err);
      });
    } catch (err) {
      console.error('[Server] Failed to change password', err);
      res.status(500).json({ error: 'failed_to_update' });
    }
  });

  app.post('/api/team/:teamId/delete', teamWriteLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, sessionToken } = req.body || {};

      const { team, error } = await authenticateTeam(teamId, password, sessionToken);

      if (error) {
        return res.status(401).json({ error });
      }

      // The feedbacks are orphaned into `retro-meta`, and the index and record
      // go in that order — `teamDeletion.js`, shared with the super admin's
      // deletion so the two cannot drift. A team deleting itself is never
      // refused and never moves its feedbacks into a merged team, even when it
      // is a merge source: that is the super admin's confirmed decision
      // (`/api/super-admin/delete-team`), where the change checks live too.
      // Here the facilitator typed the team name back to delete its content.
      await deleteTeamAndPreserveFeedbacks({ dataStore, team });

      await securityEvents.record(req, {
        action: SECURITY_ACTIONS.TEAM_DELETE,
        actor: `team:${teamId}`,
        outcome: 'success',
        target: teamId,
        detail: { name: team.name }
      });
      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to delete team', err);
      res.status(500).json({ error: 'failed_to_delete' });
    }
  });

  // Audit H5: unauthenticated and it reads the team index on every call, so it
  // shares the read budget of its sibling anonymous index read,
  // `/api/team/list` — one budget an attacker cannot double by alternating.
  app.get('/api/team/exists/:teamName', teamReadLimiter, async (req, res) => {
    try {
      // Express already percent-decodes route parameters, so decoding again
      // here was a *second* decode. It threw `URIError` on any name holding a
      // bare `%` — answered 500, which `dataService.renameTeam` surfaces as
      // "please try again", forever, so no team could ever be renamed to
      // "Sprint 50%" — and it silently answered about a different name whenever
      // a decoded name still looked encoded ("a%20b" was checked as "a b").
      // Trimmed for the same reason creation and rename trim: the three must
      // agree on what a given name resolves to.
      const { teamName } = req.params;
      const index = await dataStore.loadTeamIndex();
      const exists = index.has(teamName.trim().toLowerCase());
      res.json({ exists });
    } catch (err) {
      console.error('[Server] Failed to check team existence', err);
      res.status(500).json({ error: 'check_failed' });
    }
  });
};

export { registerTeamRoutes };

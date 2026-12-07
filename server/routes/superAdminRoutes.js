import express from 'express';
import { randomBytes } from 'crypto';
import rateLimit from 'express-rate-limit';
import {
  getRestoreMaxBodyBytes,
  getRestoreMaxDecompressedBytes,
  parseRestoreArchiveBody
} from '../services/restoreArchive.js';
import { hashPassword } from '../services/passwordHashing.js';
import { isPasswordLongEnough, PASSWORD_TOO_SHORT_ERROR } from '../../utils/passwordPolicy.js';
// Stored text is cut without ever halving an emoji (utils/textCut.js).
import { cutCodeUnits } from '../../utils/textCut.js';
import { migrateLegacyPasswords } from '../services/passwordMigration.js';
import { healStoredEmails } from '../services/emailMigration.js';
import { INVALID_EMAIL_ERROR, parseEmailInput } from '../../utils/emailAddress.js';
import { getTeamInviteEpoch } from '../services/teamService.js';
import { claimTeamNameKey, nameHeldByAnotherRecord, releaseTeamNameKey, releaseTeamNameKeys } from '../services/teamNameIndex.js';
import { SECURITY_ACTIONS, NO_OP_SECURITY_EVENTS } from '../services/securityEvents.js';
import { NO_OP_SESSION_REVOCATION } from '../services/sessionRevocation.js';
import { NO_OP_PROPOSAL_REVIEWS } from '../services/proposalReviews.js';
import { registerSuperAdminTeamMergeRoutes } from './superAdminTeamMergeRoutes.js';
import { registerSuperAdminTeamRestoreRoutes } from './superAdminTeamRestoreRoutes.js';
import { registerSuperAdminBackupImportRoutes } from './superAdminBackupImportRoutes.js';
import { createSuperAdminHeaderAuth } from './superAdminHeaderAuth.js';
import { createArchiveBodyErrorHandler } from './archiveBodyErrors.js';
import { archiveShapeProblem } from '../services/archiveShape.js';
import { registerJiraAdminRoutes } from './jiraRoutes.js';
import { createRestoreGate, RESTORE_IN_PROGRESS_ERROR } from '../services/restoreGate.js';
import { createRepeatCoalescer } from '../services/logCoalescer.js';

const registerSuperAdminRoutes = ({
  app,
  io,
  dataStore,
  tokenService,
  mailerService,
  logService,
  escapeHtml,
  superAdminPassword,
  sessionCache,
  backupService,
  aiService,
  serverRuntime = { multiPodAdapter: false },
  restoreMaxDecompressedBytes = undefined,
  // Tests only, like the one above: the upload cap of the raw-archive routes
  // (`/restore` and `/backups/import`), otherwise RESTORE_MAX_BODY_MB.
  restoreMaxBodyBytes = undefined,
  // Audit H45. Defaulted to a no-op so the route suites that build their own
  // app need no change — which is exactly why forgetting to wire it in
  // `server.js` would leave every test green and record nothing in production.
  // `__tests__/securityEventAudit` asserts the real wiring against `server.js`
  // itself; that check is the price of this default.
  securityEvents = NO_OP_SECURITY_EVENTS,
  // Decision D3b — cuts the live-session sockets of a team whose password
  // changed (update-password, the single-team restore of a deleted team) and
  // re-checks every socket after a whole-store restore. A no-op by default for
  // the reason given for `securityEvents`; `server.js` is the wiring.
  sessionRevocation = NO_OP_SESSION_REVOCATION,
  // The automatic AI check of actions (49.0) caches the AI switch per pod: a
  // saved configuration makes this pod read it again. A no-op by default for
  // the reason given for `securityEvents`; `server.js` is the wiring.
  proposalReviews = NO_OP_PROPOSAL_REVIEWS,
  // What the Jira route tests inject into the Jira client (short timeouts).
  jiraClientOptions = {}
}) => {
  const maxRestoreArchiveBytes = restoreMaxBodyBytes ?? getRestoreMaxBodyBytes();
  // Shared by the three restore routes (two here, one in
  // `superAdminTeamRestoreRoutes.js`): see `server/services/restoreGate.js`.
  const restoreGate = createRestoreGate();
  const maxRestoreDecompressedBytes = restoreMaxDecompressedBytes ?? getRestoreMaxDecompressedBytes();
  const shouldSkipSuperAdminLimit = () => !superAdminPassword;

  // A super-admin restore rewrites the shared store (faithful replace: ghost
  // teams removed, live session state cleared). Every pod's in-memory session
  // cache must be dropped so no replica serves or re-persists pre-restore
  // state. This pod clears its own cache directly; the cross-pod broadcast
  // reaches the others via the Socket.IO adapter (skipped on single-pod
  // deployments, whose in-memory adapter does not support serverSideEmit).
  //
  // Decision D3b: the replace may also have given teams a new session epoch
  // (a password rolled back, a team brought back or deleted), so this pod
  // re-checks every live socket against its team's epoch, and the other pods
  // do the same on `sessions-invalidated` (socketHandlers.js).
  const invalidateSessionCaches = () => {
    if (sessionCache && typeof sessionCache.clear === 'function') {
      sessionCache.clear();
    }
    if (serverRuntime?.multiPodAdapter && typeof io.serverSideEmit === 'function') {
      try {
        io.serverSideEmit('sessions-invalidated');
      } catch (err) {
        console.warn('[Server] Failed to broadcast cross-pod session invalidation', err);
      }
    }
    sessionRevocation.sweepAllLocal().catch((err) => {
      console.warn('[Server] Session revocation sweep after a restore failed', err);
    });
  };

  // Decision D1 / H23 prerequisite 2 — a restore is the one operation that can
  // put legacy plaintext password records *back* into a store the startup
  // migration already cleaned. The startup pass runs once, at boot; an archive
  // predating hashing rewrites the store long after that, and nothing would run
  // over it again. Today those records still authenticate through the
  // plaintext-compare fallback, so the cost is readable passwords in the
  // database; once the fallback is removed (H23) the same restore would leave
  // those teams unable to log in at all.
  //
  // It runs *after* the replace, on the restored records, and its result is
  // deliberately not allowed to change the restore's outcome: the pass never
  // throws, and a restore that really happened must not be reported as failed —
  // that would send an administrator into a second rollback of state that is
  // already correct.
  const rehashRestoredPasswords = async () => {
    const result = await migrateLegacyPasswords({ dataStore });
    if (result.upgraded > 0) {
      console.info(`[Server] Restore: hashed ${result.upgraded} legacy password record(s) from the archive`);
    }
  };

  // The same reasoning for email addresses: an archive taken before the shared
  // rule (`utils/emailAddress.js`) puts values like `…@etat.ge.ch;` back, and
  // the startup heal will not see them until the next boot. It runs after the
  // replace and never throws, so it cannot change the restore's outcome either.
  const healRestoredEmails = async () => {
    await healStoredEmails({ dataStore });
  };

  // Note this is a *separate* limiter from the team one and does not read
  // `AUTH_RATE_LIMIT_MAX`: guarding one shared admin password is a different
  // problem from guarding a whole office's page loads, so the cap stays fixed
  // at 5 wrong passwords per quarter of an hour.
  //
  // Scoped to 401 for the same reason as the team limiter: a wrong password is
  // what deserves metering, whereas a super admin who signs in successfully a
  // few times in a row — or hits a 503 because the feature is unconfigured —
  // should never lock themselves out of their own panel.
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: { error: 'too_many_attempts', retryAfter: '15 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipSuperAdminLimit,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401
  });

  const superAdminSessionValidationLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    message: { error: 'too_many_requests', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipSuperAdminLimit
  });

  const superAdminReadLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    message: { error: 'too_many_requests', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipSuperAdminLimit,
    skipSuccessfulRequests: true
  });

  const superAdminActionLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: { error: 'too_many_attempts', retryAfter: '15 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipSuperAdminLimit
  });

  const superAdminPollingLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    message: { error: 'too_many_attempts', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false
  });
  // Merging two teams and deleting a team (`superAdminTeamMergeRoutes.js`).
  // Registered here, not in `server.js`, so these routes share this
  // registrar's dependencies — `securityEvents` above all — and its route
  // inventory test.
  registerSuperAdminTeamMergeRoutes({
    app,
    io,
    dataStore,
    tokenService,
    sessionCache,
    backupService,
    securityEvents,
    serverRuntime,
    skipRateLimit: shouldSkipSuperAdminLimit
  });
  // Restoring one team from a stored backup (`superAdminTeamRestoreRoutes.js`),
  // registered here for the same reasons.
  registerSuperAdminTeamRestoreRoutes({
    app,
    io,
    dataStore,
    tokenService,
    sessionCache,
    backupService,
    securityEvents,
    sessionRevocation,
    afterRestore: async () => {
      await rehashRestoredPasswords();
      await healRestoredEmails();
    },
    restoreGate,
    skipRateLimit: shouldSkipSuperAdminLimit
  });
  // Importing a backup file as a backup row (`superAdminBackupImportRoutes.js`),
  // registered here for the same reasons. It takes its own per-pod gate, not
  // `restoreGate`: it writes one `backups` row and nothing a restore writes.
  registerSuperAdminBackupImportRoutes({
    app,
    tokenService,
    backupService,
    securityEvents,
    maxBodyBytes: maxRestoreArchiveBytes,
    maxDecompressedBytes: maxRestoreDecompressedBytes,
    skipRateLimit: shouldSkipSuperAdminLimit
  });
  // The deployment's Jira connection (`jiraRoutes.js`), beside the AI
  // settings in the console, registered here for the same reasons.
  registerJiraAdminRoutes({
    app,
    dataStore,
    tokenService,
    logService,
    securityEvents,
    skipRateLimit: shouldSkipSuperAdminLimit,
    jiraClientOptions
  });

  app.post('/api/super-admin/verify', authLimiter, async (req, res) => {
    const { password } = req.body || {};

    if (!superAdminPassword) {
      return res.status(503).json({ error: 'super_admin_not_configured' });
    }

    if (tokenService.validateSuperAdminAuth({ password })) {
      const sessionToken = tokenService.createSuperAdminToken();
      await securityEvents.record(req, {
        action: SECURITY_ACTIONS.SUPER_ADMIN_LOGIN,
        actor: 'super-admin',
        outcome: 'success'
      });
      return res.json({ success: true, sessionToken });
    }

    // The failure is the row that matters: a trail holding only successes
    // cannot show an attempt to guess the one shared password.
    await securityEvents.record(req, {
      action: SECURITY_ACTIONS.SUPER_ADMIN_LOGIN,
      actor: 'anonymous',
      outcome: 'failure'
    });
    return res.status(401).json({ error: 'invalid_password' });
  });

  app.post('/api/super-admin/validate-session', superAdminSessionValidationLimiter, (req, res) => {
    const { sessionToken } = req.body || {};

    if (!superAdminPassword) {
      return res.status(503).json({ error: 'super_admin_not_configured' });
    }

    if (!sessionToken || !tokenService.validateSuperAdminToken(sessionToken)) {
      return res.status(401).json({ error: 'invalid_or_expired_token' });
    }

    return res.json({ success: true });
  });

  app.post('/api/super-admin/teams', superAdminReadLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      // Summary projection: the dashboard only needs roster-level fields, not
      // each team's full retrospective/health-check history.
      const summaries = await dataStore.loadTeamSummaries({ withMergeProvenance: true, withRetrospectiveCount: true });
      const sanitizedTeams = summaries.map((t) => ({
        id: t.id,
        name: t.name,
        facilitatorEmail: t.facilitatorEmail,
        members: (t.members || []).map((m) => ({ id: m.id, name: m.name, color: m.color, role: m.role })),
        lastConnectionDate: t.lastConnectionDate,
        // How many retrospectives the team holds, open boards and those in
        // progress included (the list its Dashboard shows): a count, never ids.
        retrospectiveCount: t.retrospectiveCount,
        // Which teams a merged team was built from (`teamMerge.js`), without
        // the fingerprints and id maps the deletion step reads server-side.
        // `verified`: the merge signed it. An unsigned entry is shown as such —
        // a team could write `mergedFrom` itself before this release, and a
        // deployment without a stable SESSION_TOKEN_SECRET loses the signatures
        // at its next restart — and is never trusted to move feedbacks.
        mergedFrom: (Array.isArray(t.mergedFrom) ? t.mergedFrom : [])
          .filter((entry) => entry && typeof entry.teamId === 'string')
          .map((entry) => ({
            teamId: entry.teamId,
            name: entry.name,
            mergedAt: entry.mergedAt,
            verified: Boolean(tokenService.verifyMergeProvenance?.(t.id, entry))
          }))
      }));
      res.json({ teams: sanitizedTeams });
    } catch (err) {
      console.error('[Server] Failed to load persisted data', err);
      res.status(500).json({ error: 'failed_to_load' });
    }
  });

  app.post('/api/super-admin/feedbacks', superAdminReadLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      // Projection: pulls only each team's id/name/teamFeedbacks in SQL instead
      // of deserializing every team's full retrospective history (audit R10).
      const teams = await dataStore.loadAllTeamFeedbacks();
      const meta = await dataStore.loadMetaData();

      const feedbacks = teams.flatMap((team) =>
        (team.teamFeedbacks || []).map((feedback) => ({
          ...feedback,
          teamId: feedback.teamId || team.id,
          teamName: feedback.teamName || team.name,
          isRead: feedback.isRead ?? false,
          status: feedback.status || 'pending'
        }))
      );
      const orphaned = (meta.orphanedFeedbacks || []).map((feedback) => ({
        ...feedback,
        isRead: feedback.isRead ?? false,
        status: feedback.status || 'pending'
      }));
      feedbacks.push(...orphaned);
      feedbacks.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
      res.json({ feedbacks });
    } catch (err) {
      console.error('[Server] Failed to load feedbacks', err);
      res.status(500).json({ error: 'failed_to_load' });
    }
  });

  app.post('/api/super-admin/update-email', superAdminActionLimiter, async (req, res) => {
    const { teamId, facilitatorEmail } = req.body || {};

    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    if (!teamId) {
      return res.status(400).json({ error: 'missing_team_id' });
    }

    // The shared rule (`utils/emailAddress.js`). This field sits outside any
    // form in the console, so nothing in the browser ever validated it; an
    // empty value still clears the address.
    const recoveryEmail = parseEmailInput(facilitatorEmail);
    if (!recoveryEmail.ok) {
      return res.status(400).json({ error: INVALID_EMAIL_ERROR });
    }

    try {
      let changed = false;
      const result = await dataStore.atomicTeamUpdate(teamId, (team) => {
        changed = (team.facilitatorEmail || null) !== (recoveryEmail.email || null);
        if (recoveryEmail.email) {
          team.facilitatorEmail = recoveryEmail.email;
        } else {
          delete team.facilitatorEmail;
        }
        return team;
      });
      if (!result.success) {
        return res.status(404).json({ error: 'team_not_found' });
      }
      if (changed) {
        await securityEvents.record(req, {
          action: SECURITY_ACTIONS.TEAM_RECOVERY_EMAIL_CHANGE,
          actor: 'super-admin',
          outcome: 'success',
          target: teamId,
          detail: { cleared: !recoveryEmail.email }
        });
      }
      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to update email', err);
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  app.post('/api/super-admin/feedbacks/update', superAdminActionLimiter, async (req, res) => {
    const { teamId, feedbackId, updates } = req.body || {};

    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    if (!teamId || !feedbackId || !updates) {
      return res.status(400).json({ error: 'missing_feedback_data' });
    }

    try {
      let statusChanged = false;
      let oldStatus = null;
      let newStatus = null;
      let feedbackTitle = null;
      let feedbackType = null;
      let teamEmail = null;
      let teamName = null;

      const team = await dataStore.loadTeam(teamId);
      // Audit H22, extended: `applied` follows the *write*, not the preliminary
      // read, so a feedback deleted by its team between the two is reported as
      // a 404 instead of a status change the admin was told had landed. Assign
      // rather than set — `atomicMetaUpdate` runs its updater again when its
      // transaction fails.
      let applied = false;

      if (team && team.teamFeedbacks) {
        const feedback = team.teamFeedbacks.find((f) => f.id === feedbackId);
        if (feedback) {
          const updateResult = await dataStore.atomicTeamUpdate(teamId, (t) => {
            const fb = (t.teamFeedbacks || []).find((f) => f.id === feedbackId);
            applied = !!fb;
            if (!fb) return null;

            if (updates.status && updates.status !== fb.status) {
              statusChanged = true;
              oldStatus = fb.status;
              newStatus = updates.status;
              feedbackTitle = fb.title;
              feedbackType = fb.type;
              teamEmail = t.facilitatorEmail;
              teamName = t.name;
            }

            Object.assign(fb, updates);
            if (!fb.teamName) fb.teamName = t.name;
            if (!fb.teamId) fb.teamId = t.id;
            return t;
          });

          if (!updateResult.success) {
            return res.status(503).json({ error: 'failed_to_save' });
          }
        }
      }

      if (!applied) {
        await dataStore.atomicMetaUpdate((meta) => {
          if (!Array.isArray(meta.orphanedFeedbacks)) return null;
          const feedback = meta.orphanedFeedbacks.find((f) => f.id === feedbackId);
          applied = !!feedback;
          if (!feedback) return null;

          if (updates.status && updates.status !== feedback.status) {
            statusChanged = true;
            oldStatus = feedback.status;
            newStatus = updates.status;
            feedbackTitle = feedback.title;
            feedbackType = feedback.type;
            teamName = feedback.teamName;
          }

          Object.assign(feedback, updates);
          if (!feedback.teamName) feedback.teamName = 'Deleted Team';
          if (!feedback.teamId) feedback.teamId = teamId;
          return meta;
        });
      }

      if (!applied) {
        return res.status(404).json({ error: 'feedback_not_found' });
      }

      if (statusChanged && teamEmail && mailerService.smtpEnabled && mailerService.mailer) {
        const statusLabels = {
          pending: 'Pending',
          in_progress: 'In Progress',
          resolved: 'Resolved',
          rejected: 'Rejected'
        };
        const statusEmojis = {
          pending: '⏳',
          in_progress: '🔄',
          resolved: '✅',
          rejected: '❌'
        };
        const typeLabel = feedbackType === 'bug' ? 'Bug Report' : 'Feature Request';
        const safeFeedbackTitle = escapeHtml(feedbackTitle);
        const safeTeamName = escapeHtml(teamName);

        try {
          await mailerService.mailer.sendMail({
            from: process.env.FROM_EMAIL || process.env.SMTP_USER,
            to: teamEmail,
            subject: `${statusEmojis[newStatus]} Feedback Status Updated: ${feedbackTitle}`,
            text: `Hello ${teamName},

The status of your ${typeLabel} has been updated.

Title: ${feedbackTitle}
Previous Status: ${statusLabels[oldStatus]}
New Status: ${statusLabels[newStatus]}

---
This notification was sent because your feedback status was updated in RetroGemini.
`,
            html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
  <h2 style="color: #4f46e5;">
    ${statusEmojis[newStatus]} Feedback Status Updated
  </h2>
  <p>Hello <strong>${safeTeamName}</strong>,</p>
  <p>The status of your ${typeLabel} has been updated.</p>
  <div style="background: #f8fafc; border-radius: 8px; padding: 16px; margin: 16px 0;">
    <h3 style="margin: 0 0 8px 0; color: #1e293b;">${safeFeedbackTitle}</h3>
    <p style="margin: 4px 0; color: #64748b; font-size: 14px;">
      <strong>Previous Status:</strong> <span style="color: #94a3b8;">${statusLabels[oldStatus]}</span><br>
      <strong>New Status:</strong> <span style="color: ${newStatus === 'resolved' ? '#16a34a' : newStatus === 'rejected' ? '#dc2626' : newStatus === 'in_progress' ? '#2563eb' : '#ca8a04'}; font-weight: bold;">${statusLabels[newStatus]}</span>
    </p>
  </div>
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
  <p style="color: #94a3b8; font-size: 12px;">
    This notification was sent because your feedback status was updated in RetroGemini.
  </p>
</div>
`
          });
          logService.addServerLog('info', 'email', `Feedback status notification sent to ${teamEmail} for: ${feedbackTitle}`);
        } catch (emailErr) {
          console.error('[Server] Failed to send feedback status notification email', emailErr);
          logService.addServerLog('warn', 'email', `Failed to send feedback status notification to ${teamEmail}: ${emailErr.message}`);
        }
      }

      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to update feedback', err);
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  app.post('/api/super-admin/feedbacks/delete', superAdminActionLimiter, async (req, res) => {
    const { teamId, feedbackId } = req.body || {};

    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    if (!teamId || !feedbackId) {
      return res.status(400).json({ error: 'missing_feedback_data' });
    }

    try {
      let feedbackTitle = null;
      let feedbackType = null;
      let teamEmail = null;
      let teamName = null;

      const team = await dataStore.loadTeam(teamId);
      let found = false;

      if (team && team.teamFeedbacks) {
        const feedback = team.teamFeedbacks.find((f) => f.id === feedbackId);
        if (feedback) {
          found = true;
          feedbackTitle = feedback.title;
          feedbackType = feedback.type;
          teamEmail = team.facilitatorEmail;
          teamName = team.name;
          const deleteResult = await dataStore.atomicTeamUpdate(teamId, (t) => {
            t.teamFeedbacks = (t.teamFeedbacks || []).filter((f) => f.id !== feedbackId);
            return t;
          });

          if (!deleteResult.success) {
            return res.status(503).json({ error: 'failed_to_save' });
          }
        }
      }

      if (!found) {
        await dataStore.atomicMetaUpdate((meta) => {
          if (!Array.isArray(meta.orphanedFeedbacks)) return null;
          const feedback = meta.orphanedFeedbacks.find((f) => f.id === feedbackId);
          if (!feedback) return null;
          feedbackTitle = feedback.title;
          feedbackType = feedback.type;
          teamName = feedback.teamName;
          meta.orphanedFeedbacks = meta.orphanedFeedbacks.filter((f) => f.id !== feedbackId);
          return meta;
        });
      }

      if (feedbackTitle && teamEmail && mailerService.smtpEnabled && mailerService.mailer) {
        const typeLabel = feedbackType === 'bug' ? 'Bug Report' : 'Feature Request';
        const safeFeedbackTitle = escapeHtml(feedbackTitle);
        const safeTeamName = escapeHtml(teamName);

        try {
          await mailerService.mailer.sendMail({
            from: process.env.FROM_EMAIL || process.env.SMTP_USER,
            to: teamEmail,
            subject: `🗑️ Feedback Deleted: ${feedbackTitle}`,
            text: `Hello ${teamName},

Your ${typeLabel} "${feedbackTitle}" has been deleted by the administrator.

If you have questions about this action, please contact the administrator.

---
This notification was sent from RetroGemini.
`,
            html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
  <h2 style="color: #dc2626;">🗑️ Feedback Deleted</h2>
  <p>Hello <strong>${safeTeamName}</strong>,</p>
  <p>Your ${typeLabel} "<strong>${safeFeedbackTitle}</strong>" has been deleted by the administrator.</p>
  <p>If you have questions about this action, please contact the administrator.</p>
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
  <p style="color: #94a3b8; font-size: 12px;">This notification was sent from RetroGemini.</p>
</div>
`
          });
          logService.addServerLog('info', 'email', `Feedback deletion notification sent to ${teamEmail} for: ${feedbackTitle}`);
        } catch (emailErr) {
          console.error('[Server] Failed to send feedback deletion notification', emailErr);
        }
      }

      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to delete feedback', err);
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  app.post('/api/super-admin/feedbacks/comment', superAdminActionLimiter, async (req, res) => {
    const { teamId, feedbackId, content } = req.body || {};

    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    if (!teamId || !feedbackId || !content) {
      return res.status(400).json({ error: 'missing_comment_data' });
    }

    try {
      let feedbackTitle = null;
      let feedbackType = null;
      let teamEmail = null;
      let teamName = null;

      const commentId = `comment_${Date.now()}_${randomBytes(3).toString('hex')}`;
      const newComment = {
        id: commentId,
        feedbackId,
        teamId: 'super-admin',
        teamName: 'Super Admin',
        authorId: 'super-admin',
        authorName: 'Super Admin',
        content: cutCodeUnits(content.trim(), 1000),
        createdAt: new Date().toISOString(),
        isAdmin: true
      };

      const team = await dataStore.loadTeam(teamId);
      // Audit H22, extended to this route: `stored` must follow the *write*,
      // never the preliminary read. The updater re-checks the target against
      // the state the store hands it, and an aborted updater is reported as
      // "nothing to change" — indistinguishable from a successful write unless
      // tracked here. A team may delete its feedback while the admin is
      // replying, and answering 200 then threw the reply away:
      // `SuperAdmin.tsx` reads `response.ok`, closes the composer and says
      // "Comment added successfully". Assign rather than set, because
      // `atomicMetaUpdate` runs its updater again when its transaction fails,
      // and only the last attempt decided the outcome.
      let stored = false;

      if (team && team.teamFeedbacks) {
        const feedback = team.teamFeedbacks.find((f) => f.id === feedbackId);
        if (feedback) {
          const commentResult = await dataStore.atomicTeamUpdate(teamId, (t) => {
            const fb = (t.teamFeedbacks || []).find((f) => f.id === feedbackId);
            stored = !!fb;
            if (!fb) return null;
            // Read from the state actually written, not from the earlier
            // snapshot: the notification below must describe what is on the
            // board, and it is the reason a phantom success was not merely a
            // wrong status code — it mailed the team about a comment that does
            // not exist.
            feedbackTitle = fb.title;
            feedbackType = fb.type;
            teamEmail = t.facilitatorEmail;
            teamName = t.name;
            if (!fb.comments) fb.comments = [];
            fb.comments.push(newComment);
            return t;
          });

          if (!commentResult.success) {
            return res.status(503).json({ error: 'failed_to_save' });
          }
        }
      }

      if (!stored) {
        await dataStore.atomicMetaUpdate((meta) => {
          if (!Array.isArray(meta.orphanedFeedbacks)) return null;
          const feedback = meta.orphanedFeedbacks.find((f) => f.id === feedbackId);
          stored = !!feedback;
          if (!feedback) return null;
          feedbackTitle = feedback.title;
          feedbackType = feedback.type;
          teamName = feedback.teamName;
          if (!feedback.comments) feedback.comments = [];
          feedback.comments.push(newComment);
          return meta;
        });
      }

      if (!stored) {
        return res.status(404).json({ error: 'feedback_not_found' });
      }

      if (feedbackTitle && teamEmail && mailerService.smtpEnabled && mailerService.mailer) {
        const typeLabel = feedbackType === 'bug' ? 'Bug Report' : 'Feature Request';
        const safeFeedbackTitle = escapeHtml(feedbackTitle);
        const safeTeamName = escapeHtml(teamName);
        const safeContent = escapeHtml(newComment.content);

        try {
          await mailerService.mailer.sendMail({
            from: process.env.FROM_EMAIL || process.env.SMTP_USER,
            to: teamEmail,
            subject: `💬 Admin Comment on: ${feedbackTitle}`,
            text: `Hello ${teamName},

The administrator has added a comment on your ${typeLabel} "${feedbackTitle}":

"${newComment.content}"

---
This notification was sent from RetroGemini.
`,
            html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
  <h2 style="color: #4f46e5;">💬 Admin Comment</h2>
  <p>Hello <strong>${safeTeamName}</strong>,</p>
  <p>The administrator has added a comment on your ${typeLabel}:</p>
  <div style="background: #f8fafc; border-radius: 8px; padding: 16px; margin: 16px 0;">
    <h3 style="margin: 0 0 8px 0; color: #1e293b;">${safeFeedbackTitle}</h3>
  </div>
  <div style="background: #fffbeb; border: 1px solid #fcd34d; border-radius: 8px; padding: 16px; margin: 16px 0;">
    <p style="margin: 0; color: #78350f; white-space: pre-wrap;">${safeContent}</p>
  </div>
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
  <p style="color: #94a3b8; font-size: 12px;">This notification was sent from RetroGemini.</p>
</div>
`
          });
          logService.addServerLog('info', 'email', `Admin comment notification sent to ${teamEmail} for: ${feedbackTitle}`);
        } catch (emailErr) {
          console.error('[Server] Failed to send admin comment notification', emailErr);
        }
      }

      res.json({ success: true, comment: newComment });
    } catch (err) {
      console.error('[Server] Failed to add admin comment', err);
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  app.post('/api/super-admin/update-password', superAdminActionLimiter, async (req, res) => {
    const { teamId, newPassword } = req.body || {};

    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    if (!teamId) {
      return res.status(400).json({ error: 'missing_team_id' });
    }

    // Audit H39. After the super-admin credential check above, for the same
    // reason the team-side rotation waits for its own: an unauthenticated
    // caller must not be able to probe the policy.
    if (!isPasswordLongEnough(newPassword)) {
      return res.status(400).json({ error: PASSWORD_TOO_SHORT_ERROR });
    }

    try {
      const newPasswordHash = await hashPassword(newPassword);
      // Decision D3b: and every session token of the team, in the same
      // transaction. The super admin is no team member, so no token comes
      // back. Writing the epoch blindly also repairs a corrupt one.
      const result = await dataStore.atomicTeamUpdate(teamId, (team) => {
        team.passwordHash = newPasswordHash;
        // Password rotation revokes outstanding invite links (stage 7e).
        team.inviteEpoch = getTeamInviteEpoch(team) + 1;
        return team;
      }, { rotateSessionEpoch: true });
      if (!result.success) {
        return res.status(404).json({ error: 'team_not_found' });
      }
      await securityEvents.record(req, {
        action: SECURITY_ACTIONS.TEAM_PASSWORD_CHANGE,
        actor: 'super-admin',
        outcome: 'success',
        target: teamId,
        detail: { sessionsRevoked: true }
      });
      res.json({ success: true });
      sessionRevocation.revokeTeamSessions(teamId).catch((err) => {
        console.warn('[Server] Session revocation after a console password change failed', err);
      });
    } catch (err) {
      console.error('[Server] Failed to update password', err);
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  app.post('/api/super-admin/rename-team', superAdminActionLimiter, async (req, res) => {
    const { teamId, newName } = req.body || {};

    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    if (!teamId) {
      return res.status(400).json({ error: 'missing_team_id' });
    }

    if (!newName || newName.trim().length === 0) {
      return res.status(400).json({ error: 'team_name_empty' });
    }

    const trimmedName = newName.trim();

    try {
      const team = await dataStore.loadTeam(teamId);
      if (!team) {
        return res.status(404).json({ error: 'team_not_found' });
      }

      const oldName = team.name;

      const newNameKey = trimmedName.toLowerCase();
      const oldNameKey = oldName.toLowerCase();
      const movesNameKey = newNameKey !== oldNameKey;

      // Two defects lived in the write that used to be here, both of the shape
      // this codebase has now met several times.
      //
      // (1) A collision was *refused by the updater and reported as success*
      // (audit H22/H28): the updater returned null, nothing was written, and the
      // handler renamed the record anyway. The admin was told "Team renamed
      // successfully" while the index still resolved that name to the other
      // team — so the renamed team answered only to a name it no longer
      // displayed, its facilitator could not log in, and two records shared one
      // name in the picker. `SuperAdmin.tsx` has handled `409` for this all
      // along; the route simply never sent one.
      //
      // (2) Freeing the old key in the same write as the claim left the old name
      // unclaimed across the record write, exactly as on the team-side rename —
      // see the long note there and `server/services/teamNameIndex.js`.
      let claimedNameKey = null;
      let nameKeysToRelease = [];
      if (movesNameKey) {
        // Renaming a merged team to the name of a source just deleted is the
        // normal end of a merge; a source whose deletion stopped before its
        // record went still displays that name with no index entry.
        if (await nameHeldByAnotherRecord(dataStore, teamId, newNameKey)) {
          return res.status(409).json({ error: 'team_name_exists' });
        }
        const claim = await claimTeamNameKey(dataStore, teamId, newNameKey);
        if (!claim.claimed) {
          return res.status(409).json({ error: 'team_name_exists' });
        }
        // See the team-side rename for both rules: only a claim this request
        // added may be taken back, and the sweep covers every key the team held
        // — releasing the old name alone left an alias from a lost release
        // claimed for good (Codex, PR #413).
        claimedNameKey = claim.added ? newNameKey : null;
        nameKeysToRelease = claim.previousKeys;
      }

      // If the team record write is lost, the index and the record disagree
      // about the team's name, so this must never report success.
      const renameResult = await dataStore.atomicTeamUpdate(teamId, (t) => {
        t.name = trimmedName;
        return t;
      });

      if (!renameResult.success) {
        if (claimedNameKey) {
          await releaseTeamNameKey(dataStore, teamId, claimedNameKey).catch((releaseErr) => {
            console.error('[Server] Failed to release team-index claim after rename failure', releaseErr);
          });
        }
        return res.status(503).json({ error: 'failed_to_save' });
      }

      if (nameKeysToRelease.length > 0) {
        await releaseTeamNameKeys(dataStore, teamId, nameKeysToRelease).catch((releaseErr) => {
          console.error('[Server] Failed to release the previous team names from the index', releaseErr);
        });
      }

      await securityEvents.record(req, {
        action: SECURITY_ACTIONS.TEAM_RENAME,
        actor: 'super-admin',
        outcome: 'success',
        target: teamId,
        detail: { newName: trimmedName }
      });
      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to rename team', err);
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  // Parses, checks and applies an uploaded archive, and answers only what the
  // route needs afterwards — a refusal, or the snapshot and the team count —
  // never the parsed archive, for the reason `applyStoredArchive` gives: an
  // archive declared in the route itself stays reachable through the
  // post-restore passes, which parse the whole store again. `enterGate` is the
  // route's, so the gate stays held until the passes are done.
  const applyUploadedArchive = async (body, contentType, enterGate) => {
    let data;
    try {
      data = await parseRestoreArchiveBody(body, contentType, maxRestoreDecompressedBytes);
    } catch (err) {
      if (err?.code === 'RESTORE_ARCHIVE_TOO_LARGE') {
        return { refusal: { status: 413, body: { error: 'restore_archive_too_large' } } };
      }
      return { refusal: { status: 400, body: { error: 'invalid_backup_format' } } };
    }

    // The rule the import and the stored-backup restore apply too
    // (`archiveShape.js`), before the gate and the snapshot. Restore is a
    // destructive faithful replace: a malformed upload (`{}`,
    // `{ "teams": {} }`, a truncated file) silently coerced to `teams: []`
    // would wipe every team and live session, and a nameless team would
    // crash the replace after the earlier teams were written. A
    // legitimate "restore to empty" is still an explicit `teams: []`.
    const problem = archiveShapeProblem(data);
    if (problem) {
      return { refusal: { status: 400, body: { error: 'invalid_backup_data', ...problem } } };
    }

    if (!enterGate()) {
      return { refusal: { status: 409, body: { error: RESTORE_IN_PROGRESS_ERROR } } };
    }

    // Snapshot the current state before the destructive replace, so a
    // faithful restore is recoverable if it drops the wrong data. The
    // snapshot is protected from retention purge because it may be the only
    // copy of the pre-restore state. Abort if it cannot be created
    // (createBackup returns null when another backup is in progress or the
    // snapshot write fails): proceeding would run the destructive replace
    // with no recovery point.
    const snapshot = await backupService.createBackup('auto', 'Pre-restore snapshot', { protected: true });
    if (!snapshot) {
      return { refusal: { status: 503, body: { error: 'pre_restore_snapshot_failed' } } };
    }

    await dataStore.savePersistedData(data, { mode: 'replace' });
    return { snapshot, teamCount: data.teams.length };
  };

  // Shared with the import route (`superAdminHeaderAuth.js`): the raw body
  // carries no JSON credential, and the header is checked before it is read.
  const requireSuperAdminRestoreAuth = createSuperAdminHeaderAuth(tokenService);

  app.post(
    '/api/super-admin/restore',
    superAdminActionLimiter,
    requireSuperAdminRestoreAuth,
    // Audit H30: `application/json` is deliberately NOT in this list. `server.js`
    // mounts `express.json({ limit: '1mb' })` globally, before every route, so a
    // request under that type is parsed and marked consumed before this parser
    // ever sees it — the handler then finds a plain object instead of a Buffer
    // and answers `400 missing_archive` for a request that carried an archive.
    // Listing it advertised a content type that could never work, and its 1 MB
    // global cap silently displaced `RESTORE_MAX_BODY_MB` on that path.
    // Uncompressed JSON archives are supported: send them as
    // `application/octet-stream`, which the global parser does not claim.
    express.raw({
      type: ['application/gzip', 'application/x-gzip', 'application/octet-stream'],
      limit: maxRestoreArchiveBytes
    }),
    async (req, res) => {

      if (!req.body || !(req.body instanceof Buffer) || req.body.length === 0) {
        return res.status(400).json({ error: 'missing_archive' });
      }

      let gateHeld = false;
      try {
        // Only the outcome is in scope from here on, never the parsed archive:
        // the passes below load the whole store again (see
        // `applyUploadedArchive`). The raw upload stays on the request.
        const outcome = await applyUploadedArchive(req.body, req.header('content-type'), () => {
          gateHeld = restoreGate.tryEnter();
          return gateHeld;
        });
        if (outcome.refusal) {
          return res.status(outcome.refusal.status).json(outcome.refusal.body);
        }

        invalidateSessionCaches();
        await rehashRestoredPasswords();
        await healRestoredEmails();

        const { teamCount, snapshot } = outcome;
        console.info('[Server] Restored backup');

        await securityEvents.record(req, {
          action: SECURITY_ACTIONS.BACKUP_RESTORE,
          actor: 'super-admin',
          outcome: 'success',
          target: 'uploaded-archive',
          detail: { teamsRestored: teamCount, preRestoreSnapshot: snapshot.id }
        });
        res.json({ success: true, teamsRestored: teamCount });
      } catch (err) {
        console.error('[Server] Failed to restore backup', err);
        res.status(500).json({ error: 'restore_failed' });
      } finally {
        if (gateHeld) restoreGate.leave();
      }
    },
    // JSON answers for a body the parser refused, so the console tells the
    // server's own size limit from a proxy's (`archiveBodyErrors.js`).
    createArchiveBodyErrorHandler({
      maxBytes: maxRestoreArchiveBytes,
      failedError: 'restore_failed',
      logMessage: '[Server] Failed to restore backup'
    })
  );

  app.post('/api/super-admin/backup', superAdminActionLimiter, async (_req, res) => {
    if (!tokenService.validateSuperAdminAuth(_req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      // The builder every stored backup uses, so a download is the same bytes
      // a backup row holds (compact JSON, team by team through gzip). Buffered
      // before anything is sent: piping gzip into the response would save a
      // truncated file as "downloaded" when a read fails after the headers.
      const { data: compressed, teamCount } = await backupService.buildArchive();
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filename = `retrogemini-backup-${timestamp}.json.gz`;
      console.info(`[Server] Creating backup: ${teamCount} team(s)`);

      // Every team's data leaves the deployment in this response, so the
      // download is recorded before it is sent — this is the single most
      // sensitive thing the shared credential can do.
      await securityEvents.record(_req, {
        action: SECURITY_ACTIONS.BACKUP_DOWNLOAD,
        actor: 'super-admin',
        outcome: 'success',
        target: filename,
        detail: { teamCount }
      });

      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(compressed);
    } catch (err) {
      console.error('[Server] Failed to create backup', err);
      res.status(500).json({ error: 'backup_failed' });
    }
  });

  // ---------------------------------------------------------------------------
  // Server-side backup management endpoints
  // ---------------------------------------------------------------------------

  app.post('/api/super-admin/backups/list', superAdminReadLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      const backups = await backupService.listBackups();
      const config = backupService.getBackupConfig();
      // What the console checks a file against before uploading it, and the
      // numbers its messages quote. Additive: an older console ignores it.
      const limits = { maxArchiveBytes: maxRestoreArchiveBytes, maxUnpackedBytes: maxRestoreDecompressedBytes };
      res.json({ backups, config, limits });
    } catch (err) {
      console.error('[Server] Failed to list backups', err);
      res.status(500).json({ error: 'list_failed' });
    }
  });

  app.post('/api/super-admin/backups/create', superAdminActionLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      const { label } = req.body || {};
      // Two different refusals: another backup is running (retry later), or
      // the store could not be read whole (a corrupt row: the pod log and the
      // Logs tab name it). Answering 409 for both read "a backup is already in
      // progress" for as long as the row stayed corrupt.
      const { entry, reason } = await backupService.createBackupOutcome('manual', label || undefined);
      if (!entry) {
        return reason === 'in_progress'
          ? res.status(409).json({ error: 'backup_in_progress' })
          : res.status(500).json({ error: 'create_failed' });
      }
      await securityEvents.record(req, {
        action: SECURITY_ACTIONS.BACKUP_CREATE,
        actor: 'super-admin',
        outcome: 'success',
        target: entry.id,
        detail: { label: label || null }
      });
      res.json({ success: true, backup: entry });
    } catch (err) {
      console.error('[Server] Failed to create manual backup', err);
      res.status(500).json({ error: 'create_failed' });
    }
  });

  app.post('/api/super-admin/backups/download', superAdminActionLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      const { backupId } = req.body || {};
      if (!backupId) {
        return res.status(400).json({ error: 'missing_backup_id' });
      }

      const result = await backupService.getBackupData(backupId);
      if (!result) {
        return res.status(404).json({ error: 'backup_not_found' });
      }

      await securityEvents.record(req, {
        action: SECURITY_ACTIONS.BACKUP_DOWNLOAD,
        actor: 'super-admin',
        outcome: 'success',
        target: backupId
      });

      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(result.data);
    } catch (err) {
      console.error('[Server] Failed to download backup', err);
      res.status(500).json({ error: 'download_failed' });
    }
  });

  // Reads, checks and applies a stored archive, and answers only what the
  // route needs afterwards — a refusal, or the restored entry — never the
  // archive. It runs in a function of its own on purpose: an async function's
  // suspended frame keeps every local it declared, so an `archive` declared in
  // the route itself stays reachable through the post-restore passes. Those
  // read projections (the password pass two fields per team, the email heal
  // the summaries), but the parsed archive is the largest object a restore
  // builds, and nothing after the replace needs it.
  // `__tests__/restoreArchiveRetention.test.ts` observes that with `gc()`.
  const applyStoredArchive = async (backupId) => {
    // Read and checked *after* the snapshot, never before: the snapshot reads
    // the whole store (one team at a time, through gzip), and a parsed
    // whole-store archive held across those reads would be held for nothing.
    // Rows imported since 41.0 were checked when written; this check is for
    // rows written before, or by hand.
    let archive;
    try {
      archive = await backupService.readBackupArchive(backupId);
    } catch (err) {
      if (err?.code === 'RESTORE_ARCHIVE_TOO_LARGE') {
        return { refusal: { status: 413, body: { error: 'restore_archive_too_large' } } };
      }
      // `parseRestoreArchiveBody` rethrows zlib's own errors (Z_DATA_ERROR,
      // Z_BUF_ERROR…) for a corrupt or truncated gzip.
      if (err?.code === 'INVALID_RESTORE_ARCHIVE' || (typeof err?.code === 'string' && err.code.startsWith('Z_'))) {
        return { refusal: { status: 422, body: { error: 'invalid_backup_data', reason: 'unreadable' } } };
      }
      console.error('[Server] Failed to read a backup before restoring it', err);
      return { refusal: { status: 500, body: { error: 'restore_failed' } } };
    }
    if (!archive) {
      // Deleted between the existence check and the read.
      return { refusal: { status: 404, body: { error: 'backup_not_found' } } };
    }
    const problem = archiveShapeProblem(archive.data);
    if (problem) {
      return { refusal: { status: 422, body: { error: 'invalid_backup_data', ...problem } } };
    }
    // An error thrown here is the route's to handle: the replace may have
    // started, so its snapshot is kept.
    return { entry: await backupService.restoreFromBackup(backupId, { archive }) };
  };

  app.post('/api/super-admin/backups/restore', superAdminActionLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    let gateHeld = false;
    let snapshot = null;
    // A refusal after the snapshot removes the snapshot it took: nothing was
    // written, and a protected snapshot is never pruned by retention.
    const refuse = async (status, body) => {
      if (snapshot) await backupService.deleteBackup(snapshot.id).catch(() => {});
      return res.status(status).json(body);
    };
    try {
      const { backupId } = req.body || {};
      if (!backupId) {
        return res.status(400).json({ error: 'missing_backup_id' });
      }
      // Does the backup exist? Answered from the metadata alone (no archive
      // column is read), before the gate and the snapshot: an unknown id used
      // to leave a protected snapshot behind and answer 500.
      const known = (await backupService.listBackups()).some((backup) => backup.id === backupId);
      if (!known) {
        return res.status(404).json({ error: 'backup_not_found' });
      }
      if (!restoreGate.tryEnter()) {
        return res.status(409).json({ error: RESTORE_IN_PROGRESS_ERROR });
      }
      gateHeld = true;

      // Create a pre-restore backup first. It is protected from retention
      // purge because the restore is a destructive faithful replace and this
      // snapshot may be the only copy of the pre-restore state. Abort if it
      // cannot be created (createBackup returns null when another backup is in
      // progress or the snapshot write fails): proceeding would run the
      // destructive replace with no recovery point.
      snapshot = await backupService.createBackup('auto', 'Pre-restore snapshot', { protected: true });
      if (!snapshot) {
        return res.status(503).json({ error: 'pre_restore_snapshot_failed' });
      }

      // Only the outcome is in scope from here on, never the archive: the
      // passes below load the whole store again (see `applyStoredArchive`).
      const outcome = await applyStoredArchive(backupId);
      if (outcome.refusal) {
        return refuse(outcome.refusal.status, outcome.refusal.body);
      }

      invalidateSessionCaches();
      await rehashRestoredPasswords();
      await healRestoredEmails();
      await securityEvents.record(req, {
        action: SECURITY_ACTIONS.BACKUP_RESTORE,
        actor: 'super-admin',
        outcome: 'success',
        target: backupId,
        detail: { preRestoreSnapshot: snapshot.id }
      });
      res.json({ success: true, restored: outcome.entry });
    } catch (err) {
      // An unexpected error keeps the snapshot: the replace it guards may have
      // started before the error was raised.
      console.error('[Server] Failed to restore from backup', err);
      res.status(500).json({ error: 'restore_failed' });
    } finally {
      if (gateHeld) restoreGate.leave();
    }
  });

  app.post('/api/super-admin/backups/delete', superAdminActionLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      const { backupId } = req.body || {};
      if (!backupId) {
        return res.status(400).json({ error: 'missing_backup_id' });
      }

      const success = await backupService.deleteBackup(backupId);
      if (!success) {
        return res.status(404).json({ error: 'backup_not_found' });
      }
      await securityEvents.record(req, {
        action: SECURITY_ACTIONS.BACKUP_DELETE,
        actor: 'super-admin',
        outcome: 'success',
        target: backupId
      });
      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to delete backup', err);
      res.status(500).json({ error: 'delete_failed' });
    }
  });

  app.post('/api/super-admin/backups/update', superAdminActionLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      const { backupId, label, protected: isProtected } = req.body || {};
      if (!backupId) {
        return res.status(400).json({ error: 'missing_backup_id' });
      }

      const updates = {};
      if (label !== undefined) updates.label = label;
      if (isProtected !== undefined) updates.protected = isProtected;

      const entry = await backupService.updateBackup(backupId, updates);
      if (!entry) {
        return res.status(404).json({ error: 'backup_not_found' });
      }
      res.json({ success: true, backup: entry });
    } catch (err) {
      console.error('[Server] Failed to update backup', err);
      res.status(500).json({ error: 'update_failed' });
    }
  });

  app.post('/api/super-admin/info-message', superAdminActionLimiter, async (req, res) => {
    const { infoMessage } = req.body || {};

    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      // Each settings writer changes its own key under the row lock; the
      // update's strict read makes a failed read a 500, never an erase of the
      // settings beside this one.
      await dataStore.updateGlobalSettings((settings) => ({ ...settings, infoMessage: infoMessage || '' }));
      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to update info message', err);
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  app.post('/api/super-admin/admin-email', superAdminReadLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      const settings = await dataStore.loadGlobalSettings();
      res.json({ adminEmail: settings.adminEmail || '', notifyNewTeam: !!settings.notifyNewTeam });
    } catch (err) {
      console.error('[Server] Failed to load admin email', err);
      res.status(500).json({ error: 'failed_to_load' });
    }
  });

  app.post('/api/super-admin/update-admin-email', superAdminActionLimiter, async (req, res) => {
    const { adminEmail } = req.body || {};

    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    // Every feedback and new-team notification is mailed to this address, so
    // it follows the shared rule too. Empty is still stored as `''`: that is
    // how the console turns the notifications off.
    const parsedAdminEmail = parseEmailInput(adminEmail);
    if (!parsedAdminEmail.ok) {
      return res.status(400).json({ error: INVALID_EMAIL_ERROR });
    }

    try {
      await dataStore.updateGlobalSettings((settings) => ({ ...settings, adminEmail: parsedAdminEmail.email ?? '' }));
      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to update admin email', err);
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  app.post('/api/super-admin/update-notify-new-team', superAdminActionLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      const { notifyNewTeam } = req.body || {};
      await dataStore.updateGlobalSettings((settings) => ({ ...settings, notifyNewTeam: !!notifyNewTeam }));
      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to update notify new team setting', err);
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  app.post('/api/super-admin/notify-feedback', superAdminActionLimiter, async (req, res) => {
    const { feedback } = req.body || {};

    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    if (!mailerService.smtpEnabled || !mailerService.mailer) {
      return res.status(501).json({ error: 'email_not_configured' });
    }

    try {
      const settings = await dataStore.loadGlobalSettings();
      const adminEmail = settings.adminEmail;

      if (!adminEmail) {
        return res.status(400).json({ error: 'admin_email_not_configured' });
      }

      if (!feedback || !feedback.title || !feedback.type) {
        return res.status(400).json({ error: 'missing_feedback_data' });
      }

      const typeLabel = feedback.type === 'bug' ? 'Bug Report' : 'Feature Request';
      const typeEmoji = feedback.type === 'bug' ? '🐛' : '✨';
      const safeFeedbackTitle = escapeHtml(feedback.title);
      const safeFeedbackTeamName = escapeHtml(feedback.teamName);
      const safeFeedbackSubmittedBy = escapeHtml(feedback.submittedByName);
      const safeFeedbackDescription = escapeHtml(feedback.description);
      const feedbackDate = new Date(feedback.submittedAt).toLocaleString();

      await mailerService.mailer.sendMail({
        from: process.env.FROM_EMAIL || process.env.SMTP_USER,
        to: adminEmail,
        subject: `${typeEmoji} New ${typeLabel}: ${feedback.title}`,
        text: `New ${typeLabel} submitted

Title: ${feedback.title}
Type: ${typeLabel}
Team: ${feedback.teamName}
Submitted by: ${feedback.submittedByName}
Date: ${feedbackDate}

Description:
${feedback.description}

---
Log in to the Super Admin Dashboard to review and respond to this feedback.
`,
        html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
  <h2 style="color: ${feedback.type === 'bug' ? '#dc2626' : '#7c3aed'};">
    ${typeEmoji} New ${typeLabel}
  </h2>
  <div style="background: #f8fafc; border-radius: 8px; padding: 16px; margin: 16px 0;">
    <h3 style="margin: 0 0 8px 0; color: #1e293b;">${safeFeedbackTitle}</h3>
    <p style="margin: 4px 0; color: #64748b; font-size: 14px;">
      <strong>Team:</strong> ${safeFeedbackTeamName}<br>
      <strong>Submitted by:</strong> ${safeFeedbackSubmittedBy}<br>
      <strong>Date:</strong> ${feedbackDate}
    </p>
  </div>
  <div style="margin: 16px 0;">
    <h4 style="color: #475569; margin-bottom: 8px;">Description:</h4>
    <p style="color: #334155; white-space: pre-wrap;">${safeFeedbackDescription}</p>
  </div>
  ${feedback.images && feedback.images.length > 0 ? `
  <p style="color: #64748b; font-size: 14px;">
    <em>${feedback.images.length} image(s) attached - view in Super Admin Dashboard</em>
  </p>
  ` : ''}
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
  <p style="color: #94a3b8; font-size: 12px;">
    Log in to the Super Admin Dashboard to review and respond to this feedback.
  </p>
</div>
`
      });

      logService.addServerLog('info', 'email', `Feedback notification sent to ${adminEmail} for: ${feedback.title}`);
      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to send feedback notification email', err);
      res.status(500).json({ error: 'send_failed' });
    }
  });

  // The Live tab polls every 5 s: a row the team summaries cannot read is
  // reported once, then summarised every ten minutes (logCoalescer.js), so a
  // tab left open does not fill the log ring the admin reads.
  const liveTabLog = createRepeatCoalescer({ windowMs: 10 * 60 * 1000 });

  app.post('/api/super-admin/active-sessions', superAdminPollingLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      const activeSessions = [];

      const allSockets = await io.fetchSockets();

      const sessionRooms = new Map();
      for (const s of allSockets) {
        if (!s.data.userId || !s.data.userName) continue;
        for (const room of s.rooms) {
          if (room === s.id) continue;
          if (!sessionRooms.has(room)) sessionRooms.set(room, []);
          sessionRooms.get(room).push({ id: s.data.userId, name: s.data.userName });
        }
      }

      // Names only: one read of the summaries (cached per pod, see
      // dataStore.loadTeamSummaries) for the whole poll, made when the first
      // room needs it. Each room used to load its team's whole record, once
      // per room, every 5 s the Live tab stays open.
      //
      // That read is one statement over every team row, and one row it cannot
      // read fails it whole: a record PostgreSQL's jsonb refuses (a lone
      // surrogate or NUL escape), a truncated one on either engine. The poll
      // then names each room's team on its own, once per team — its summary,
      // else its record parsed in Node, as 41.0 did — so one broken row of any
      // team cannot take the tab down: the repair runbook relies on it to see
      // whether a session is open. A team whose record Node cannot parse
      // either reads as 'Unknown'; any other failure (the database is down)
      // is still a 500.
      let teamNames = null;
      let listUnreadable = false;
      const namesOneByOne = new Map();
      const readTeamNameAlone = async (teamId) => {
        try {
          return (await dataStore.loadTeamSummary(teamId))?.name;
        } catch {
          try {
            return (await dataStore.loadTeam(teamId))?.name;
          } catch (err) {
            if (!(err instanceof SyntaxError)) throw err;
            liveTabLog.report({
              group: 'active-sessions',
              key: `unparsable:${teamId}`,
              message: `[Server] Live sessions: the record of team ${JSON.stringify(String(teamId))} cannot be parsed; its rooms read as Unknown`
            });
            return undefined;
          }
        }
      };
      const teamNameOf = async (teamId) => {
        if (!teamNames && !listUnreadable) {
          try {
            teamNames = new Map((await dataStore.loadTeamSummaries()).map((team) => [team.id, team.name]));
          } catch (err) {
            listUnreadable = true;
            liveTabLog.report({
              group: 'active-sessions',
              key: 'summaries',
              message: () => `[Server] Live sessions: the team summaries could not be read (${err?.code ? `${err.code} ` : ''}${err?.message ?? err}); naming each room's team on its own`,
              label: '[Server] Live sessions: team summaries unreadable, rooms named one team at a time'
            });
          }
        }
        if (teamNames) return teamNames.get(teamId);
        if (!namesOneByOne.has(teamId)) namesOneByOne.set(teamId, readTeamNameAlone(teamId));
        return namesOneByOne.get(teamId);
      };

      for (const [roomId, participants] of sessionRooms.entries()) {
        let sessionData = sessionCache.get(roomId);
        if (!sessionData) {
          sessionData = await dataStore.loadSessionState(roomId);
        }

        const isHealthCheck = sessionData && (sessionData.templateId || sessionData.dimensions);
        let teamName = 'Unknown';

        if (sessionData?.teamId) {
          teamName = (await teamNameOf(sessionData.teamId)) ?? 'Unknown';
        }

        const sessionInfo = {
          sessionId: roomId,
          type: isHealthCheck ? 'healthcheck' : 'retrospective',
          teamId: sessionData?.teamId || '',
          teamName,
          sessionName: sessionData?.name || 'Unknown Session',
          phase: sessionData?.phase || 'Unknown',
          status: sessionData?.status || 'IN_PROGRESS',
          participants,
          connectedCount: participants.length
        };

        activeSessions.push(sessionInfo);
      }

      res.json({ sessions: activeSessions });
    } catch (err) {
      console.error('[Server] Failed to get active sessions', err);
      res.status(500).json({ error: 'failed_to_load' });
    }
  });

  app.post('/api/super-admin/logs', superAdminReadLimiter, async (req, res) => {
    const { filter } = req.body || {};

    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      let logs = logService.getServerLogs();

      if (filter) {
        if (filter.level) {
          logs = logs.filter((l) => l.level === filter.level);
        }
        if (filter.source) {
          logs = logs.filter((l) => l.source === filter.source);
        }
      }

      res.json({ logs: logs.reverse() });
    } catch (err) {
      console.error('[Server] Failed to get server logs', err);
      res.status(500).json({ error: 'failed_to_load' });
    }
  });

  app.post('/api/super-admin/clear-logs', superAdminActionLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    logService.clearServerLogs();
    logService.addServerLog('info', 'server', 'Server logs cleared by admin');
    // Recorded after the clear on purpose: the row goes to the database, which
    // the clear does not touch, so it is still there when someone asks why the
    // log viewer is empty.
    await securityEvents.record(req, {
      action: SECURITY_ACTIONS.LOGS_CLEAR,
      actor: 'super-admin',
      outcome: 'success'
    });
    res.json({ success: true });
  });

  // ===================== AI / LLM Configuration =====================

  app.post('/api/super-admin/ai-settings', superAdminReadLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      const settings = await dataStore.loadGlobalSettings();
      const ai = settings.ai || { enabled: false, apiUrl: '' };
      res.json({ ai });
    } catch (err) {
      console.error('[Server] Failed to load AI settings', err);
      res.status(500).json({ error: 'failed_to_load' });
    }
  });

  app.post('/api/super-admin/update-ai-settings', superAdminActionLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    try {
      const { enabled, apiUrl, apiKey, model, allowSelfSignedCerts } = req.body || {};
      const ai = {
        enabled: !!enabled,
        apiUrl: (apiUrl || '').trim(),
        apiKey: (apiKey || '').trim() || undefined,
        model: (model || '').trim() || undefined,
        allowSelfSignedCerts: !!allowSelfSignedCerts
      };
      await dataStore.updateGlobalSettings((settings) => ({ ...settings, ai }));
      proposalReviews.forgetAiSwitch();
      logService.addServerLog('info', 'server', `AI settings updated (enabled: ${ai.enabled})`);
      // The endpoint retrospective content is sent to. `detail` records where
      // it now points, never the credential — `securityEvents` redacts, and
      // the key is deliberately not passed in the first place.
      await securityEvents.record(req, {
        action: SECURITY_ACTIONS.AI_SETTINGS_UPDATE,
        actor: 'super-admin',
        outcome: 'success',
        detail: {
          enabled: ai.enabled,
          apiUrl: ai.apiUrl,
          model: ai.model || null,
          allowSelfSignedCerts: ai.allowSelfSignedCerts
        }
      });
      res.json({ success: true });
    } catch (err) {
      console.error('[Server] Failed to update AI settings', err);
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  app.post('/api/super-admin/test-ai', superAdminActionLimiter, async (req, res) => {
    if (!tokenService.validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    // Auto-save current form values so the test uses the latest config. A
    // save that fails ends here, as on the other settings routes: testing
    // anyway would test the configuration the admin just tried to replace.
    const { apiUrl, apiKey, model, allowSelfSignedCerts } = req.body || {};
    if (apiUrl) {
      try {
        const ai = {
          enabled: true,
          apiUrl: apiUrl.trim(),
          apiKey: (apiKey || '').trim() || undefined,
          model: (model || '').trim() || undefined,
          allowSelfSignedCerts: !!allowSelfSignedCerts
        };
        await dataStore.updateGlobalSettings((settings) => ({ ...settings, ai }));
        proposalReviews.forgetAiSwitch();
      } catch (err) {
        console.error('[Server] Failed to save the AI settings before testing them', err);
        return res.status(500).json({ error: 'failed_to_save' });
      }
    }

    try {
      const result = await aiService.suggestGroupTitle(['Things went well', 'Great teamwork', 'Good communication']);
      if (!result) {
        return res.status(400).json({ error: 'ai_not_configured', message: 'AI is not enabled or not configured' });
      }
      res.json({ success: true, response: result });
    } catch (err) {
      const errorMessage = err.message || err.cause?.message || 'Connection failed';
      // `logService.attachConsole()` (server.js, before any route is
      // registered) already mirrors every console.error into the super-admin
      // ring at the same level and source, so an explicit `addServerLog` here
      // wrote the same failure twice — the duplication PR #404 found in
      // `aiRoutes` and left flagged in this file.
      console.error('[Server] AI test failed:', errorMessage);
      res.status(500).json({ error: 'ai_test_failed', message: errorMessage });
    }
  });

};

export { registerSuperAdminRoutes };

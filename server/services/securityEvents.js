import { currentContext } from './logContext.js';
import { redactSecrets } from './structuredLog.js';

/**
 * Audit H45 — a durable, append-only trace of privileged actions.
 *
 * The super admin is one shared password with no per-administrator identity and
 * no second factor. It reads every team's data, renames, merges and deletes teams,
 * downloads and restores backups, and reconfigures the LLM endpoint. Before
 * this, the only record was H44's in-memory ring, which the next rolling update
 * empties — so "a team's retrospectives disappeared: deletion, restore, or
 * bug?" had no answer, and the shared-password model was unfalsifiable in both
 * directions: nothing could show misuse, and nothing could show its absence.
 *
 * **The identity question is answered, not solved** (H45 asks for it to be
 * written down either way): this deployment keeps **one shared super-admin
 * account, and its use is attributed to the person holding the credential.**
 * Per-administrator credentials are a product change — a user model, a grant
 * flow, a revocation path — and the population is small enough that the
 * institution can name who holds the password. The rows below therefore answer
 * *what happened, from where, and whether it worked*; they do not answer *who*
 * beyond that. **What would reopen it:** the credential being shared beyond
 * people who can be named, or an incident where "which of them" is the actual
 * question.
 *
 * **Append-only, precisely.** `dataStore` exposes exactly `appendSecurityEvent`
 * and `listSecurityEvents` — no update, no delete, and a test asserts that
 * surface. The *database* does not enforce it: anyone with SQL access can
 * delete rows, and no application design prevents that. Claim the application
 * guarantee, not the stronger one.
 *
 * **The trail is read from the database, deliberately.** There is no endpoint
 * and no panel: a viewer is a user-visible feature, and this is a hardening
 * change. `k8s/README.md` carries the query an operator runs.
 */

/**
 * The closed set of action names. An investigation greps for these strings, so
 * a typo (`team.delted`) writes a row nobody will ever find — a hole in the
 * trail that looks exactly like an action that never happened. A name outside
 * this set is refused and logged, which fails at the call site instead.
 */
const SECURITY_ACTIONS = Object.freeze({
  SUPER_ADMIN_LOGIN: 'super-admin.login',
  TEAM_DELETE: 'team.delete',
  TEAM_RENAME: 'team.rename',
  // The super-admin merge creates a team out of two others. It writes no
  // existing record, but it copies two teams' history into a third that the
  // merge's chosen password opens, which is exactly what an audit must be able
  // to show later.
  TEAM_MERGE: 'team.merge',
  // The recovery address decides where a password-reset link goes, so changing
  // it is one step from changing the password — and `/update` accepts any team
  // session token, an invite-link login's included. Recorded with how the
  // caller authenticated, never with the address itself.
  TEAM_RECOVERY_EMAIL_CHANGE: 'team.recovery-email-change',
  TEAM_PASSWORD_CHANGE: 'team.password-change',
  BACKUP_CREATE: 'backup.create',
  // A file from outside the deployment becomes a backup: a whole-store restore
  // from it sets every team's password, and a single-team restore of a deleted
  // team sets that team's. Recorded with the file's SHA-256, so the trail names
  // the file, and with the new backup id that later `backup.restore` /
  // `team.restore` rows carry.
  BACKUP_IMPORT: 'backup.import',
  BACKUP_DOWNLOAD: 'backup.download',
  BACKUP_RESTORE: 'backup.restore',
  // One team put back from a stored backup, every other team left as it is.
  // Its own action rather than `backup.restore`: a reader of the trail must be
  // able to tell "the store was rolled back" from "one team was".
  TEAM_RESTORE: 'team.restore',
  BACKUP_DELETE: 'backup.delete',
  // A backup's label or protection changed. Unprotecting hands the backup to
  // the retention purge, and a protected snapshot — the one a restore or a
  // deletion takes first — can be the only copy of what that replaced.
  BACKUP_UPDATE: 'backup.update',
  // Every save of the AI settings, `/test-ai`'s included (it saves the form it
  // is sent first): the endpoint retrospective content and the key are sent
  // to. Recorded with the address and what became of the key
  // (`keyChange`), never the key.
  AI_SETTINGS_UPDATE: 'ai-settings.update',
  // The banner every visitor reads, on the login screen too, in the
  // deployment's name: the one place a credential holder speaks to everyone
  // (a password phishing message included). Recorded with its beginning,
  // because the next banner overwrites it.
  INFO_MESSAGE_UPDATE: 'info-message.update',
  // Where every feedback (its text and screenshots) and every new-team
  // notification is mailed. Recorded as a team's recovery address is: whether
  // it was cleared, never the address.
  ADMIN_EMAIL_CHANGE: 'admin-email.change',
  // The mail that tells the administrator a team was created. Turning it off
  // removes a signal, for the reason clearing the log viewer is recorded.
  NEW_TEAM_NOTIFICATION_CHANGE: 'new-team-notification.change',
  // A team's feedback removed by the console, with its comments and
  // screenshots, and no backup taken first.
  FEEDBACK_DELETE: 'feedback.delete',
  // Text written into a team's record in the administrator's name and mailed
  // to the team. The row names the comment, which keeps the text. A status
  // change is not recorded: it is a workflow flag the console can set back,
  // and its mail has fixed text.
  FEEDBACK_COMMENT: 'feedback.comment',
  // The Jira connection decides which server every team's Jira token is sent
  // to, and turning off certificate checks exposes all of them to whoever sits
  // on the path. Recorded with the address and the TLS choice, which are not
  // secrets.
  JIRA_SETTINGS_UPDATE: 'jira-settings.update',
  // A team's Jira token creates issues in the team's name, and any team
  // session token may set, replace or remove it — an invite-link login's
  // included. Recorded with whether it was cleared and how the caller
  // authenticated, never with the token or the account's email.
  TEAM_JIRA_TOKEN_CHANGE: 'team.jira-token-change',
  // Single sign-on (docs/agents/sso.md): a person's OpenID sign-in now opens
  // a team without its password, until the password changes. The actor is
  // `sso:<the provider's subject>`, which the provider maps back to a person;
  // recorded with the role and the credential that proved the access, never
  // a token. The removal is recorded too, for the trail to say when the
  // access ended.
  TEAM_SSO_LINK: 'team.sso-link',
  TEAM_SSO_UNLINK: 'team.sso-unlink',
  // The facilitator mails a session's summary to members of the team
  // (docs/agents/export-share.md): the one path that sends a session's
  // content out of the application. Recorded with the session, how many mails
  // left and failed, and the credential that sent them; never an address.
  TEAM_SESSION_SUMMARY_EMAIL: 'team.session-summary-email',
  // Not in H45's own list, and it belongs there: wiping the log viewer is the
  // one action whose *purpose* can be to remove evidence, so a trail that does
  // not record it has a hole exactly where it matters. The row survives the
  // clear, because it is in the database and the ring is in memory.
  LOGS_CLEAR: 'logs.clear'
});

const KNOWN_ACTIONS = new Set(Object.values(SECURITY_ACTIONS));

/** Bounds one row. `detail` is free-form, so it is the one that can run away. */
const MAX_DETAIL_LENGTH = 1000;

const serializeDetail = (detail) => {
  if (detail === undefined || detail === null) return null;
  let text;
  try {
    text = typeof detail === 'string' ? detail : JSON.stringify(detail);
  } catch {
    // A circular object is a caller bug, not a reason to lose the event: the
    // row still records what happened, it just cannot say more.
    text = '[unserializable detail]';
  }
  if (typeof text !== 'string') return null;
  // The same redaction the log records pass through. `detail` is written by
  // call sites that also handle passwords and API keys, and unlike a log line
  // this one outlives the process that produced it.
  return redactSecrets(text).slice(0, MAX_DETAIL_LENGTH);
};

/**
 * @typedef {Object} SecurityEvent
 * @property {string} action  One of `SECURITY_ACTIONS`.
 * @property {string} actor   `super-admin`, `team:<id>`, `password-reset`, `anonymous`.
 * @property {'success'|'failure'} outcome
 * @property {string|null} [target]  What was acted on: a team id, a backup id.
 * @property {unknown} [detail]      Redacted and truncated before it is stored.
 */

/**
 * The recorder route registrars fall back to when their caller supplies none.
 *
 * Defined here, once, rather than repeated as an inline default in each
 * registrar: three copies would be three shapes to keep in step, and the point
 * of the default is that the *only* thing separating a wired deployment from a
 * silent one is `server.js`. `__tests__/securityEventAudit` asserts that wiring
 * against `server.js` itself.
 *
 * @type {{ record: (req: { ip?: string }, event: SecurityEvent) => Promise<void> }}
 */
const NO_OP_SECURITY_EVENTS = Object.freeze({ record: async () => {} });

/**
 * `req` is the first argument on purpose. The source IP is a required field of
 * every row, and a signature that takes the request cannot be called in a way
 * that forgets it.
 *
 * @param {{ dataStore: { appendSecurityEvent: (event: object) => Promise<void> }, clock?: () => string }} deps
 */
const createSecurityEventLog = ({ dataStore, clock = () => new Date().toISOString() }) => {
  /**
   * @param {{ ip?: string }} req
   * @param {SecurityEvent} event
   * @returns {Promise<void>}
   */
  const record = async (req, { action, actor, outcome, target = null, detail = null } = /** @type {any} */ ({})) => {
    if (!KNOWN_ACTIONS.has(action)) {
      console.warn(`[Audit] Refusing to record unknown security action "${action}"`);
      return;
    }

    try {
      await dataStore.appendSecurityEvent({
        createdAt: clock(),
        action,
        actor: actor || 'unknown',
        outcome: outcome === 'success' ? 'success' : 'failure',
        target: target ?? null,
        sourceIp: req?.ip ?? null,
        correlationId: currentContext()?.correlationId ?? null,
        detail: serializeDetail(detail)
      });
    } catch (err) {
      // Never let the audit write break the operation it records: a restore
      // that worked must not be reported as failed because an INSERT did not.
      // The loss is loud rather than silent, which is the whole trade.
      console.warn(`[Audit] Failed to record security event "${action}"`, err);
    }
  };

  return { record };
};

export { createSecurityEventLog, SECURITY_ACTIONS, MAX_DETAIL_LENGTH, NO_OP_SECURITY_EVENTS };

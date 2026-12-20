import { rateLimit } from 'express-rate-limit';
import { compactInviteLink } from '../../utils/inviteLink.js';
import { createPublicOriginResolver } from '../services/publicOrigin.js';
import { buildInviteEmail } from '../services/emailTemplates.js';
import { INVALID_EMAIL_ERROR, parseEmailInput } from '../../utils/emailAddress.js';
import { servedInfoMessage } from '../../utils/infoMessage.js';

const registerPublicRoutes = ({
  app,
  dataStore,
  teamService,
  mailerService,
  logService,
  escapeHtml,
  sanitizeEmailLink,
  inviteAuthLimiterMax = 20,
  publicReadLimiterMax = 600,
  feedbackNotificationLimiterMax = 20,
  wifiConfigLimiterMax = 20,
  // Audit H4: authentication (H3) stops an anonymous relay, but it does not stop
  // an authenticated team from mailing a foreign-host phishing link through the
  // deployment's SMTP identity. The origin is the server's, not the caller's.
  //
  // Unlike the password-reset route, this one accepts the request `Host` as the
  // origin when `PUBLIC_BASE_URL` is unset, rather than refusing to send. The
  // asymmetry is deliberate: reaching this route needs a team credential, and
  // the join payload it mails is one the caller already holds — so a forged
  // `Host` gains an attacker nothing they do not already have, while failing
  // closed would break invitations for every deployment that has not set the
  // variable. Setting `PUBLIC_BASE_URL` pins this route too.
  resolveEmailLink = createPublicOriginResolver().resolveEmailLink
}) => {
  // Audit H5: the two public GETs below are unauthenticated and each reads the
  // global-settings record, so without a cap one caller drives unbounded
  // database work. They share a single budget because they read the *same*
  // record — metering them separately would just let an attacker alternate.
  //
  // The cap is deliberately far above real traffic: both fire once per
  // component mount, and these deployments put a whole office behind one NAT
  // egress address, so a morning login rush must never reach it. 600/min still
  // bounds an abusive client by two orders of magnitude.
  const publicReadLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: publicReadLimiterMax,
    message: { error: 'too_many_requests', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false
  });

  // Per-IP cap on *rejected team credentials* — deliberately NOT a cap on the
  // work an authenticated team may ask for. Three routes here need exactly this
  // meter, so it is built once: an authenticated team may send as many invites
  // as it needs, file as many bug reports as a bad release warrants, and reopen
  // the invite modal as often as it likes, all without ever being metered — a
  // whole office shares one egress IP, and H20 is the record of what a
  // request-counting limiter costs when it forgets that.
  //
  // What it does bound is the anonymous probe. Authenticating costs a data-store
  // read (and scrypt on the password path), so without it an unauthenticated
  // caller could drive unbounded database work one request at a time (CodeQL
  // `js/missing-rate-limiting`). `requestWasSuccessful` narrows the meter to
  // 401s only, so nothing a real facilitator can do — a typo'd address (400), a
  // deployment without SMTP (501), a send failure (500), a deployment with no
  // Wi-Fi configured (404) — ever counts.
  //
  // Each route gets its own instance, so one route's probes cannot spend
  // another's budget.
  const createTeamCredentialLimiter = (max) => rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    message: { error: 'too_many_attempts', retryAfter: '15 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401
  });

  const inviteAuthLimiter = createTeamCredentialLimiter(inviteAuthLimiterMax);

  // Audit H31: the Wi-Fi password is a credential, and this route handed it to
  // any caller that asked. Its only consumer (`InviteModal`) is reachable after
  // team login, so nothing legitimate needed it anonymously — while "can reach
  // the app" is a wider set of people than "is already on that Wi-Fi" (a wired
  // or VPN user is in the first and not the second). It is a POST because that
  // is this codebase's idiom for an authenticated read: the credential belongs
  // in the body, not in a URL that proxies and access logs retain.
  const wifiConfigLimiter = createTeamCredentialLimiter(wifiConfigLimiterMax);

  app.post('/api/wifi-config', wifiConfigLimiter, async (req, res) => {
    const { teamId, password: teamPassword, sessionToken } = req.body || {};

    if (typeof teamId !== 'string' || !teamId || (!teamPassword && !sessionToken)) {
      return res.status(401).json({ error: 'unauthenticated' });
    }

    const { team, error: authError } = await teamService.authenticateTeam(teamId, teamPassword, sessionToken);
    if (authError || !team) {
      return res.status(401).json({ error: 'unauthenticated' });
    }

    // The 404 stays behind the credential too: whether a deployment has a
    // Wi-Fi configured is itself something an anonymous caller should not learn.
    const ssid = process.env.WIFI_SSID;
    const wifiPassword = process.env.WIFI_PASSWORD;
    if (!ssid || !wifiPassword) {
      return res.status(404).json({ error: 'wifi_not_configured' });
    }
    res.json({ ssid, password: wifiPassword });
  });

  app.get('/api/info-message', publicReadLimiter, async (_req, res) => {
    try {
      const settings = await dataStore.loadGlobalSettings();
      // Text only, bounded: the row may hold a banner no check of this release
      // saw, and an object stopped every visitor's login screen.
      res.json({ infoMessage: servedInfoMessage(settings.infoMessage) });
    } catch (err) {
      console.error('[Server] Failed to load info message', err);
      res.status(500).json({ error: 'failed_to_load' });
    }
  });

  app.get('/api/ai-status', publicReadLimiter, async (_req, res) => {
    try {
      const settings = await dataStore.loadGlobalSettings();
      const ai = settings.ai;
      res.json({ enabled: !!(ai && ai.enabled && ai.apiUrl) });
    } catch (err) {
      console.error('[Server] Failed to load AI status', err);
      res.json({ enabled: false });
    }
  });

  app.get('/api/data', async (_req, res) => {
    console.warn('[Server] DEPRECATED: /api/data GET called - client should use /api/team endpoints');
    res.status(410).json({ error: 'endpoint_deprecated', teams: [], meta: { revision: 0, updatedAt: new Date().toISOString() } });
  });

  app.post('/api/data', async (_req, res) => {
    console.warn('[Server] DEPRECATED: /api/data POST called - client should use /api/team endpoints');
    res.status(410).json({ error: 'endpoint_deprecated', message: 'Use /api/team endpoints instead' });
  });

  // Audit H3: this endpoint mails an arbitrary link through the deployment's
  // SMTP identity, so it must never be reachable without a team credential.
  // Authentication comes first — before payload validation, before the SMTP
  // capability check — so an anonymous caller learns nothing about the
  // deployment and drives no work beyond one team lookup.
  app.post('/api/send-invite', inviteAuthLimiter, async (req, res) => {
    const { teamId, password, sessionToken, email, name, link, sessionName, language } = req.body || {};

    // Cheap shape check first: no named team or no credential means there is
    // nothing worth a data-store round trip.
    if (typeof teamId !== 'string' || !teamId || (!password && !sessionToken)) {
      return res.status(401).json({ error: 'unauthenticated' });
    }

    const { team, error: authError } = await teamService.authenticateTeam(teamId, password, sessionToken);
    // A single opaque answer for "no such team" and "wrong credential", so the
    // endpoint cannot be used to enumerate team ids.
    if (authError || !team) {
      return res.status(401).json({ error: 'unauthenticated' });
    }

    if (!email || !link) {
      return res.status(400).json({ error: 'missing_fields' });
    }

    // The rule every write path shares (`utils/emailAddress.js`): a paste's
    // decoration is removed, and a value that is still not exactly one address
    // — two recipients, no top-level domain — is refused rather than handed to
    // nodemailer, which would quietly mail every address it can parse out of it.
    const recipient = parseEmailInput(email);
    if (!recipient.ok || !recipient.email) {
      return res.status(400).json({ error: INVALID_EMAIL_ERROR });
    }

    if (typeof link !== 'string' || link.length > 4096) {
      return res.status(400).json({ error: 'invalid_link' });
    }

    if (!mailerService.smtpEnabled || !mailerService.mailer) {
      return res.status(501).json({ error: 'email_not_configured' });
    }

    // No send quota by design: an authenticated team may invite as many people
    // as it needs, in as many batches as it needs.

    // The team name comes from the authenticated record, never from the
    // request body: otherwise a member of one team could mail an invite that
    // claims to come from another.
    const authenticatedTeamName = team.name || 'a RetroGemini team';
    const compactedLink = compactInviteLink(link);
    const canonicalLink = resolveEmailLink(req, compactedLink);
    if (!canonicalLink) {
      return res.status(400).json({ error: 'invalid_link' });
    }
    const safeInviteLink = sanitizeEmailLink(canonicalLink);
    // Written in the sender's interface language; anything that is not a
    // supported code reads as English (see emailTemplates.js).
    const mail = buildInviteEmail({
      language,
      name,
      teamName: authenticatedTeamName,
      sessionName,
      link: canonicalLink,
      htmlLink: safeInviteLink
    });

    try {
      await mailerService.mailer.sendMail({
        from: process.env.FROM_EMAIL || process.env.SMTP_USER,
        to: recipient.email,
        subject: mail.subject,
        text: mail.text,
        html: mail.html
      });

      res.status(204).end();
    } catch (err) {
      console.error('[Server] Failed to send invite email', err);
      res.status(500).json({ error: 'send_failed' });
    }
  });


  // Same shape as `inviteAuthLimiter`, and for the same two reasons. It meters
  // *rejected credentials* only, because a team filing a burst of bug reports
  // after a bad release is the moment the administrator most needs the mail —
  // and a whole office shares one egress address here, so a request-counting
  // meter would silence exactly that (the H20 lesson). What it does bound is the
  // anonymous prober: each attempt costs a team lookup, and scrypt on the
  // password path.
  const feedbackNotificationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: feedbackNotificationLimiterMax,
    message: { error: 'too_many_attempts', retryAfter: '15 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401
  });

  // Audit H29: this is the second route that mails caller-supplied content
  // through the deployment's SMTP identity, and it was still anonymous after H3
  // closed `/api/send-invite`. Whatever arrives here is rendered into a mail to
  // the address the super admin configured, signed by the organisation's own
  // domain — so it needs the same team credential as the `/api/feedbacks/create`
  // call the client makes immediately before it, and for the same reason.
  // Authentication comes first, before payload validation and before the SMTP
  // capability check, so an anonymous caller learns nothing about the
  // deployment and drives no work beyond one team lookup.
  app.post('/api/notify-new-feedback', feedbackNotificationLimiter, async (req, res) => {
    const { teamId, password, sessionToken, feedback } = req.body || {};

    if (typeof teamId !== 'string' || !teamId || (!password && !sessionToken)) {
      return res.status(401).json({ error: 'unauthenticated' });
    }

    const { team, error: authError } = await teamService.authenticateTeam(teamId, password, sessionToken);
    // One opaque answer for "no such team" and "wrong credential", so the route
    // cannot be used to enumerate team ids.
    if (authError || !team) {
      return res.status(401).json({ error: 'unauthenticated' });
    }

    if (!mailerService.smtpEnabled || !mailerService.mailer) {
      return res.status(204).end();
    }

    if (!feedback || !feedback.title || !feedback.type) {
      return res.status(400).json({ error: 'missing_feedback_data' });
    }

    if (typeof feedback.title !== 'string' || feedback.title.length > 200 ||
        typeof feedback.description !== 'string' || feedback.description.length > 10000 ||
        (feedback.type !== 'bug' && feedback.type !== 'feature')) {
      return res.status(400).json({ error: 'invalid_feedback_data' });
    }

    try {
      const settings = await dataStore.loadGlobalSettings();
      const adminEmail = settings.adminEmail;

      if (!adminEmail) {
        return res.status(204).end();
      }

      const typeLabel = feedback.type === 'bug' ? 'Bug Report' : 'Feature Request';
      const typeEmoji = feedback.type === 'bug' ? '🐛' : '✨';
      // The reporting team comes from the authenticated record, never from the
      // request body — otherwise a member of one team could file a report the
      // administrator reads as another team's. Same rule as `/api/send-invite`.
      const reportingTeamName = team.name || 'a RetroGemini team';
      const safeFeedbackTitle = escapeHtml(feedback.title);
      const safeFeedbackTeamName = escapeHtml(reportingTeamName);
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
Team: ${reportingTeamName}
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
      res.status(204).end();
    } catch (err) {
      console.error('[Server] Failed to send feedback notification email', err);
      res.status(204).end();
    }
  });
};

export { registerPublicRoutes };

/**
 * Single sign-on routes (`docs/agents/sso.md`), all under `/api/auth/oidc/`.
 *
 * | Route | What it does |
 * |---|---|
 * | `GET /session` | Whether SSO is on (and signs in automatically), who is signed in, and the teams their sign-in opens |
 * | `GET /login` | Sends the browser to the provider (sets the flow cookie) |
 * | `GET /callback` | The provider's answer: signs the person in (sets the identity cookie) |
 * | `POST /enter` | Opens a linked team: a team session token, as a login answers |
 * | `POST /link` | Links the team a session token opens to the person signed in |
 * | `POST /unlink` | Removes one team from the person's teams |
 * | `POST /logout` | Ends the single sign-on in this application (and at the provider, when configured) |
 *
 * ## Who is signed in: an HttpOnly cookie, and nothing else
 *
 * The identity token (`tokenService.createSsoIdentityToken`, twelve hours) is
 * never readable by the page's scripts. Over HTTPS the cookies are `__Host-`
 * prefixed: Secure, `Path=/`, no `Domain`, so a site on a sibling subdomain
 * (another application of the same cluster domain) cannot plant its own
 * sign-in in this one's browser; and a name sent twice is read as none, which
 * is what such a planted copy would look like over plain HTTP.
 *
 * ## Why the POST routes insist on JSON
 *
 * A cookie rides along with any request the browser sends here, a form posted
 * by another site included. `SameSite=Lax` keeps it off cross-site posts, but a
 * sibling subdomain is the same *site*. A request whose body is JSON cannot be
 * sent cross-origin without a CORS preflight, which this server never answers:
 * `415 json_required` for anything else closes that door. It is answered
 * before any rate limiter counts the request: another site can make a
 * browser send such posts, and counted, they would use up the address's
 * budget until its person's own sign-out was refused.
 *
 * ## When single sign-on is off
 *
 * `/session` answers `{ enabled: false }`, the two GET routes send the browser
 * back to the application with `?sso=error&reason=disabled`, and the POST
 * routes answer `404 sso_disabled`. Nothing else in the application changes.
 */

import { rateLimit } from 'express-rate-limit';
import { OIDC_CALLBACK_PATH } from '../services/oidcConfig.js';
import { SsoError } from '../services/oidcService.js';
import { createPublicAccess } from '../services/publicAccess.js';
import { NO_OP_SECURITY_EVENTS, SECURITY_ACTIONS } from '../services/securityEvents.js';
import {
  SSO_IDENTITY_DELETE,
  findLink,
  isLinkableTeamId,
  linkStatus,
  readLinks,
  withLink,
  withSignIn,
  withoutLinks
} from '../services/ssoLinks.js';
import { isValidRaterId } from '../../utils/actionImpact.js';

const IDENTITY_COOKIE = 'rg-sso';
const FLOW_COOKIE = 'rg-sso-flow';
const MAX_TOKEN_LENGTH = 4096;
// How many linked teams one read of a person's teams reads at a time.
const LINKED_TEAMS_READ_AT_ONCE = 8;

/** The application's own origin as this request reached it, or null. */
const requestOrigin = (req) => {
  const host = typeof req.get === 'function' ? req.get('host') : undefined;
  if (typeof host !== 'string' || !host) return null;
  try {
    const url = new URL(`${req.protocol === 'https' ? 'https' : 'http'}://${host}/`);
    return url.pathname === '/' && !url.search && !url.hash && !url.username ? url : null;
  } catch {
    return null;
  }
};

/** One cookie of the request, or null — and null when the name comes twice. */
export const readSingleCookie = (req, name) => {
  const header = req.headers?.cookie;
  if (typeof header !== 'string' || header === '') return null;
  let found = null;
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at < 0 || part.slice(0, at).trim() !== name) continue;
    // Two cookies of one name: one was planted, and nothing tells which.
    if (found !== null) return null;
    found = part.slice(at + 1).trim();
  }
  if (!found) return null;
  try {
    return decodeURIComponent(found);
  } catch {
    return null;
  }
};

// Where the browser lands back in the application: a path, never an origin.
// The mount's path is the request's own (or the configured callback's), and a
// relative `Location` resolves against the address the browser is on, so no
// header of the request can send it elsewhere.
const withSsoParams = (appBase, kind, reason) => {
  const params = new URLSearchParams({ sso: kind, ...(reason ? { reason } : {}) });
  return `${appBase.pathname}?${params}`;
};

export const registerOidcRoutes = ({
  app,
  // `createSingleSignOn`'s answer: `{ config, service }`, the service null when off.
  sso,
  tokenService,
  teamService,
  dataStore,
  // Audit H45 — see the note on the same parameter in `superAdminRoutes.js`
  // for why the default is a no-op and what asserts the real wiring.
  securityEvents = NO_OP_SECURITY_EVENTS,
  env = process.env,
  clock = () => new Date(),
  readLimiterMax = 120,
  writeLimiterMax = 60,
  // Per pod and per address, like every limiter here: a whole office behind
  // one egress address signs in at the start of the same meeting.
  flowLimiterMax = 120,
  // The sign-out's own budget: busy writes from an address (opening and
  // linking teams) must never be what keeps one of its people signed in.
  logoutLimiterMax = 120
}) => {
  const config = sso?.config ?? { enabled: false };
  const service = sso?.service ?? null;
  const enabled = Boolean(config.enabled && service);
  const access = createPublicAccess({ env });

  const limiter = (max) => rateLimit({
    windowMs: 60 * 1000,
    max,
    message: { error: 'too_many_requests', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false
  });
  const readLimiter = limiter(readLimiterMax);
  const writeLimiter = limiter(writeLimiterMax);
  const logoutLimiter = limiter(logoutLimiterMax);
  // Each one sends the browser to the provider, or calls it. They are the
  // browser's own navigations: past the limit it lands back on the login
  // screen, which says the sign-in service is busy, never on a page of JSON.
  const flowLimiter = (max) => rateLimit({
    windowMs: 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.set('Cache-Control', 'no-store');
      const callbackUrl = callbackUrlFor(req);
      if (!callbackUrl) return res.status(429).type('text/plain').send('Too Many Requests');
      return res.redirect(302, withSsoParams(appBaseOf(callbackUrl), 'error', 'unavailable'));
    }
  });
  const loginLimiter = flowLimiter(flowLimiterMax);
  const callbackLimiter = flowLimiter(flowLimiterMax);

  /**
   * The callback address for this request's mount: `OIDC_REDIRECT_URI` when
   * configured, else the reverse-proxy mount it came through
   * (`PROXY_BASE_URL`), else its own origin. Derived from the request, so the
   * cookies are set on the origin the provider sends the browser back to.
   */
  const callbackUrlFor = (req) => {
    if (config.redirectUri) return new URL(config.redirectUri.href);
    const base = access.proxyUrl(req) ?? requestOrigin(req);
    return base ? new URL(OIDC_CALLBACK_PATH, base) : null;
  };

  /** The application's own address on the mount of a callback address. */
  const appBaseOf = (callbackUrl) => new URL(callbackUrl.href.slice(0, -OIDC_CALLBACK_PATH.length));

  // `__Host-` names over HTTPS, plain names over HTTP (where `Secure` cannot
  // be set). A request reads only the names of its own scheme: over HTTPS a
  // plain-named cookie is one a sibling subdomain could have planted.
  const cookieNamesFor = (callbackUrl) => {
    const secure = callbackUrl?.protocol === 'https:';
    return {
      secure,
      identity: secure ? `__Host-${IDENTITY_COOKIE}` : IDENTITY_COOKIE,
      flow: secure ? `__Host-${FLOW_COOKIE}` : FLOW_COOKIE
    };
  };

  const cookieOptions = (secure, maxAge) => ({
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    ...(maxAge === undefined ? {} : { maxAge })
  });

  // The ID token's `iss` was checked against the discovered issuer, which is
  // the configured one: a sign-in whose issuer is not the configured one now
  // was made with another provider (OIDC_ISSUER_URL changed since), which this
  // configuration never vouched for.
  const fromThisProvider = (identity) => {
    try {
      return new URL(identity.issuer).href === config.issuer.href;
    } catch {
      return false;
    }
  };

  /** Who is signed in on this request, or null. */
  const identityOf = (req) => {
    const callbackUrl = callbackUrlFor(req);
    if (!callbackUrl) return null;
    const token = readSingleCookie(req, cookieNamesFor(callbackUrl).identity);
    if (!token || token.length > MAX_TOKEN_LENGTH) return null;
    const identity = tokenService.validateSsoIdentityToken(token);
    return identity && fromThisProvider(identity) ? identity : null;
  };

  /**
   * A linked team's name and roster. A summary PostgreSQL refuses (a lone
   * surrogate or a NUL escape in the team's text, read as `jsonb`) is read
   * from the full record instead, as the socket handlers' roster is
   * (`loadRosterTeam`): one such team must not hide every link of everyone
   * linked to it. A full record that cannot be read either still throws.
   */
  const loadLinkedTeam = async (teamId) => {
    try {
      return await dataStore.loadTeamSummary(teamId);
    } catch (err) {
      console.warn(`[SSO] The summary of a linked team could not be read (${err?.code ?? err?.name ?? 'error'}); reading its full record`);
      return dataStore.loadTeam(teamId);
    }
  };

  /** One link read against its team: its status, or null when the team is gone. */
  const readLinkedTeam = async (link) => {
    let authState;
    try {
      authState = await dataStore.loadTeamAuthState(link.teamId);
    } catch (err) {
      // A corrupt epoch row (a password change repairs it): the link cannot
      // be judged, so it is shown as needing the password again.
      console.warn(`[SSO] The session epoch of a linked team could not be read (${err?.name ?? 'error'})`);
      authState = { exists: true, sessionEpoch: null };
    }
    const summary = authState.exists ? await loadLinkedTeam(link.teamId) : null;
    if (!summary) return null;
    return {
      teamId: link.teamId,
      teamName: summary.name,
      role: link.role,
      status: linkStatus(link, { authState, members: summary.members })
    };
  };

  /** The teams an identity's links open, each with its status, by name. */
  const teamsOf = async (identity) => {
    const links = readLinks(await dataStore.loadSsoIdentity(identity.identityId));
    // A few links read at a time: two store reads each, for at most
    // SSO_MAX_LINKS links.
    const read = new Array(links.length);
    let next = 0;
    const worker = async () => {
      while (next < links.length) {
        const index = next;
        next += 1;
        read[index] = await readLinkedTeam(links[index]);
      }
    };
    await Promise.all(Array.from({ length: Math.min(LINKED_TEAMS_READ_AT_ONCE, links.length) }, worker));
    const teams = read.filter(Boolean);
    const gone = links.filter((_, index) => !read[index]).map((link) => link.teamId);
    // The teams deleted since they were linked leave the record. Best-effort:
    // left behind, they are read as gone again next time.
    if (gone.length > 0) {
      await dataStore.updateSsoIdentity(identity.identityId, (current) => {
        const result = withoutLinks(current, gone);
        if (!result) return null;
        return result.empty ? SSO_IDENTITY_DELETE : result.record;
      }).catch((err) => console.warn('[SSO] Could not forget the links to deleted teams', err));
    }
    return teams.sort((a, b) => String(a.teamName).localeCompare(String(b.teamName), undefined, { sensitivity: 'base' }));
  };

  // Every POST route: single sign-on on, a JSON body, and someone signed in.
  // Every POST route's first step, before its rate limiter: a post that is
  // not JSON is refused uncounted (see "Why the POST routes insist on JSON").
  const jsonPost = (req, res, next) => {
    if (!enabled) return res.status(404).json({ error: 'sso_disabled' });
    if (!req.is('application/json')) return res.status(415).json({ error: 'json_required' });
    return next();
  };

  const signedIn = (req, res, next) => {
    const identity = identityOf(req);
    if (!identity) return res.status(401).json({ error: 'sso_not_signed_in' });
    res.locals.ssoIdentity = identity;
    return next();
  };

  const actorOf = (identity) => `sso:${identity.subject}`;

  app.get('/api/auth/oidc/session', readLimiter, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!enabled) return res.json({ enabled: false });
    try {
      const identity = identityOf(req);
      // `autoLogin`: the login screen sends a visitor nobody signed in yet to
      // the provider at once (OIDC_AUTO_LOGIN); the browser alone knows when it
      // must not (an invitation, a failed sign-in, a sign-out it was asked for).
      const base = { enabled: true, providerName: config.providerName, autoLogin: Boolean(config.autoLogin) };
      if (!identity) return res.json({ ...base, user: null, teams: [] });
      return res.json({
        ...base,
        user: { name: identity.name, email: identity.email },
        teams: await teamsOf(identity)
      });
    } catch (err) {
      console.error('[SSO] Failed to read the signed-in teams', err);
      return res.status(500).json({ error: 'failed_to_load' });
    }
  });

  app.get('/api/auth/oidc/login', loginLimiter, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const callbackUrl = callbackUrlFor(req);
    if (!callbackUrl) return res.status(400).type('text/plain').send('Bad Request');
    const appBase = appBaseOf(callbackUrl);
    if (!enabled) return res.redirect(302, withSsoParams(appBase, 'error', 'disabled'));
    try {
      const { authorizationUrl, flow } = await service.startLogin({ redirectUri: callbackUrl });
      const names = cookieNamesFor(callbackUrl);
      res.cookie(names.flow, flow, cookieOptions(names.secure, service.flowLifetimeMs));
      return res.redirect(302, authorizationUrl);
    } catch (err) {
      const reason = err instanceof SsoError ? err.reason : 'failed';
      console.warn(`[SSO] A sign-in could not start (${reason})`, err?.cause ?? err);
      return res.redirect(302, withSsoParams(appBase, 'error', reason));
    }
  });

  app.get('/api/auth/oidc/callback', callbackLimiter, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const callbackUrl = callbackUrlFor(req);
    if (!callbackUrl) return res.status(400).type('text/plain').send('Bad Request');
    const appBase = appBaseOf(callbackUrl);
    if (!enabled) return res.redirect(302, withSsoParams(appBase, 'error', 'disabled'));

    const names = cookieNamesFor(callbackUrl);
    const sealedFlow = readSingleCookie(req, names.flow);
    // One answer per sign-in: the flow cookie goes whatever happens next.
    res.clearCookie(names.flow, cookieOptions(names.secure));
    const queryAt = req.originalUrl.indexOf('?');
    const query = new URLSearchParams(queryAt < 0 ? '' : req.originalUrl.slice(queryAt + 1));

    try {
      const identity = await service.completeLogin({ flow: sealedFlow, query });
      // openid-client accepts a discovered issuer that is not the configured
      // URL for Entra ID and Azure AD B2C (a tenant named by its domain, or
      // `organizations`), and the ID token then names another issuer. Its
      // cookie would be refused on every request (`identityOf`): a sign-in
      // that ends signed out with nothing said. Refused here, both named.
      if (!fromThisProvider(identity)) {
        console.warn(`[SSO] A sign-in came back from issuer ${identity.issuer}, not OIDC_ISSUER_URL ${config.issuer.href}: refused. Set OIDC_ISSUER_URL to the issuer the provider's ID tokens name (for Entra ID, with the tenant's id)`);
        return res.redirect(302, withSsoParams(appBase, 'error', 'failed'));
      }
      // What the provider says now replaces what the record held. Best-effort:
      // it only feeds the console's reading of the record.
      await dataStore.updateSsoIdentity(identity.identityId, (current) =>
        withSignIn(current, { name: identity.name, email: identity.email, now: clock().toISOString() })
      ).catch((err) => console.warn('[SSO] Could not refresh the signed-in profile', err));
      res.cookie(
        names.identity,
        tokenService.createSsoIdentityToken(identity),
        cookieOptions(names.secure, tokenService.ssoIdentityExpiryMs)
      );
      console.info('[SSO] A sign-in completed');
      return res.redirect(302, withSsoParams(appBaseOf(new URL(identity.redirectUri)), 'signed-in'));
    } catch (err) {
      const reason = err instanceof SsoError ? err.reason : 'failed';
      console.warn(`[SSO] A sign-in did not complete (${reason}): ${err?.message ?? err}`);
      return res.redirect(302, withSsoParams(appBase, 'error', reason));
    }
  });

  app.post('/api/auth/oidc/enter', jsonPost, writeLimiter, signedIn, async (req, res) => {
    try {
      const identity = res.locals.ssoIdentity;
      const { teamId } = req.body || {};
      if (!isLinkableTeamId(teamId)) return res.status(400).json({ error: 'invalid_request' });

      const link = findLink(await dataStore.loadSsoIdentity(identity.identityId), teamId);
      if (!link) return res.status(404).json({ error: 'sso_link_not_found' });

      // As the password login does: the epoch is read before the record, so a
      // password change committed between the two mints a token refused at
      // once, never one under the new epoch for a link made under the old.
      const authState = await dataStore.loadTeamAuthState(teamId);
      const team = authState.exists ? await dataStore.loadTeam(teamId) : null;
      if (!team) return res.status(404).json({ error: 'team_not_found' });

      const status = linkStatus(link, { authState, members: team.members });
      if (status === 'revoked') return res.status(409).json({ error: 'sso_link_revoked' });
      if (status === 'member_removed') return res.status(409).json({ error: 'sso_member_removed' });

      // The link's role travels in the token (`role`): a participant's link
      // opens no facilitator seat (the agreement routes read it).
      const sessionToken = tokenService.createSessionToken(team.id, null, { sessionEpoch: authState.sessionEpoch, via: 'sso', role: link.role });
      return res.json({
        team: teamService.sanitizeTeamForClient(team),
        sessionToken,
        role: link.role,
        memberId: link.memberId
      });
    } catch (err) {
      console.error('[SSO] Failed to open a linked team', err);
      return res.status(500).json({ error: 'failed_to_enter' });
    }
  });

  app.post('/api/auth/oidc/link', jsonPost, writeLimiter, signedIn, async (req, res) => {
    try {
      const identity = res.locals.ssoIdentity;
      const { teamId, sessionToken, memberId = null } = req.body || {};
      if (!isLinkableTeamId(teamId) || typeof sessionToken !== 'string' || !sessionToken || sessionToken.length > MAX_TOKEN_LENGTH) {
        return res.status(400).json({ error: 'invalid_request' });
      }
      if (memberId !== null && !isValidRaterId(memberId)) return res.status(400).json({ error: 'invalid_request' });

      // The proof of access: a current session token of this very team.
      const { claims, state, error } = await teamService.verifySessionToken(sessionToken, { teamId });
      if (error === 'team_not_found') return res.status(404).json({ error });
      if (error) return res.status(401).json({ error });

      // A facilitator link needs the team password; a participant link, a
      // member of the roster who is not the facilitator row (that row is the
      // password's too).
      let role;
      if (memberId === null) {
        if (claims.via !== 'team-password') return res.status(403).json({ error: 'sso_password_required' });
        role = 'facilitator';
      } else {
        const summary = await loadLinkedTeam(teamId);
        const member = Array.isArray(summary?.members) ? summary.members.find((candidate) => candidate && candidate.id === memberId) : undefined;
        if (!member) return res.status(404).json({ error: 'member_not_found' });
        if (member.role === 'facilitator') return res.status(403).json({ error: 'sso_password_required' });
        role = 'participant';
      }

      let outcome = null;
      await dataStore.updateSsoIdentity(identity.identityId, (current) => {
        outcome = withLink(current, {
          identity,
          teamId,
          role,
          memberId: role === 'participant' ? memberId : null,
          sessionEpoch: state.sessionEpoch,
          now: clock().toISOString()
        });
        return outcome.changed ? outcome.record : null;
      });
      if (outcome.refused === 'limit') return res.status(409).json({ error: 'sso_link_limit' });

      if (outcome.changed) {
        await securityEvents.record(req, {
          action: SECURITY_ACTIONS.TEAM_SSO_LINK,
          actor: actorOf(identity),
          outcome: 'success',
          target: teamId,
          detail: { role: outcome.role, credential: claims.via ?? 'unknown' }
        });
      }
      return res.json({ linked: true, changed: outcome.changed, role: outcome.role, teams: await teamsOf(identity) });
    } catch (err) {
      console.error('[SSO] Failed to link a team', err);
      return res.status(500).json({ error: 'failed_to_link' });
    }
  });

  app.post('/api/auth/oidc/unlink', jsonPost, writeLimiter, signedIn, async (req, res) => {
    try {
      const identity = res.locals.ssoIdentity;
      const { teamId } = req.body || {};
      if (!isLinkableTeamId(teamId)) return res.status(400).json({ error: 'invalid_request' });

      let removed = null;
      await dataStore.updateSsoIdentity(identity.identityId, (current) => {
        removed = findLink(current, teamId);
        if (!removed) return null;
        const result = withoutLinks(current, [teamId]);
        return result.empty ? SSO_IDENTITY_DELETE : result.record;
      });

      if (removed) {
        await securityEvents.record(req, {
          action: SECURITY_ACTIONS.TEAM_SSO_UNLINK,
          actor: actorOf(identity),
          outcome: 'success',
          target: teamId,
          detail: { role: removed.role }
        });
      }
      return res.json({ unlinked: Boolean(removed), teams: await teamsOf(identity) });
    } catch (err) {
      console.error('[SSO] Failed to unlink a team', err);
      return res.status(500).json({ error: 'failed_to_unlink' });
    }
  });

  app.post('/api/auth/oidc/logout', jsonPost, logoutLimiter, async (req, res) => {
    const callbackUrl = callbackUrlFor(req);
    if (!callbackUrl) return res.status(400).json({ error: 'invalid_request' });
    // Read before the cookie is cleared. The provider's sign-out is for
    // someone this request shows signed in: the header's Logout sends this
    // for everyone (a tab may not know of a sign-in its browser holds), and
    // someone who never signed in here stays in the application.
    const identity = identityOf(req);
    const names = cookieNamesFor(callbackUrl);
    res.clearCookie(names.identity, cookieOptions(names.secure));
    const endSessionUrl = identity ? await service.endSessionUrl({ postLogoutRedirectUri: appBaseOf(callbackUrl).href }) : null;
    return res.json({ signedOut: true, endSessionUrl });
  });

  // For the routes that serve only a person the organization's provider
  // signed in (the company directory, `docs/agents/directory.md`): who is
  // signed in on a request, read from the identity cookie, or null. Always
  // null while single sign-on is off.
  return {
    enabled,
    identityOf: (req) => (enabled ? identityOf(req) : null)
  };
};

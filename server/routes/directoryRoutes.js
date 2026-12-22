import { rateLimit } from 'express-rate-limit';
import {
  DirectoryUnavailableError,
  directoryQueryLongEnough,
  directoryTerms
} from '../services/directoryService.js';

/**
 * The company directory, searched from the invitation dialog
 * (`docs/agents/directory.md`). Two routes, both POST because the team
 * credential belongs in the body, never in a logged URL:
 *
 * | Route | Answers |
 * |---|---|
 * | `POST /api/directory/status` | `{ available }`: whether this session may search a configured directory. Never asks the directory |
 * | `POST /api/directory/search` | `{ people: [{ name, email }] }`, ten at most; `404 directory_not_configured`, `403 directory_forbidden`, `400 query_too_short`, `502 directory_unavailable` |
 *
 * **Who may search.** The directory lists everyone in the organization, so it
 * is shown only to a person the organization's own provider signed in: the
 * single sign-on identity cookie, read on every request (`registerOidcRoutes`'
 * `identityOf`). A team credential is still needed, since the search is made
 * from a team session, but it proves nothing about who holds it: anyone who
 * reaches the application creates a team, and its password, in one request.
 * Without single sign-on, nobody searches, and addresses are typed as before.
 */
export const registerDirectoryRoutes = ({
  app,
  directory,
  teamService,
  // Whether single sign-on is on, and who it signed in on a request (null for nobody).
  ssoEnabled = false,
  signedInIdentity = (_req) => null,
  credentialLimiterMax = 20,
  searchLimiterMax = 120
}) => {
  if (directory.enabled && !ssoEnabled) {
    console.warn('[Directory] Directory search needs single sign-on (OIDC_ENABLED=true): nobody can search the directory until it is on');
  }
  // Rejected credentials only, as for the other routes a team credential
  // opens (`publicRoutes.js`): a whole office shares one address.
  const credentialLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: credentialLimiterMax,
    message: { error: 'too_many_attempts', retryAfter: '15 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401
  });
  // Every search costs a request to the organization's directory: a budget
  // per address, far above what people typing names send.
  const searchLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: searchLimiterMax,
    message: { error: 'too_many_requests', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false
  });

  /** null when the team credential is refused, else whether this person may search. */
  const mayAccess = async (req) => {
    const { teamId, password, sessionToken } = req.body || {};
    if (typeof teamId !== 'string' || !teamId || (!password && !sessionToken)) return null;
    const { error } = await teamService.authenticateTeam(teamId, password, sessionToken, { needsTeam: false });
    if (error) return null;
    return signedInIdentity(req) !== null;
  };

  app.post('/api/directory/status', credentialLimiter, async (req, res) => {
    try {
      const allowed = await mayAccess(req);
      if (allowed === null) return res.status(401).json({ error: 'unauthenticated' });
      res.set('Cache-Control', 'no-store');
      return res.json({ available: Boolean(directory.enabled && allowed) });
    } catch (err) {
      console.error('[Directory] Failed to read the directory status', err);
      return res.status(500).json({ error: 'failed_to_load' });
    }
  });

  app.post('/api/directory/search', searchLimiter, credentialLimiter, async (req, res) => {
    let allowed;
    try {
      allowed = await mayAccess(req);
    } catch (err) {
      console.error('[Directory] Failed to authenticate a directory search', err);
      return res.status(500).json({ error: 'failed_to_load' });
    }
    if (allowed === null) return res.status(401).json({ error: 'unauthenticated' });
    if (!directory.enabled) return res.status(404).json({ error: 'directory_not_configured' });
    if (!allowed) return res.status(403).json({ error: 'directory_forbidden' });

    const terms = directoryTerms(req.body?.query);
    if (!directoryQueryLongEnough(terms)) return res.status(400).json({ error: 'query_too_short' });

    let people;
    try {
      people = await directory.search(terms);
    } catch (err) {
      // Never the query: whom someone looked for is nobody's business.
      const reason = err instanceof DirectoryUnavailableError ? err.reason : 'unexpected error';
      console.warn(`[Directory] A search failed: ${reason}`);
      return res.status(502).json({ error: 'directory_unavailable' });
    }
    res.set('Cache-Control', 'no-store');
    return res.json({ people });
  });
};

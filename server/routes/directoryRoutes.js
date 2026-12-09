import rateLimit from 'express-rate-limit';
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
 * is shown to the people a team trusts with that: a session opened with the
 * team password (the facilitator's access), or by single sign-on (someone the
 * organization's own provider signed in). A guest who came through an
 * invitation link — possibly from outside the organization — types addresses,
 * as before. What opened the session is the token's `via` claim
 * (`sessionTokens.js`); a token from before that claim searches nothing until
 * the next password login.
 */
export const registerDirectoryRoutes = ({
  app,
  directory,
  teamService,
  tokenService,
  credentialLimiterMax = 20,
  searchLimiterMax = 120
}) => {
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

  /** null when the credential is refused, else whether this session may search. */
  const mayAccess = async (body) => {
    const { teamId, password, sessionToken } = body || {};
    if (typeof teamId !== 'string' || !teamId || (!password && !sessionToken)) return null;
    const { error, via } = await teamService.authenticateTeam(teamId, password, sessionToken, { needsTeam: false });
    if (error) return null;
    // The password itself, or the claim of the token that authenticated.
    const opened = via === 'team-password'
      ? 'team-password'
      : (typeof sessionToken === 'string' ? tokenService.validateSessionToken(sessionToken)?.via ?? null : null);
    return opened === 'team-password' || opened === 'sso';
  };

  app.post('/api/directory/status', credentialLimiter, async (req, res) => {
    try {
      const allowed = await mayAccess(req.body);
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
      allowed = await mayAccess(req.body);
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

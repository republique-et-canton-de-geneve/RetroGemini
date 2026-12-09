/**
 * The company directory the invitation dialog searches (`docs/agents/directory.md`):
 * people found by their first or last name, each with the address an
 * invitation is mailed to.
 *
 * One request per search, made by the server as itself (its own token, never
 * the person's), with a five-second limit: a directory that is slow or down
 * answers `DirectoryUnavailableError`, and the dialog keeps its manual entry.
 * What is asked for is the least each directory allows: a name and an
 * address, ten people at most. Nothing is stored, and the query is never
 * logged. No request follows a redirect, and no answer is read past
 * `DIRECTORY_RESPONSE_MAX_BYTES`: the rule `outboundHttp.js` keeps for the
 * server's other calls.
 */

import { parseDirectoryConfig, insecureDirectoryWarning } from './directoryConfig.js';
import { parseEmailInput } from '../../utils/emailAddress.js';
import { cleanMemberName } from '../../utils/memberName.js';

// The words a query is cut into: the rule the dialog shares (utils/directoryQuery.js).
export { directoryQueryLongEnough, directoryTerms } from '../../utils/directoryQuery.js';

export const DIRECTORY_MAX_RESULTS = 10;
// The most of an answer that is read: ten people, or a token, take a few
// kilobytes, so anything longer is not an answer to these requests.
export const DIRECTORY_RESPONSE_MAX_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 5_000;
// A token is renewed this long before the directory says it expires.
const TOKEN_EARLY_RENEWAL_MS = 60_000;
// A token endpoint that says nothing of a lifetime: five minutes.
const DEFAULT_TOKEN_LIFETIME_MS = 5 * 60_000;

/** The directory could not be searched: down, slow, refusing the server's credentials, or answering nonsense. */
export class DirectoryUnavailableError extends Error {
  constructor(reason) {
    super(`The directory could not be searched (${reason})`);
    this.name = 'DirectoryUnavailableError';
    this.reason = reason;
  }
}

const withPath = (base, path) => new URL(`${base.href.replace(/\/+$/, '')}/${path}`);

// An answer the search does not read is given back now: unread, it holds its
// connection until the collector finds it. Cancelling never throws here, and
// its promise is settled quietly.
const discard = (response) => {
  const cancelled = response?.body?.cancel?.();
  if (cancelled && typeof cancelled.catch === 'function') cancelled.catch(() => {});
};

const TOO_LARGE = Symbol('too large');

// An answer's JSON, read up to DIRECTORY_RESPONSE_MAX_BYTES: past it, the
// rest is cancelled and `TOO_LARGE` comes back. `undefined` for an answer
// that is not JSON or could not be read to its end (the time limit ends the
// read too). Decoded as `response.json()` decodes, a byte-order mark dropped.
const readJson = async (response) => {
  const reader = response.body?.getReader();
  if (!reader) return undefined;
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > DIRECTORY_RESPONSE_MAX_BYTES) {
        reader.cancel().catch(() => {});
        return TOO_LARGE;
      }
      parts.push(value);
    }
  } catch {
    return undefined;
  }
  try {
    return JSON.parse(new TextDecoder().decode(Buffer.concat(parts)));
  } catch {
    return undefined;
  }
};

// Microsoft Graph: every word starts the given name, the surname, the display
// name or the address (`startsWith`, which Graph runs without advanced
// queries). An OData string doubles its quotes. `accountEnabled` is returned
// only when selected, and a disabled account is left out here rather than in
// the filter, which would take Graph's advanced queries.
const graphUrl = (base, terms) => {
  const odata = (value) => `'${value.replace(/'/g, "''")}'`;
  const fields = ['givenName', 'surname', 'displayName', 'mail'];
  const filter = terms
    .map((term) => `(${fields.map((field) => `startswith(${field},${odata(term)})`).join(' or ')})`)
    .join(' and ');
  const url = withPath(base, 'users');
  url.searchParams.set('$filter', filter);
  url.searchParams.set('$select', 'id,displayName,givenName,surname,mail,accountEnabled');
  url.searchParams.set('$top', String(DIRECTORY_MAX_RESULTS));
  return url;
};

const graphPeople = (body) => (Array.isArray(body?.value) ? body.value : [])
  .filter((user) => user?.accountEnabled !== false)
  .map((user) => ({
    name: user?.displayName || [user?.givenName, user?.surname].filter(Boolean).join(' '),
    email: user?.mail
  }));

// Keycloak: its own search, prefix-based, on the username, the first and last
// names and the address, each word matching one of them. Disabled accounts
// are left out.
const keycloakUrl = (base, terms) => {
  const url = withPath(base, 'users');
  url.searchParams.set('search', terms.join(' '));
  url.searchParams.set('max', String(DIRECTORY_MAX_RESULTS));
  url.searchParams.set('briefRepresentation', 'true');
  url.searchParams.set('enabled', 'true');
  return url;
};

const keycloakPeople = (body) => (Array.isArray(body) ? body : [])
  .filter((user) => user?.enabled !== false)
  .map((user) => ({
    name: [user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.username,
    email: user?.email
  }));

// SCIM 2.0 (RFC 7644 §3.4.2.2): every word starts one of the name's parts,
// the display name, the user name or an address. A SCIM string is a JSON one.
const scimUrl = (base, terms) => {
  const attributes = ['name.givenName', 'name.familyName', 'displayName', 'userName', 'emails.value'];
  const filter = terms
    .map((term) => `(${attributes.map((attribute) => `${attribute} sw ${JSON.stringify(term)}`).join(' or ')})`)
    .join(' and ');
  const url = withPath(base, 'Users');
  url.searchParams.set('filter', filter);
  url.searchParams.set('count', String(DIRECTORY_MAX_RESULTS));
  url.searchParams.set('attributes', 'userName,name,displayName,emails,active');
  return url;
};

const scimEmail = (emails) => {
  const list = (Array.isArray(emails) ? emails : []).filter((entry) => typeof entry?.value === 'string');
  return (list.find((entry) => entry.primary === true) ?? list.find((entry) => entry.type === 'work') ?? list[0])?.value;
};

const scimPeople = (body) => (Array.isArray(body?.Resources) ? body.Resources : [])
  .filter((user) => user?.active !== false)
  .map((user) => ({
    name: user?.displayName
      || user?.name?.formatted
      || [user?.name?.givenName, user?.name?.familyName].filter(Boolean).join(' ')
      || user?.userName,
    email: scimEmail(user?.emails)
  }));

// `secretInBody`: how the client proves itself at the token endpoint.
const PROVIDERS = {
  graph: { url: graphUrl, people: graphPeople, accept: 'application/json', secretInBody: true },
  keycloak: { url: keycloakUrl, people: keycloakPeople, accept: 'application/json', secretInBody: false },
  scim: { url: scimUrl, people: scimPeople, accept: 'application/scim+json, application/json', secretInBody: false }
};

/**
 * The people a directory answered, as the dialog shows them: a name and an
 * address the shared rule accepts (`utils/emailAddress.js`), each address
 * once, ten at most. Someone without an address cannot be invited by mail and
 * is left out. The name becomes a member's name in the roster, so it is the
 * one a member may hold (`utils/memberName.js`): what reorders the text or
 * draws nothing is dropped, and a name the rule refuses (nothing left, or
 * longer than a member's name may be) gives way to the address.
 */
const cleanPeople = (people) => {
  const seen = new Set();
  const result = [];
  for (const person of people) {
    const parsed = parseEmailInput(typeof person.email === 'string' ? person.email : '');
    if (!parsed.ok || !parsed.email) continue;
    const key = parsed.email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const name = cleanMemberName(person.name);
    result.push({ name: name.ok ? name.name : parsed.email, email: parsed.email });
    if (result.length === DIRECTORY_MAX_RESULTS) break;
  }
  return result;
};

/**
 * @param {{
 *   config: import('./directoryConfig.js').DirectoryOn,
 *   fetchImpl?: typeof fetch,
 *   now?: () => number
 * }} deps
 */
export const createDirectoryService = ({ config, fetchImpl = fetch, now = Date.now }) => {
  const provider = PROVIDERS[config.provider];
  let cached = null;
  let pending = null;

  const requestToken = async () => {
    const { tokenUrl, clientId, clientSecret, scope } = config.auth;
    const form = new URLSearchParams({ grant_type: 'client_credentials' });
    if (scope) form.set('scope', scope);
    const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
    if (provider.secretInBody) {
      // Microsoft's identity platform, as it documents the grant.
      form.set('client_id', clientId);
      form.set('client_secret', clientSecret);
    } else {
      // HTTP Basic, the method every OAuth 2.0 server supports for a client
      // with a secret (RFC 6749 §2.3.1): each part form-encoded first.
      headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`).toString('base64')}`;
    }
    let response;
    try {
      response = await fetchImpl(tokenUrl, {
        method: 'POST',
        headers,
        body: form.toString(),
        // Never followed: a 307 or a 308 would send this body, the client's
        // secret in it for Graph, wherever the answer points. A redirect is
        // an answer that is not 2xx, and fails like one.
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    } catch {
      throw new DirectoryUnavailableError('token endpoint unreachable');
    }
    if (!response.ok) {
      discard(response);
      throw new DirectoryUnavailableError(`token endpoint answered ${response.status}`);
    }
    const body = await readJson(response);
    if (body === TOO_LARGE) {
      throw new DirectoryUnavailableError(`token endpoint answered more than ${DIRECTORY_RESPONSE_MAX_BYTES} bytes`);
    }
    const token = typeof body?.access_token === 'string' ? body.access_token : '';
    if (!token) throw new DirectoryUnavailableError('token endpoint answered no access token');
    const lifetime = Number(body.expires_in) > 0 ? Number(body.expires_in) * 1000 : DEFAULT_TOKEN_LIFETIME_MS;
    cached = { token, expiresAt: now() + Math.max(0, lifetime - TOKEN_EARLY_RENEWAL_MS) };
    return token;
  };

  // One token for every search until it nears its end; searches that arrive
  // while it is being fetched wait for the same request.
  const accessToken = () => {
    if (config.auth.kind === 'token') return Promise.resolve(config.auth.token);
    if (cached && cached.expiresAt > now()) return Promise.resolve(cached.token);
    if (!pending) {
      pending = requestToken().finally(() => {
        pending = null;
      });
    }
    return pending;
  };

  const ask = async (url, token) => {
    try {
      return await fetchImpl(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: provider.accept },
        // Never followed either: what another address answers is not the directory's.
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    } catch {
      throw new DirectoryUnavailableError('directory unreachable');
    }
  };

  /**
   * @param {string[]} terms what `directoryTerms` made of the query
   * @returns {Promise<{ name: string, email: string }[]>}
   */
  const search = async (terms) => {
    const url = provider.url(config.baseUrl, terms);
    const token = await accessToken();
    let response = await ask(url, token);
    // A token the directory no longer takes (revoked, or its clock ahead of
    // ours): fetched again, once. Only that token is forgotten: a search that
    // set out with it can be refused after another one already took a new one.
    if (response.status === 401 && config.auth.kind === 'client') {
      discard(response);
      if (cached?.token === token) cached = null;
      response = await ask(url, await accessToken());
    }
    if (!response.ok) {
      discard(response);
      throw new DirectoryUnavailableError(`directory answered ${response.status}`);
    }
    const body = await readJson(response);
    if (body === TOO_LARGE) {
      throw new DirectoryUnavailableError(`directory answered more than ${DIRECTORY_RESPONSE_MAX_BYTES} bytes`);
    }
    if (body === undefined) throw new DirectoryUnavailableError('directory answered something other than JSON');
    return cleanPeople(provider.people(body));
  };

  return { search };
};

/**
 * The directory as `server.js` wires it: the configuration read from the
 * environment and the service when it can run. Logs one line saying whether
 * it is on, and why not when it was asked for and cannot be — never a secret.
 *
 * @param {{ env?: Record<string, string | undefined>, log?: Pick<Console, 'info' | 'warn' | 'error'>, fetchImpl?: typeof fetch, now?: () => number }} [deps]
 */
export const createDirectory = ({ env = process.env, log = console, fetchImpl, now } = {}) => {
  const config = parseDirectoryConfig(env);
  if (!config.enabled) {
    if (config.problem) log.error(`[Directory] DIRECTORY_PROVIDER is set, but ${config.problem}: directory search stays off`);
    return { enabled: false, provider: null, search: null };
  }
  const warning = insecureDirectoryWarning(config);
  if (warning) log.warn(warning);
  const credentials = config.auth.kind === 'token' ? 'a bearer token' : `client ${config.auth.clientId} at ${config.auth.tokenUrl.href}`;
  log.info(`[Directory] Directory search is on: ${config.provider} at ${config.baseUrl.href}, as ${credentials}`);
  const service = createDirectoryService({ config, ...(fetchImpl ? { fetchImpl } : {}), ...(now ? { now } : {}) });
  return { enabled: true, provider: config.provider, search: service.search };
};

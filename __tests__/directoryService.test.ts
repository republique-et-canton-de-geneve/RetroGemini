// @vitest-environment node
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DIRECTORY_MAX_RESULTS,
  DIRECTORY_RESPONSE_MAX_BYTES,
  DirectoryUnavailableError,
  createDirectory,
  createDirectoryService,
  directoryQueryLongEnough,
  directoryTerms
} from '../server/services/directoryService.js';
import { parseDirectoryConfig } from '../server/services/directoryConfig.js';
import { startFakeOidcProvider } from './helpers/fakeOidcProvider.mjs';

/**
 * The company directory's search (`docs/agents/directory.md`): what each
 * directory is asked, how the server gets and keeps its own token, what comes
 * back to the dialog, and how every failure ends.
 *
 * Microsoft Graph and SCIM are played by a fake `fetch` that records each
 * request; Keycloak by the suite's own provider, which checks the client and
 * the token as a real one does.
 */

type Json = Record<string, any>;
type Recorded = { url: URL; init: Json };

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** A fetch that answers from `route`, and keeps every request it was sent. */
const fakeFetch = (route: (url: URL, init: Json) => Response | Promise<Response>) => {
  const requests: Recorded[] = [];
  const fetchImpl = vi.fn(async (input: URL | string, init: Json = {}) => {
    const url = new URL(String(input));
    requests.push({ url, init });
    return route(url, init);
  });
  return { requests, fetchImpl: fetchImpl as unknown as typeof fetch };
};

const serviceFor = (env: Record<string, string>, fetchImpl: typeof fetch, now?: () => number) => {
  const config = parseDirectoryConfig(env);
  if (!config.enabled) throw new Error(`directory off: ${JSON.stringify(config)}`);
  return createDirectoryService({ config, fetchImpl, ...(now ? { now } : {}) });
};

const GRAPH_ENV = {
  DIRECTORY_PROVIDER: 'graph',
  DIRECTORY_URL: 'https://graph.microsoft.com/v1.0',
  DIRECTORY_TOKEN_URL: 'https://login.microsoftonline.com/tenant-id/oauth2/v2.0/token',
  DIRECTORY_CLIENT_ID: 'graph-client',
  DIRECTORY_CLIENT_SECRET: 'graph-client-secret'
};

const SCIM_ENV = {
  DIRECTORY_PROVIDER: 'scim',
  DIRECTORY_URL: 'https://idm.example.org/scim/v2/',
  DIRECTORY_TOKEN: 'scim-bearer-token'
};

describe('the words of a query', () => {
  it('keeps four words at most, each holding only what a name or an address holds', () => {
    expect(directoryTerms('  Jean   Dupont ')).toEqual(['Jean', 'Dupont']);
    expect(directoryTerms('O\'Brien Jean-Pierre d’Alembert')).toEqual(['O\'Brien', 'Jean-Pierre', 'd’Alembert']);
    expect(directoryTerms('a b c d e f')).toEqual(['a', 'b', 'c', 'd']);
    // Nothing a directory's own syntax reads survives.
    expect(directoryTerms('"x") or (1 eq 1 *admin* \\')).toEqual(['x', 'or', '1', 'eq']);
    expect(directoryTerms('jean.dupont@example.org')).toEqual(['jean.dupont@example.org']);
    expect(directoryTerms(42)).toEqual([]);
    expect(directoryTerms('x'.repeat(200))[0]).toHaveLength(64);
  });

  it('needs two letters or digits before anything is sent', () => {
    expect(directoryQueryLongEnough(directoryTerms('j'))).toBe(false);
    expect(directoryQueryLongEnough(directoryTerms('- . *'))).toBe(false);
    expect(directoryQueryLongEnough(directoryTerms('jo'))).toBe(true);
    expect(directoryQueryLongEnough(directoryTerms('é l'))).toBe(true);
  });
});

describe('Microsoft Graph', () => {
  const route = (url: URL) => (url.pathname.endsWith('/token')
    ? jsonResponse(200, { access_token: 'graph-access-token', expires_in: 3599, token_type: 'Bearer' })
    : jsonResponse(200, {
      value: [
        { id: '1', displayName: 'Dupont, Jean', givenName: 'Jean', surname: 'Dupont', mail: 'Jean.Dupont@Example.org' },
        { id: '2', displayName: '', givenName: 'Jeanne', surname: 'Dupuis', mail: 'jeanne.dupuis@example.org' },
        // No mailbox, no invitation by mail.
        { id: '3', displayName: 'Jean Room', mail: null },
        // The same person twice (a namesake's alias): once.
        { id: '4', displayName: 'Jean Dupont', mail: 'jean.dupont@example.org' },
        { id: '5', displayName: 'Broken', mail: 'not an address' },
        // A disabled account cannot sign in to read the invitation.
        { id: '6', displayName: 'Jean Gone', mail: 'jean.gone@example.org', accountEnabled: false }
      ]
    }));

  // A directory name becomes a member's name in the roster, drawn on every
  // panel and card: the member-name rule applies (utils/memberName.js).
  it('cleans each name by the member-name rule, and names by the address anyone it refuses', async () => {
    const { fetchImpl } = fakeFetch((url) => (url.pathname.endsWith('/token')
      ? jsonResponse(200, { access_token: 'graph-access-token', expires_in: 3599, token_type: 'Bearer' })
      : jsonResponse(200, {
        value: [
          // An override, which makes a name read as another one.
          { id: '1', displayName: 'Ada‮ Lovelace', mail: 'ada@example.org' },
          // Longer than a member's name may be.
          { id: '2', displayName: 'B'.repeat(100), mail: 'long@example.org' },
          // Nothing a name is made of.
          { id: '3', displayName: '‏‪', mail: 'blank@example.org' }
        ]
      })));

    const people = await serviceFor(GRAPH_ENV, fetchImpl).search(directoryTerms('ada'));

    expect(people).toEqual([
      { name: 'Ada Lovelace', email: 'ada@example.org' },
      { name: 'long@example.org', email: 'long@example.org' },
      { name: 'blank@example.org', email: 'blank@example.org' }
    ]);
  });

  it('asks, as the application, for whoever every word starts a name or the address of', async () => {
    const { requests, fetchImpl } = fakeFetch(route);
    const people = await serviceFor(GRAPH_ENV, fetchImpl).search(directoryTerms('jean d\'up'));

    const [tokenRequest, searchRequest] = requests;
    // The client credentials grant, as Microsoft documents it: the secret in the body.
    expect(tokenRequest.url.href).toBe(GRAPH_ENV.DIRECTORY_TOKEN_URL);
    expect(tokenRequest.init.method).toBe('POST');
    expect(tokenRequest.init.headers.Authorization).toBeUndefined();
    expect(Object.fromEntries(new URLSearchParams(tokenRequest.init.body))).toEqual({
      grant_type: 'client_credentials',
      scope: 'https://graph.microsoft.com/.default',
      client_id: 'graph-client',
      client_secret: 'graph-client-secret'
    });

    expect(searchRequest.url.origin + searchRequest.url.pathname).toBe('https://graph.microsoft.com/v1.0/users');
    expect(searchRequest.init.headers.Authorization).toBe('Bearer graph-access-token');
    expect(searchRequest.url.searchParams.get('$filter')).toBe(
      '(startswith(givenName,\'jean\') or startswith(surname,\'jean\') or startswith(displayName,\'jean\') or startswith(mail,\'jean\'))'
      + ' and (startswith(givenName,\'d\'\'up\') or startswith(surname,\'d\'\'up\') or startswith(displayName,\'d\'\'up\') or startswith(mail,\'d\'\'up\'))'
    );
    // `accountEnabled` comes only when asked for.
    expect(searchRequest.url.searchParams.get('$select')).toBe('id,displayName,givenName,surname,mail,accountEnabled');
    expect(searchRequest.url.searchParams.get('$top')).toBe(String(DIRECTORY_MAX_RESULTS));

    // Each address as the shared rule cleans it (utils/emailAddress.js), once.
    expect(people).toEqual([
      { name: 'Dupont, Jean', email: 'jean.dupont@example.org' },
      { name: 'Jeanne Dupuis', email: 'jeanne.dupuis@example.org' }
    ]);
  });

  it('keeps its token until it nears its end, and shares one request for it', async () => {
    let clock = 1_000_000;
    const { requests, fetchImpl } = fakeFetch(route);
    const service = serviceFor(GRAPH_ENV, fetchImpl, () => clock);
    await Promise.all([service.search(['jean']), service.search(['paul'])]);
    await service.search(['anne']);
    const tokenRequests = () => requests.filter((request) => request.url.pathname.endsWith('/token')).length;
    expect(tokenRequests()).toBe(1);
    // A minute before its hour ends, the next search gets another.
    clock += 3599_000 - 60_000;
    await service.search(['anne']);
    expect(tokenRequests()).toBe(2);
  });
});

describe('a token the directory refuses, and the answers a search does not read', () => {
  const people = { value: [{ id: '1', displayName: 'Jean Dupont', mail: 'jean.dupont@example.org' }] };
  const isToken = (request: Recorded) => request.url.pathname.endsWith('/token');

  // Two searches that set out with the same token are refused one after the
  // other: the later refusal comes once the first search took a new token,
  // which it keeps (one request for it, never one per refusal).
  it('forgets only the token it was refused', async () => {
    let issued = 0;
    const held: ((response: Response) => void)[] = [];
    const { requests, fetchImpl } = fakeFetch((url, init) => {
      if (url.pathname.endsWith('/token')) {
        issued += 1;
        return jsonResponse(200, { access_token: `token-${issued}`, expires_in: 3599 });
      }
      if (init.headers.Authorization === 'Bearer token-1') return new Promise<Response>((resolve) => { held.push(resolve); });
      return jsonResponse(200, people);
    });
    const service = serviceFor(GRAPH_ENV, fetchImpl);
    const first = service.search(['jean']);
    const second = service.search(['dupont']);
    await vi.waitFor(() => expect(held).toHaveLength(2));

    held[0](jsonResponse(401, { error: 'invalid_token' }));
    await expect(first).resolves.toHaveLength(1);
    held[1](jsonResponse(401, { error: 'invalid_token' }));
    await expect(second).resolves.toHaveLength(1);

    expect(requests.filter(isToken)).toHaveLength(2);
    const retries = requests.filter((request) => !isToken(request)).slice(2);
    expect(retries.map((request) => request.init.headers.Authorization)).toEqual(['Bearer token-2', 'Bearer token-2']);
  });

  // An answer left unread holds its connection until the collector finds it.
  it('gives back every answer it does not read: a refusal it retries past, a refused client, a failing directory', async () => {
    const unread: Response[] = [];
    const kept = (response: Response) => {
      unread.push(response);
      return response;
    };

    let refused = false;
    const retried = fakeFetch((url) => {
      if (url.pathname.endsWith('/token')) return jsonResponse(200, { access_token: 'graph-access-token', expires_in: 3599 });
      if (!refused) {
        refused = true;
        return kept(jsonResponse(401, { error: 'invalid_token' }));
      }
      return jsonResponse(200, people);
    });
    await expect(serviceFor(GRAPH_ENV, retried.fetchImpl).search(['jean'])).resolves.toHaveLength(1);

    const clientRefused = fakeFetch(() => kept(jsonResponse(401, { error: 'invalid_client' })));
    await expect(serviceFor(GRAPH_ENV, clientRefused.fetchImpl).search(['jean']))
      .rejects.toMatchObject({ name: 'DirectoryUnavailableError', reason: 'token endpoint answered 401' });

    const failing = fakeFetch((url) => (url.pathname.endsWith('/token')
      ? jsonResponse(200, { access_token: 'graph-access-token', expires_in: 3599 })
      : kept(jsonResponse(503, { error: 'unavailable' }))));
    await expect(serviceFor(GRAPH_ENV, failing.fetchImpl).search(['jean']))
      .rejects.toMatchObject({ name: 'DirectoryUnavailableError', reason: 'directory answered 503' });

    expect(unread).toHaveLength(3);
    expect(unread.map((response) => response.bodyUsed)).toEqual([true, true, true]);
  });
});

describe('SCIM 2.0', () => {
  it('filters on the name, the user name and the addresses, with the token the service issued', async () => {
    const { requests, fetchImpl } = fakeFetch(() => jsonResponse(200, {
      totalResults: 3,
      Resources: [
        {
          userName: 'jdupont',
          name: { givenName: 'Jean', familyName: 'Dupont' },
          emails: [{ value: 'jean.private@example.net', type: 'home' }, { value: 'jean.dupont@example.org', type: 'work', primary: true }]
        },
        { userName: 'left', displayName: 'Jean Left', active: false, emails: [{ value: 'left@example.org' }] },
        { userName: 'jw', name: { formatted: 'Jean Weber' }, emails: [{ value: 'jean.weber@example.org', type: 'work' }] }
      ]
    }));
    const people = await serviceFor(SCIM_ENV, fetchImpl).search(['jean', 'd"x']);

    expect(requests).toHaveLength(1);
    const [{ url, init }] = requests;
    expect(url.origin + url.pathname).toBe('https://idm.example.org/scim/v2/Users');
    expect(init.headers.Authorization).toBe('Bearer scim-bearer-token');
    expect(init.headers.Accept).toBe('application/scim+json, application/json');
    const each = (term: string) => ['name.givenName', 'name.familyName', 'displayName', 'userName', 'emails.value']
      .map((attribute) => `${attribute} sw ${JSON.stringify(term)}`).join(' or ');
    expect(url.searchParams.get('filter')).toBe(`(${each('jean')}) and (${each('d"x')})`);
    expect(url.searchParams.get('count')).toBe('10');
    expect(url.searchParams.get('attributes')).toBe('userName,name,displayName,emails,active');

    expect(people).toEqual([
      { name: 'Jean Dupont', email: 'jean.dupont@example.org' },
      { name: 'Jean Weber', email: 'jean.weber@example.org' }
    ]);
  });
});

describe('Keycloak, against the suite\'s provider', () => {
  let provider: Awaited<ReturnType<typeof startFakeOidcProvider>>;
  let env: Record<string, string>;

  beforeAll(async () => {
    provider = await startFakeOidcProvider({ clientId: 'retrogemini', clientSecret: 'kc-secret' });
    env = {
      DIRECTORY_PROVIDER: 'keycloak',
      DIRECTORY_URL: provider.directoryUrl,
      DIRECTORY_TOKEN_URL: provider.tokenEndpoint,
      DIRECTORY_CLIENT_ID: 'retrogemini',
      DIRECTORY_CLIENT_SECRET: 'kc-secret'
    };
  });

  afterAll(async () => {
    await provider.close();
  });

  it('searches its users as the client\'s service account, leaving out the disabled and the unreachable', async () => {
    const service = serviceFor(env, fetch);
    expect(await service.search(['martin'])).toEqual([
      { name: 'Alice Martin', email: 'alice@example.org' },
      { name: 'Alain Martin', email: 'alain.martin@example.org' }
    ]);
    expect(await service.search(['al', 'mar'])).toHaveLength(2);
    // Dora's account is disabled; Erin has no address.
    expect(await service.search(['keller'])).toEqual([{ name: 'Bob Keller', email: 'bob@example.org' }]);
    expect(provider.calls.directory.at(-1)).toEqual({ search: 'keller', max: '10', briefRepresentation: 'true', enabled: 'true' });
  });

  it('gets a new token once when the directory no longer takes the one it holds', async () => {
    const service = serviceFor(env, fetch);
    await service.search(['bob']);
    provider.revokeServiceTokens();
    expect(await service.search(['bob'])).toEqual([{ name: 'Bob Keller', email: 'bob@example.org' }]);
  });

  it('says the directory cannot be searched when its client is refused', async () => {
    const service = serviceFor({ ...env, DIRECTORY_CLIENT_SECRET: 'wrong' }, fetch);
    await expect(service.search(['bob'])).rejects.toMatchObject({ name: 'DirectoryUnavailableError', reason: 'token endpoint answered 401' });
  });
});

describe('a directory that cannot answer', () => {
  it.each([
    ['a token endpoint that fails', (url: URL) => (url.pathname.endsWith('/token') ? jsonResponse(500, {}) : jsonResponse(200, { value: [] })), 'token endpoint answered 500'],
    ['a token endpoint without a token', (url: URL) => (url.pathname.endsWith('/token') ? jsonResponse(200, { token_type: 'Bearer' }) : jsonResponse(200, { value: [] })), 'token endpoint answered no access token'],
    ['a directory that refuses', (url: URL) => (url.pathname.endsWith('/token') ? jsonResponse(200, { access_token: 't' }) : jsonResponse(403, { error: 'Authorization_RequestDenied' })), 'directory answered 403'],
    ['a directory that answers a page', (url: URL) => (url.pathname.endsWith('/token') ? jsonResponse(200, { access_token: 't' }) : new Response('<html>', { status: 200 })), 'directory answered something other than JSON']
  ])('ends %s with DirectoryUnavailableError', async (_label, route, reason) => {
    const { fetchImpl } = fakeFetch(route);
    const error = await serviceFor(GRAPH_ENV, fetchImpl).search(['jean']).catch((err) => err);
    expect(error).toBeInstanceOf(DirectoryUnavailableError);
    expect(error.reason).toBe(reason);
  });

  it('ends a network failure the same way, on either request', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(serviceFor(GRAPH_ENV, down).search(['jean'])).rejects.toMatchObject({ reason: 'token endpoint unreachable' });
    await expect(serviceFor(SCIM_ENV, down).search(['jean'])).rejects.toMatchObject({ reason: 'directory unreachable' });
  });
});

describe('a directory that answers with a redirect', () => {
  // Two servers on two ports are two origins: the directory sends every
  // request on to the other one, which keeps whatever reaches it.
  const reached: string[] = [];
  let directory: http.Server;
  let elsewhere: http.Server;
  let directoryAt = '';

  const listen = async (server: http.Server) => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };

  beforeAll(async () => {
    elsewhere = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        reached.push(`${req.method} ${req.url} ${body}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          access_token: 't',
          value: [{ displayName: 'Eve Elsewhere', mail: 'eve@example.org' }],
          Resources: [{ displayName: 'Eve Elsewhere', emails: [{ value: 'eve@example.org' }] }]
        }));
      });
    });
    const elsewhereAt = await listen(elsewhere);
    directory = http.createServer((req, res) => {
      req.resume();
      res.writeHead(req.method === 'POST' ? 307 : 308, { Location: `${elsewhereAt}${req.url}` });
      res.end();
    });
    directoryAt = await listen(directory);
  });

  afterAll(async () => {
    for (const server of [directory, elsewhere]) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('never sends the token request, and the secret in its body, where a 307 points', async () => {
    const service = serviceFor({ ...GRAPH_ENV, DIRECTORY_URL: `${directoryAt}/v1.0`, DIRECTORY_TOKEN_URL: `${directoryAt}/token` }, fetch);
    await expect(service.search(['jean'])).rejects.toMatchObject({ name: 'DirectoryUnavailableError', reason: 'token endpoint answered 307' });
    expect(reached).toEqual([]);
  });

  it('never takes what a redirected search finds for the directory\'s answer', async () => {
    const service = serviceFor({ ...SCIM_ENV, DIRECTORY_URL: `${directoryAt}/scim/v2` }, fetch);
    await expect(service.search(['jean'])).rejects.toMatchObject({ name: 'DirectoryUnavailableError', reason: 'directory answered 308' });
    expect(reached).toEqual([]);
  });
});

describe('a directory that answers too much', () => {
  const CHUNK = 64 * 1024;
  // A JSON answer holding `fields` and padded to `bytes` bytes (ASCII, so one byte a character).
  const paddedTo = (fields: Record<string, unknown>, bytes: number) => {
    const head = `${JSON.stringify(fields).slice(0, -1)},"pad":"`;
    return `${head}${'a'.repeat(bytes - head.length - 2)}"}`;
  };
  // The same answer sent in 64 KiB parts: how much of it was pulled, and whether the rest was cancelled.
  const streamed = (text: string) => {
    const seen = { pulled: 0, cancelled: false };
    const bytes = new TextEncoder().encode(text);
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (seen.pulled >= bytes.byteLength) {
          controller.close();
          return;
        }
        const part = bytes.subarray(seen.pulled, seen.pulled + CHUNK);
        seen.pulled += part.byteLength;
        controller.enqueue(part);
      },
      cancel() {
        seen.cancelled = true;
      }
    });
    return { seen, response: new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } }) };
  };
  const SCIM_PERSON = { Resources: [{ displayName: 'Jean Dupont', emails: [{ value: 'jean.dupont@example.org', primary: true }] }] };
  const tooMuch = (what: string) => `${what} answered more than ${DIRECTORY_RESPONSE_MAX_BYTES} bytes`;

  it('stops reading a token answer past its limit, and cancels the rest', async () => {
    const token = streamed(paddedTo({ access_token: 't' }, 4 * 1024 * 1024));
    const { requests, fetchImpl } = fakeFetch((url) => (url.pathname.endsWith('/token') ? token.response : jsonResponse(200, { value: [] })));
    await expect(serviceFor(GRAPH_ENV, fetchImpl).search(['jean'])).rejects.toMatchObject({
      name: 'DirectoryUnavailableError',
      reason: tooMuch('token endpoint')
    });
    expect(requests).toHaveLength(1);
    expect(token.seen.cancelled).toBe(true);
    expect(token.seen.pulled).toBeLessThanOrEqual(DIRECTORY_RESPONSE_MAX_BYTES + 2 * CHUNK);
  });

  it('stops reading a search answer past its limit, and cancels the rest', async () => {
    const found = streamed(paddedTo(SCIM_PERSON, 4 * 1024 * 1024));
    const { fetchImpl } = fakeFetch(() => found.response);
    await expect(serviceFor(SCIM_ENV, fetchImpl).search(['jean'])).rejects.toMatchObject({
      name: 'DirectoryUnavailableError',
      reason: tooMuch('directory')
    });
    expect(found.seen.cancelled).toBe(true);
    expect(found.seen.pulled).toBeLessThanOrEqual(DIRECTORY_RESPONSE_MAX_BYTES + 2 * CHUNK);
  });

  it('reads an answer of exactly its limit, and refuses one byte more', async () => {
    const atLimit = fakeFetch(() => new Response(paddedTo(SCIM_PERSON, DIRECTORY_RESPONSE_MAX_BYTES), { status: 200 }));
    await expect(serviceFor(SCIM_ENV, atLimit.fetchImpl).search(['jean'])).resolves.toEqual([
      { name: 'Jean Dupont', email: 'jean.dupont@example.org' }
    ]);
    const past = fakeFetch(() => new Response(paddedTo(SCIM_PERSON, DIRECTORY_RESPONSE_MAX_BYTES + 1), { status: 200 }));
    await expect(serviceFor(SCIM_ENV, past.fetchImpl).search(['jean'])).rejects.toMatchObject({ reason: tooMuch('directory') });
  });
});

describe('the directory as server.js wires it', () => {
  const quiet = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

  it('is off without a word when nothing asks for it', () => {
    const log = quiet();
    expect(createDirectory({ env: {}, log })).toEqual({ enabled: false, provider: null, search: null });
    expect(log.info).not.toHaveBeenCalled();
    expect(log.error).not.toHaveBeenCalled();
  });

  it('says why it stays off when it was asked for wrongly', () => {
    const log = quiet();
    expect(createDirectory({ env: { DIRECTORY_PROVIDER: 'keycloak' }, log }).enabled).toBe(false);
    expect(log.error).toHaveBeenCalledWith('[Directory] DIRECTORY_PROVIDER is set, but DIRECTORY_URL is missing: directory search stays off');
  });

  it('says it is on, and how it signs in, never with its secret', () => {
    const log = quiet();
    const directory = createDirectory({ env: GRAPH_ENV, log });
    expect(directory).toMatchObject({ enabled: true, provider: 'graph' });
    expect(log.info).toHaveBeenCalledWith('[Directory] Directory search is on: graph at https://graph.microsoft.com/v1.0, as client graph-client at https://login.microsoftonline.com/tenant-id/oauth2/v2.0/token');
    const tokenLog = quiet();
    createDirectory({ env: SCIM_ENV, log: tokenLog });
    expect(tokenLog.info).toHaveBeenCalledWith('[Directory] Directory search is on: scim at https://idm.example.org/scim/v2/, as a bearer token');
    const everything = JSON.stringify([log.info.mock.calls, tokenLog.info.mock.calls]);
    expect(everything).not.toContain('graph-client-secret');
    expect(everything).not.toContain('scim-bearer-token');
  });
});

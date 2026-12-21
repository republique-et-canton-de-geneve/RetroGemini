import express from 'express';
import type { AddressInfo } from 'net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSessionSummaryRoutes, SESSION_SUMMARY_MAX_RECIPIENTS } from '../server/routes/sessionSummaryRoutes.js';
import { SECURITY_ACTIONS } from '../server/services/securityEvents.js';

/**
 * The summary e-mail routes (docs/agents/export-share.md, docs/agents/api.md).
 *
 * What is at stake is a mail relay: a route that sends mail through the
 * organisation's SMTP identity. So the request names a session and members by
 * id and nothing else reaches the mail: the server reads the session, builds
 * the summary and mails the roster's own addresses. Only the facilitator of the
 * session, or the team's facilitator, may send it.
 */

const PASSWORD = 'correct-horse';

const closedRetro = () => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 42',
  date: '20/12/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  participants: [{ id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }],
  columns: [{ id: 'c1', title: 'Went well' }],
  settings: { isAnonymous: true, revealRoti: false },
  tickets: [{ id: 't1', colId: 'c1', text: 'Secret card by Bob', authorId: 'bob', groupId: null, votes: ['ada'] }],
  groups: [],
  actions: [{ id: 'a1', text: 'Upgrade the runners', assigneeId: 'ada', done: false, type: 'new', linkedTicketId: 't1' }],
  happiness: {},
  roti: {},
  _rev: 3
});

const healthCheck = () => ({
  id: 'hc-1',
  teamId: 'team-1',
  name: 'Q4 health',
  date: '01/12/2026',
  status: 'IN_PROGRESS',
  phase: 'REVIEW',
  templateName: 'Team health',
  dimensions: [{ id: 'd1', name: 'Ownership' }],
  participants: [{ id: 'ada', name: 'Ada' }],
  settings: { isAnonymous: false },
  ratings: { ada: { d1: { rating: 4 } } },
  actions: [],
  roti: {}
});

const buildTeam = () => ({
  id: 'team-1',
  name: 'Platform',
  members: [
    { id: 'ada', name: 'Ada', role: 'facilitator', email: 'ada@example.org' },
    { id: 'bob', name: 'Bob', role: 'participant', email: ' <bob@example.org> ' },
    { id: 'cy', name: 'Cy', role: 'participant', email: 'not an address' },
    { id: 'dee', name: 'Dee', role: 'participant' },
    { id: 'eve', name: 'Eve', role: 'participant', email: 'ADA@example.org' }
  ],
  archivedMembers: [{ id: 'old', name: 'Olga', role: 'participant', email: 'olga@example.org' }],
  retrospectives: [closedRetro(), { ...closedRetro(), id: 'retro-live', status: 'IN_PROGRESS', phase: 'DISCUSS' }],
  healthChecks: [healthCheck()]
});

type Harness = {
  baseUrl: string;
  close: () => Promise<void>;
  sendMail: ReturnType<typeof vi.fn>;
  record: ReturnType<typeof vi.fn>;
  authenticateTeam: ReturnType<typeof vi.fn>;
  loadSessionState: ReturnType<typeof vi.fn>;
  mailerService: { smtpEnabled: boolean; mailer: { sendMail: ReturnType<typeof vi.fn> } | null };
  /** Connections the server has seen closed, a caller's hang-up included. */
  closedConnections: () => number;
};

let team = buildTeam();

const start = async (options: { sendLimiterMax?: number; withLoad?: boolean } = {}): Promise<Harness> => {
  const app = express();
  app.use(express.json());
  const sendMail = vi.fn(async () => ({}));
  const record = vi.fn(async () => undefined);
  const loadSessionState = vi.fn(async () => null);
  const mailerService = { smtpEnabled: true, mailer: { sendMail } } as Harness['mailerService'];
  const authenticateTeam = vi.fn(async (teamId: string, password?: string, sessionToken?: string, opts?: { needsTeam?: boolean }) => {
    if (teamId !== 'team-1') return { team: null, error: 'team_not_found' };
    if (sessionToken === 'token-1') return { team: opts?.needsTeam === false ? null : team, error: null, via: 'session-token' };
    if (password === PASSWORD) return { team, error: null, via: 'team-password' };
    return { team: null, error: 'invalid_password' };
  });
  registerSessionSummaryRoutes({
    app,
    dataStore: options.withLoad === false ? {} : { loadSessionState },
    authenticateTeam,
    mailerService,
    securityEvents: { record },
    sendLimiterMax: options.sendLimiterMax
  });
  const server = app.listen(0, '127.0.0.1');
  let closedConnections = 0;
  server.on('connection', (socket) => socket.once('close', () => { closedConnections += 1; }));
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    sendMail,
    record,
    authenticateTeam,
    loadSessionState,
    mailerService,
    closedConnections: () => closedConnections
  };
};

let harness: Harness;
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  team = buildTeam();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  harness = await start();
});

afterEach(async () => {
  await harness.close();
  consoleError.mockRestore();
});

const post = (path: string, body: unknown, base = harness.baseUrl, signal?: AbortSignal) =>
  fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });

const send = (overrides: Record<string, unknown> = {}, base?: string, signal?: AbortSignal) =>
  post('/api/team/team-1/session-summary/email', {
    sessionToken: 'token-1',
    sessionType: 'retrospective',
    sessionId: 'retro-1',
    memberId: 'ada',
    recipientIds: ['ada', 'bob'],
    language: 'en',
    ...overrides
  }, base, signal);

describe('whether the summary e-mail is offered', () => {
  it('answers whether SMTP is configured, behind the team credential, never cached', async () => {
    const response = await post('/api/team/team-1/session-summary/status', { sessionToken: 'token-1' });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ email: true });
    expect(harness.authenticateTeam).toHaveBeenCalledWith('team-1', undefined, 'token-1', { needsTeam: false });

    harness.mailerService.smtpEnabled = false;
    expect(await (await post('/api/team/team-1/session-summary/status', { password: PASSWORD })).json()).toEqual({ email: false });
  });

  it('tells an anonymous caller nothing', async () => {
    expect((await post('/api/team/team-1/session-summary/status', {})).status).toBe(401);
    expect((await post('/api/team/team-1/session-summary/status', { password: 'wrong' })).status).toBe(401);
    expect((await post('/api/team/team-9/session-summary/status', { sessionToken: 'token-1' })).status).toBe(401);
  });

  it('answers a failure as one, without throwing', async () => {
    harness.authenticateTeam.mockRejectedValueOnce(new Error('store down'));
    expect((await post('/api/team/team-1/session-summary/status', { sessionToken: 'token-1' })).status).toBe(500);
  });
});

describe('sending the summary of a session', () => {
  it('mails the summary the server builds to each member picked, at the roster address, one mail each', async () => {
    const response = await send();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sent: 2, failed: 0, skipped: 0 });
    expect(harness.sendMail).toHaveBeenCalledTimes(2);
    const mails = harness.sendMail.mock.calls.map(([mail]) => mail);
    expect(mails.map((mail) => mail.to).sort()).toEqual(['ada@example.org', 'bob@example.org']);
    for (const mail of mails) {
      expect(mail.subject).toBe('Summary of the retrospective "Sprint 42" (Platform)');
      expect(mail.text).toContain('Ada shares the summary of the retrospective "Sprint 42" of the team Platform.');
      expect(mail.text).toContain('Upgrade the runners');
      expect(mail.html).toContain('<h1>Sprint 42</h1>');
    }
  });

  it('writes nothing of the request into the mail but the language', async () => {
    await send({
      recipientIds: ['bob'],
      language: 'fr',
      subject: 'Injected subject',
      html: '<a href="https://evil.example">click</a>',
      text: 'Injected text',
      to: 'victim@evil.example'
    });
    const [[mail]] = harness.sendMail.mock.calls;
    expect(mail.to).toBe('bob@example.org');
    expect(mail.subject).toBe('Synthèse de la rétrospective «\u00a0Sprint 42\u00a0» (Platform)');
    expect(JSON.stringify(mail)).not.toMatch(/Injected|evil\.example/);
  });

  it('never names the author of a card in an anonymous session', async () => {
    await send({ recipientIds: ['ada'] });
    const [[mail]] = harness.sendMail.mock.calls;
    expect(mail.text).toContain('2 (anonymous session)');
    expect(mail.text).toContain('Secret card by Bob');
    expect(mail.text).not.toMatch(/Participants: 2 \(Ada/);
  });

  it('mails only active members with a valid address, each address once, and says how many it skipped', async () => {
    const response = await send({ recipientIds: ['ada', 'bob', 'cy', 'dee', 'eve', 'old', 'stranger', 'ada'] });
    expect(await response.json()).toEqual({ sent: 2, failed: 0, skipped: 5 });
    expect(harness.sendMail.mock.calls.map(([mail]) => mail.to).sort()).toEqual(['ada@example.org', 'bob@example.org']);
  });

  it('refuses a request that names nobody it can mail', async () => {
    const response = await send({ recipientIds: ['cy', 'dee', 'old'] });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'no_recipients' });
    expect(harness.sendMail).not.toHaveBeenCalled();
  });

  it('sends the summary of a health check from its Review step', async () => {
    const response = await send({ sessionType: 'healthcheck', sessionId: 'hc-1', recipientIds: ['ada'] });
    expect(response.status).toBe(200);
    const [[mail]] = harness.sendMail.mock.calls;
    expect(mail.subject).toBe('Summary of the health check "Q4 health" (Platform)');
    expect(mail.text).toContain('Ownership');
  });

  it('reads the live session when it is ahead of the team record', async () => {
    harness.loadSessionState.mockResolvedValueOnce({ ...closedRetro(), _rev: 9, actions: [{ id: 'a9', text: 'Fresh action', assigneeId: null, done: false, type: 'new' }] });
    await send({ recipientIds: ['ada'] });
    expect(harness.loadSessionState).toHaveBeenCalledWith('retro-1');
    expect(harness.sendMail.mock.calls[0][0].text).toContain('Fresh action');
  });

  it('ignores a live row of another team, an older one, and a store that cannot read it', async () => {
    harness.loadSessionState.mockResolvedValueOnce({ ...closedRetro(), teamId: 'team-2', _rev: 99, name: 'Other team' });
    await send({ recipientIds: ['ada'] });
    harness.loadSessionState.mockResolvedValueOnce({ ...closedRetro(), _rev: 1, name: 'Older' });
    await send({ recipientIds: ['ada'] });
    harness.loadSessionState.mockRejectedValueOnce(new Error('store down'));
    await send({ recipientIds: ['ada'] });
    expect(harness.sendMail.mock.calls.map(([mail]) => mail.subject)).toEqual(Array(3).fill('Summary of the retrospective "Sprint 42" (Platform)'));
  });

  it('works on a store with no live rows', async () => {
    const other = await start({ withLoad: false });
    try {
      expect((await send({ recipientIds: ['ada'] }, other.baseUrl)).status).toBe(200);
    } finally {
      await other.close();
    }
  });

  it('records who sent what, without any address', async () => {
    await send();
    expect(harness.record).toHaveBeenCalledTimes(1);
    const [[, event]] = harness.record.mock.calls;
    expect(event).toEqual({
      action: SECURITY_ACTIONS.TEAM_SESSION_SUMMARY_EMAIL,
      actor: 'team:team-1',
      outcome: 'success',
      target: 'team-1',
      detail: { sessionType: 'retrospective', sessionId: 'retro-1', sent: 2, failed: 0, credential: 'session-token' }
    });
    expect(JSON.stringify(harness.record.mock.calls.map(([, recorded]) => recorded))).not.toContain('@');
  });

  it('answers a failed send as one, and records it', async () => {
    harness.sendMail.mockRejectedValueOnce(new Error('smtp down')).mockResolvedValueOnce({});
    expect(await (await send()).json()).toEqual({ sent: 1, failed: 1, skipped: 0 });
    harness.sendMail.mockRejectedValue(new Error('smtp down'));
    const response = await send();
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'send_failed', sent: 0, failed: 2, skipped: 0 });
    expect(harness.record.mock.calls[1][1]).toMatchObject({ outcome: 'failure' });
  });

  it('still answers when the audit write fails', async () => {
    harness.record.mockRejectedValueOnce(new Error('audit down'));
    expect((await send()).status).toBe(200);
  });
});

describe('who may send it', () => {
  it('is the team facilitator, by password or token', async () => {
    expect((await send({ sessionToken: undefined, password: PASSWORD })).status).toBe(200);
    expect(harness.record.mock.calls[0][1].detail.credential).toBe('team-password');
  });

  it('is the member the session names as its facilitator', async () => {
    team.retrospectives[0] = { ...closedRetro(), facilitatorId: 'bob' } as never;
    expect((await send({ memberId: 'bob' })).status).toBe(200);
    // The team facilitator may still choose who facilitates it, and send it.
    expect((await send({ memberId: 'ada' })).status).toBe(200);
  });

  it('is never a participant, a former member or someone off the roster', async () => {
    for (const memberId of ['bob', 'old', 'stranger']) {
      const response = await send({ memberId });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'facilitator_only' });
    }
    expect(harness.sendMail).not.toHaveBeenCalled();
    expect(harness.record).not.toHaveBeenCalled();
  });

  it('tells an anonymous caller nothing, before anything else', async () => {
    harness.mailerService.smtpEnabled = false;
    for (const body of [{ sessionToken: undefined }, { sessionToken: 'forged' }, { sessionToken: undefined, password: 'wrong' }]) {
      const response = await send(body);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'unauthenticated' });
    }
    expect((await send({}, undefined)).status).toBe(501);
  });
});

describe('what it refuses', () => {
  it.each([
    ['an unknown session type', { sessionType: 'board' }],
    ['a prototype key as the type', { sessionType: 'constructor' }],
    ['no session id', { sessionId: '' }],
    ['a session id too long', { sessionId: 'x'.repeat(129) }],
    ['no sender', { memberId: undefined }],
    ['recipients that are not a list', { recipientIds: 'ada' }],
    ['no recipient', { recipientIds: [] }],
    ['a recipient that is not an id', { recipientIds: ['ada', 42] }],
    ['too many recipients', { recipientIds: Array.from({ length: SESSION_SUMMARY_MAX_RECIPIENTS + 1 }, (_, index) => `m${index}`) }]
  ])('%s', async (_label, overrides) => {
    const response = await send(overrides);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid_request' });
  });

  it('a server without SMTP', async () => {
    harness.mailerService.mailer = null;
    const response = await send();
    expect(response.status).toBe(501);
    expect(await response.json()).toEqual({ error: 'email_not_configured' });
  });

  it('a session the team does not have, or one listed under the other type', async () => {
    expect((await send({ sessionId: 'nope' })).status).toBe(404);
    expect((await send({ sessionType: 'healthcheck', sessionId: 'retro-1' })).status).toBe(404);
    team.healthChecks = undefined as never;
    expect((await send({ sessionType: 'healthcheck', sessionId: 'hc-1' })).status).toBe(404);
  });

  it('a session before its Review step', async () => {
    const response = await send({ sessionId: 'retro-live' });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'summary_not_ready' });
  });

  it('an unexpected failure, answered once', async () => {
    harness.authenticateTeam.mockRejectedValueOnce(new Error('store down'));
    const response = await send();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'summary_failed' });
  });
});

describe('its limits', () => {
  it('spends the team budget on summaries sent only, never on refused requests', async () => {
    const limited = await start({ sendLimiterMax: 2 });
    try {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        expect((await send({ sessionToken: 'forged' }, limited.baseUrl)).status).toBe(401);
        expect((await send({ memberId: 'bob' }, limited.baseUrl)).status).toBe(403);
      }
      expect((await send({}, limited.baseUrl)).status).toBe(200);
      expect((await send({}, limited.baseUrl)).status).toBe(200);
      const refused = await send({}, limited.baseUrl);
      expect(refused.status).toBe(429);
      expect(await refused.json()).toEqual({ error: 'too_many_summaries', retryAfter: '1 hour' });
    } finally {
      await limited.close();
    }
  });

  // express-rate-limit's `skipFailedRequests` gave the unit back whenever the
  // connection closed before the answer, though the mails still went: a caller
  // hanging up on each request mailed the roster without limit.
  it('charges a summary whose caller hangs up before the answer, since its mails still go', async () => {
    const limited = await start({ sendLimiterMax: 1 });
    try {
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => { release = resolve; });
      limited.sendMail.mockImplementation(async () => { await held; return {}; });
      const caller = new AbortController();
      const hungUp = send({}, limited.baseUrl, caller.signal).catch(() => undefined);
      await vi.waitFor(() => expect(limited.sendMail).toHaveBeenCalled());
      caller.abort();
      await hungUp;
      // The server has seen the hang-up before the mails go out.
      await vi.waitFor(() => expect(limited.closedConnections()).toBeGreaterThan(0));
      release();
      await vi.waitFor(() => expect(limited.record).toHaveBeenCalledTimes(1));
      expect(limited.sendMail).toHaveBeenCalledTimes(2);

      const next = await send({}, limited.baseUrl);
      expect(next.status).toBe(429);
      expect(await next.json()).toEqual({ error: 'too_many_summaries', retryAfter: '1 hour' });
      expect(Number(next.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(limited.sendMail).toHaveBeenCalledTimes(2);
    } finally {
      await limited.close();
    }
  });

  it('never lets two summaries in flight both take the last unit', async () => {
    const limited = await start({ sendLimiterMax: 1 });
    try {
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => { release = resolve; });
      limited.sendMail.mockImplementation(async () => { await held; return {}; });
      const first = send({}, limited.baseUrl);
      await vi.waitFor(() => expect(limited.sendMail).toHaveBeenCalled());
      const second = await send({}, limited.baseUrl);
      release();
      expect(second.status).toBe(429);
      expect((await first).status).toBe(200);
    } finally {
      await limited.close();
    }
  });

  it('gives the unit back when every mail fails, and tells an anonymous caller nothing of the budget', async () => {
    const limited = await start({ sendLimiterMax: 1 });
    try {
      limited.sendMail.mockRejectedValue(new Error('smtp down'));
      expect((await send({}, limited.baseUrl)).status).toBe(502);
      limited.sendMail.mockResolvedValue({});
      expect((await send({}, limited.baseUrl)).status).toBe(200);
      expect((await send({ sessionToken: 'forged' }, limited.baseUrl)).status).toBe(401);
      expect((await send({}, limited.baseUrl)).status).toBe(429);
    } finally {
      await limited.close();
    }
  });

  it('meters rejected credentials per address', async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      expect((await send({ sessionToken: 'forged' })).status).toBe(401);
    }
    expect((await send()).status).toBe(429);
  });
});

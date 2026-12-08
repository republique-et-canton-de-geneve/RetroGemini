// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createServer, Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { io as ioClient, Socket } from 'socket.io-client';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createDataStore } from '../server/services/dataStore.js';
import { createBoundedCache } from '../server/services/boundedCache.js';
import { registerSocketHandlers } from '../server/services/socketHandlers.js';
import { createLiveSessionPatch } from '../server/services/liveSessionRename.js';
import { createProposalReviews } from '../server/services/proposalReviews.js';
import { actionTextKey } from '../utils/actionCheck.js';
import { createTestTokenService } from './helpers/socketAuth';

// `update-session` and the AI's check of each action (49.0). Only the server
// writes an action's `aiReview`: on every write, the facilitator's included,
// the stored check is kept and any other one dropped, before the save and so in
// degraded mode too, and the sender is sent the saved state before its ack (as
// for a restored facilitator-only field). An action a write makes due is
// claimed in that write, and checked after its answer through the live-session
// patch, with an AI double here. The pure rules are pinned in
// `__tests__/proposalReviews.test.ts`; this file pins the wiring, on the real
// SQLite store.

const tokenService = createTestTokenService();
const teamToken = tokenService.createSessionToken('teamA', null);

const PG_ENV_KEYS = [
  'DATABASE_URL',
  'POSTGRES_HOST',
  'POSTGRESQL_SERVICE_HOST',
  'POSTGRES_USER',
  'POSTGRESQL_USER',
  'POSTGRES_PASSWORD',
  'POSTGRESQL_PASSWORD',
  'POSTGRES_DB',
  'POSTGRESQL_DATABASE',
  'DATA_STORE_PATH'
];

type SessionBlob = Record<string, any>;

const AT = '2026-12-07T10:00:00.000Z';
const done = (text: string, verdict = 'concrete', reason = 'Clear.') =>
  ({ state: 'done', key: actionTextKey(text), at: AT, verdict, reason });

const once = <T = unknown>(socket: Socket, event: string, timeout = 3000): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for "${event}"`)), timeout);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));

const proposal = (id: string, text: string, extra: SessionBlob = {}): SessionBlob =>
  ({ id, text, assigneeId: null, done: false, type: 'proposal', proposalVotes: {}, linkedTicketId: 't1', ...extra });

const baseSession = (id: string): SessionBlob => ({
  id,
  teamId: 'teamA',
  name: 'Sprint 12 Retro',
  date: '2026-07-01',
  status: 'IN_PROGRESS',
  phase: 'DISCUSS',
  columns: [{ id: 'c1', title: 'Went well', color: 'bg-emerald-100' }],
  settings: { isAnonymous: false, maxVotes: 3, timerSeconds: 300, timerRunning: false, timerInitial: 300 },
  participants: [{ id: 'fac1', name: 'Fiona' }, { id: 'par1', name: 'Paul' }],
  tickets: [{ id: 't1', colId: 'c1', text: 'Reviews take days', authorId: 'par1', groupId: null, votes: ['par1'] }],
  groups: [],
  actions: [],
  _rev: 0
});

const withActions = (blob: SessionBlob, actions: SessionBlob[]): SessionBlob => ({ ...structuredClone(blob), actions });

describe('update-session: the AI check of each action is the server\'s (integration)', () => {
  let dataStore: ReturnType<typeof createDataStore>;
  let httpServer: HttpServer;
  let io: Server;
  let port: number;
  let dir: string;
  let failPersistence = false;
  const savedEnv: Record<string, string | undefined> = {};
  const clients: Socket[] = [];

  // The AI double: off unless a test turns it on (the switch is read on every
  // claim here), and each check answered by the test, in the order asked.
  let aiOn = false;
  type Answer = { verdict: string; reason: string } | null;
  const asked: Array<{ context: SessionBlob; answer: (value: Answer) => void; fail: (err: Error) => void }> = [];
  let autoAnswer: Answer | undefined;
  const aiService = {
    getAiSettings: async () => (aiOn ? { enabled: true, apiUrl: 'http://127.0.0.1:9/v1' } : null),
    checkAction: vi.fn((context: SessionBlob) => new Promise<Answer>((resolve, reject) => {
      if (autoAnswer !== undefined) return resolve(autoAnswer);
      asked.push({ context, answer: resolve, fail: reject });
    }))
  };

  beforeAll(async () => {
    for (const key of PG_ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    dir = mkdtempSync(join(tmpdir(), 'retro-action-checks-'));
    process.env.DATA_STORE_PATH = join(dir, 'data.sqlite');

    dataStore = createDataStore({ rootDir: dir });
    await dataStore.initDatabase();
    await dataStore.saveTeam('teamA', {
      id: 'teamA',
      name: 'Team A',
      passwordHash: 'x',
      members: [
        { id: 'fac1', name: 'Fiona', color: 'bg-indigo-500', role: 'facilitator' },
        { id: 'par1', name: 'Paul', color: 'bg-rose-500', role: 'participant' }
      ],
      customTemplates: [],
      retrospectives: [],
      healthChecks: [],
      globalActions: [],
      teamFeedbacks: []
    });

    const store = {
      ...dataStore,
      saveSessionState: (...args: Parameters<typeof dataStore.saveSessionState>) => {
        if (failPersistence) return Promise.reject(new Error('simulated database outage'));
        return dataStore.saveSessionState(...args);
      }
    };

    httpServer = createServer();
    io = new Server(httpServer, { path: '/socket.io' });
    const sessionCache = createBoundedCache({ max: 100 });
    const proposalReviews = createProposalReviews({
      aiService,
      livePatch: createLiveSessionPatch({ dataStore: store, sessionCache, io }),
      aiSwitchCacheMs: 0,
      log: { warn: () => undefined }
    });
    registerSocketHandlers({ io, dataStore: store, sessionCache, tokenService, proposalReviews });
    await new Promise<void>((res) => httpServer.listen(0, '127.0.0.1', () => res()));
    port = (httpServer.address() as { port: number }).port;
  });

  afterAll(async () => {
    clients.forEach((c) => c.close());
    io.close();
    await new Promise<void>((res) => httpServer.close(() => res()));
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const connect = async (): Promise<Socket> => {
    const socket = ioClient(`http://127.0.0.1:${port}`, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false
    });
    clients.push(socket);
    await once(socket, 'connect');
    return socket;
  };

  // The facilitator creates the session, a participant joins and receives it.
  const setupSession = async (sessionId: string) => {
    const fiona = await connect();
    fiona.emit('join-session', { sessionId, userId: 'fac1', userName: 'Fiona', sessionToken: teamToken });
    await once(fiona, 'member-roster');
    fiona.emit('update-session', baseSession(sessionId));
    await once(fiona, 'session-ack');

    const paul = await connect();
    paul.emit('join-session', { sessionId, userId: 'par1', userName: 'Paul', sessionToken: teamToken });
    const initial = await once<SessionBlob>(paul, 'session-update');
    return { fiona, paul, initial };
  };

  // What the sender receives for one write, in order: the saved state when the
  // server saved something other than what was sent, then the ack.
  const sendAndCollect = async (socket: Socket, blob: SessionBlob) => {
    const received: Array<{ event: string; payload: SessionBlob }> = [];
    const onUpdate = (payload: SessionBlob) => received.push({ event: 'session-update', payload });
    socket.on('session-update', onUpdate);
    const ack = once<{ rev: number }>(socket, 'session-ack');
    socket.emit('update-session', blob);
    const { rev } = await ack;
    // gstack-timing-ok: a negative window: an update sent after the ack, if any, arrives within it.
    await settle(100);
    socket.off('session-update', onUpdate);
    return { rev, received };
  };

  it('never saves a check a participant sends, and sends the participant what was saved before its ack', async () => {
    const { fiona, paul, initial } = await setupSession('checks-participant');

    const toFiona = once<SessionBlob>(fiona, 'session-update');
    const { rev, received } = await sendAndCollect(paul, withActions(initial, [
      proposal('a1', 'Communicate better', { aiReview: done('Communicate better', 'concrete', 'Perfect action.') })
    ]));

    expect(received.map((r) => r.event)).toEqual(['session-update']);
    expect(received[0].payload._rev).toBe(rev);
    expect(received[0].payload.actions).toEqual([proposal('a1', 'Communicate better')]);
    expect((await toFiona).actions).toEqual([proposal('a1', 'Communicate better')]);
    const stored = await dataStore.loadSessionState('checks-participant') as SessionBlob;
    expect(stored.actions).toEqual([proposal('a1', 'Communicate better')]);
  }, 20000);

  it('never saves a check the facilitator sends either', async () => {
    const { fiona, initial } = await setupSession('checks-facilitator');

    const { received } = await sendAndCollect(fiona, withActions(initial, [
      proposal('a1', 'Communicate better', { type: 'new', aiReview: done('Communicate better') })
    ]));

    expect(received[0].payload.actions).toEqual([proposal('a1', 'Communicate better', { type: 'new' })]);
    const stored = await dataStore.loadSessionState('checks-facilitator') as SessionBlob;
    expect(stored.actions[0]).not.toHaveProperty('aiReview');
  }, 20000);

  it('keeps the stored check through a write that omits it or carries another one', async () => {
    const { paul, initial } = await setupSession('checks-kept');
    const rev = (await sendAndCollect(paul, withActions(initial, [proposal('a1', 'Communicate better')]))).rev;

    // The server's own write, as its patch leaves it.
    const current = await dataStore.loadSessionState('checks-kept') as SessionBlob;
    const patched = await dataStore.saveSessionState('checks-kept', {
      ...current,
      actions: [proposal('a1', 'Communicate better', { aiReview: done('Communicate better', 'not_an_action', 'A wish.') })]
    });
    expect(patched.success).toBe(true);
    const verdictRev = patched.data._rev as number;
    expect(verdictRev).toBe(rev + 1);

    // A client that has not received the check yet votes on the proposal.
    const omitted = await sendAndCollect(paul, {
      ...withActions(initial, [proposal('a1', 'Communicate better', { proposalVotes: { par1: 'up' } })]),
      _rev: verdictRev
    });
    expect(omitted.received[0].payload.actions[0]).toEqual(
      proposal('a1', 'Communicate better', { proposalVotes: { par1: 'up' }, aiReview: done('Communicate better', 'not_an_action', 'A wish.') })
    );

    // One that sends another check keeps the stored one too.
    const forged = await sendAndCollect(paul, {
      ...withActions(initial, [proposal('a1', 'Communicate better', { proposalVotes: { par1: 'up' }, aiReview: done('Communicate better') })]),
      _rev: omitted.rev
    });
    expect(forged.received[0].payload.actions[0].aiReview).toEqual(done('Communicate better', 'not_an_action', 'A wish.'));
    const stored = await dataStore.loadSessionState('checks-kept') as SessionBlob;
    expect(stored.actions[0].aiReview).toEqual(done('Communicate better', 'not_an_action', 'A wish.'));
  }, 20000);

  it('saves a write that changes no check as it was sent, and sends the sender its ack alone', async () => {
    const { fiona, paul, initial } = await setupSession('checks-untouched');

    const sent = withActions(initial, [proposal('a1', 'Write the onboarding page')]);
    const toFiona = once<SessionBlob>(fiona, 'session-update');
    const { rev, received } = await sendAndCollect(paul, sent);

    expect(received).toEqual([]);
    const { _rev, _updatedAt, ...saved } = await toFiona;
    const { _rev: _sentRev, _updatedAt: _sentAt, ...asSent } = sent;
    expect(saved).toEqual(asSent);
    expect(_rev).toBe(rev);
  }, 20000);

  it('drops a check a client sends in degraded mode too', async () => {
    const { fiona, paul, initial } = await setupSession('checks-degraded');

    failPersistence = true;
    try {
      const toFiona = once<SessionBlob>(fiona, 'session-update');
      const { received } = await sendAndCollect(paul, withActions(initial, [
        proposal('a1', 'Communicate better', { aiReview: done('Communicate better') })
      ]));
      expect(received[0].payload.actions).toEqual([proposal('a1', 'Communicate better')]);
      expect((await toFiona).actions).toEqual([proposal('a1', 'Communicate better')]);
    } finally {
      failPersistence = false;
    }
  }, 20000);

  // --- The automatic check (T3) --------------------------------------------

  const until = async (condition: () => boolean | Promise<boolean>, timeout = 3000) => {
    const startedAt = Date.now();
    while (!(await condition())) {
      if (Date.now() - startedAt > timeout) throw new Error('condition not met in time');
      await settle(20);
    }
  };
  const waitForAsk = (count: number) => until(() => asked.length >= count);
  const checkOf = (blob: SessionBlob, id = 'a1') => (blob.actions as SessionBlob[]).find((a) => a.id === id)?.aiReview;

  const withAi = async (run: () => Promise<void>) => {
    aiOn = true;
    asked.length = 0;
    autoAnswer = undefined;
    aiService.checkAction.mockClear();
    try {
      await run();
    } finally {
      aiOn = false;
      autoAnswer = undefined;
      for (const pendingAsk of asked.splice(0)) pendingAsk.answer(null);
    }
  };

  it('checks a proposal a participant adds and shows the verdict on every screen, with no gesture', async () => {
    await withAi(async () => {
      const { fiona, paul, initial } = await setupSession('checks-loop');

      const toFiona = once<SessionBlob>(fiona, 'session-update');
      const { rev, received } = await sendAndCollect(paul, withActions(initial, [proposal('a1', 'Communicate better')]));

      // The claim is saved with the proposal, and the sender has it before its ack.
      const claim = { state: 'pending', key: actionTextKey('Communicate better') };
      expect(received[0].payload._rev).toBe(rev);
      expect(checkOf(received[0].payload)).toMatchObject(claim);
      expect(checkOf(await toFiona)).toMatchObject(claim);

      // The AI is asked after the answer, with the topic the server read.
      await waitForAsk(1);
      expect(asked[0].context).toMatchObject({
        sessionKind: 'retrospective',
        topic: { kind: 'card', title: 'Reviews take days', column: 'Went well' },
        action: { id: 'a1', text: 'Communicate better', accepted: false }
      });

      const verdictToFiona = once<SessionBlob>(fiona, 'session-update');
      const verdictToPaul = once<SessionBlob>(paul, 'session-update');
      asked[0].answer({ verdict: 'not_an_action', reason: 'A wish, not a step.' });
      const expected = { state: 'done', key: actionTextKey('Communicate better'), verdict: 'not_an_action', reason: 'A wish, not a step.' };
      expect(checkOf(await verdictToFiona)).toMatchObject(expected);
      expect(checkOf(await verdictToPaul)).toMatchObject(expected);
      const stored = await dataStore.loadSessionState('checks-loop') as SessionBlob;
      expect(checkOf(stored)).toMatchObject(expected);
    });
  }, 20000);

  it('claims a text once when two writes built on the same revision both carry it', async () => {
    await withAi(async () => {
      const { fiona, paul, initial } = await setupSession('checks-once');
      autoAnswer = { verdict: 'concrete', reason: 'Clear.' };

      const both = withActions(initial, [proposal('a1', 'Write the onboarding page')]);
      const refused = new Promise<void>((resolve) => {
        const done = () => resolve();
        fiona.once('session-update-refused', done);
        paul.once('session-update-refused', done);
      });
      fiona.emit('update-session', structuredClone(both));
      paul.emit('update-session', structuredClone(both));
      await refused;

      const stored = async () => checkOf(await dataStore.loadSessionState('checks-once') as SessionBlob);
      await until(async () => (await stored())?.state === 'done');
      expect(await stored()).toMatchObject({ state: 'done', verdict: 'concrete' });
      // gstack-timing-ok: a negative window: a second ask of the same text, if any, starts within it.
      await settle(300);
      expect(aiService.checkAction).toHaveBeenCalledTimes(1);
    });
  }, 20000);

  it('starts no check after a write saved in degraded mode', async () => {
    await withAi(async () => {
      const { paul, initial } = await setupSession('checks-no-run-degraded');
      failPersistence = true;
      try {
        const { received } = await sendAndCollect(paul, withActions(initial, [proposal('a1', 'Communicate better')]));
        expect(checkOf(received[0].payload)).toMatchObject({ state: 'pending' });
        // gstack-timing-ok: a negative window: a check this write started would ask the AI within it.
        await settle(300);
        expect(aiService.checkAction).not.toHaveBeenCalled();
      } finally {
        failPersistence = false;
      }
    });
  }, 20000);

  // A check claimed before a database outage can be answered once the store is
  // back, before any client writes again. The writes the pod accepted during
  // the outage live in its cache alone by then: the verdict must be written on
  // top of them, never on the pre-outage row, or every screen loses them.
  it('keeps what was written during a database outage when a check claimed before it is answered after', async () => {
    await withAi(async () => {
      const { fiona, paul, initial } = await setupSession('checks-outage');
      const claimed = await sendAndCollect(paul, withActions(initial, [proposal('a1', 'Communicate better')]));
      await waitForAsk(1);

      const card = { id: 't2', colId: 'c1', text: 'Pairing helped', authorId: 'par1', groupId: null, votes: [] };
      const duringOutage = { ...structuredClone(claimed.received[0].payload), tickets: [...initial.tickets, card] };
      const toFiona = once<SessionBlob>(fiona, 'session-update');
      failPersistence = true;
      const outage = await sendAndCollect(paul, duringOutage).finally(() => { failPersistence = false; });
      expect((await toFiona).tickets.map((t: SessionBlob) => t.id)).toEqual(['t1', 't2']);

      const verdictToFiona = once<SessionBlob>(fiona, 'session-update');
      asked[0].answer({ verdict: 'concrete', reason: 'Clear.' });
      const after = await verdictToFiona;
      expect(after._rev).toBeGreaterThan(outage.rev);
      expect(after.tickets.map((t: SessionBlob) => t.id)).toEqual(['t1', 't2']);
      expect(checkOf(after)).toMatchObject({ state: 'done', verdict: 'concrete' });
      const stored = await dataStore.loadSessionState('checks-outage') as SessionBlob;
      expect(stored.tickets.map((t: SessionBlob) => t.id)).toEqual(['t1', 't2']);
      expect(checkOf(stored)).toMatchObject({ state: 'done', verdict: 'concrete' });
    });
  }, 20000);

  it('checks a changed text again, and drops the verdict of the old text when it comes late', async () => {
    await withAi(async () => {
      const { fiona, paul, initial } = await setupSession('checks-rewritten');

      const first = await sendAndCollect(paul, withActions(initial, [proposal('a1', 'Communicate better')]));
      await waitForAsk(1);

      // The author rewrites the proposal while its first check runs.
      const rewritten = withActions(first.received[0].payload, [{ ...first.received[0].payload.actions[0], text: 'Share the release calendar every Monday' }]);
      const second = await sendAndCollect(paul, rewritten);
      expect(checkOf(second.received[0].payload)).toMatchObject({ state: 'pending', key: actionTextKey('Share the release calendar every Monday') });
      await waitForAsk(2);

      // The old text's verdict arrives first: it is not written.
      asked[0].answer({ verdict: 'not_an_action', reason: 'A wish.' });
      // gstack-timing-ok: a negative window: the old verdict, if written, is saved within it.
      await settle(300);
      const meanwhile = await dataStore.loadSessionState('checks-rewritten') as SessionBlob;
      expect(checkOf(meanwhile)).toMatchObject({ state: 'pending', key: actionTextKey('Share the release calendar every Monday') });

      const verdict = once<SessionBlob>(fiona, 'session-update');
      asked[1].answer({ verdict: 'concrete', reason: 'A weekly step anyone can check.' });
      expect(checkOf(await verdict)).toMatchObject({
        state: 'done', key: actionTextKey('Share the release calendar every Monday'), verdict: 'concrete'
      });
    });
  }, 20000);

  it("claims nothing while the facilitator's switch is off, and a participant cannot turn it off", async () => {
    await withAi(async () => {
      // The facilitator turns the automatic check off: an action added then is not claimed.
      const off = await setupSession('checks-switch-off');
      const toPaul = once<SessionBlob>(off.paul, 'session-update');
      await sendAndCollect(off.fiona, { ...structuredClone(off.initial), settings: { ...off.initial.settings, aiActionReview: false } });
      const added = await sendAndCollect(off.paul, withActions(await toPaul, [proposal('a1', 'Communicate better')]));
      const stored = await dataStore.loadSessionState('checks-switch-off') as SessionBlob;
      expect(stored.settings.aiActionReview).toBe(false);
      expect(checkOf(stored)).toBeUndefined();
      expect(added.received.length).toBe(0);
      // gstack-timing-ok: a negative window: an action claimed by mistake would ask the AI within it.
      await settle(200);
      expect(aiService.checkAction).not.toHaveBeenCalled();

      // A participant's write that turns it off is put back, and its action claimed.
      const on = await setupSession('checks-switch-forged');
      const forged = await sendAndCollect(on.paul, {
        ...withActions(on.initial, [proposal('a1', 'Communicate better')]),
        settings: { ...on.initial.settings, aiActionReview: false }
      });
      expect(forged.received[0].payload.settings.aiActionReview).toBeUndefined();
      expect(checkOf(forged.received[0].payload)).toMatchObject({ state: 'pending' });
      await waitForAsk(1);
    });
  }, 20000);

  // A session reached Close is finished, but still takes the ROTI follow-up
  // proposals. A write to it compares the actions with the stored state: what
  // it adds is checked, what was left unchecked (here, added while AI was off)
  // is not, so reading an old retro asks the AI nothing.
  it('checks what a write adds to a finished session, never the actions it left unchecked', async () => {
    const { fiona, paul, initial } = await setupSession('checks-finished');
    let toPaul = once<SessionBlob>(paul, 'session-update');
    await sendAndCollect(fiona, withActions(initial, [proposal('a1', 'Communicate better')]));
    let seen = await toPaul;
    toPaul = once<SessionBlob>(paul, 'session-update');
    await sendAndCollect(fiona, { ...structuredClone(seen), status: 'CLOSED', phase: 'CLOSE' });
    seen = await toPaul;

    await withAi(async () => {
      const followUp = proposal('f1', 'Shorten the retro to one hour', { linkedTicketId: '__roti_follow_up__' });
      const { received } = await sendAndCollect(paul, withActions(seen, [...seen.actions, followUp]));
      expect(checkOf(received[0].payload, 'f1')).toMatchObject({ state: 'pending' });
      expect(checkOf(received[0].payload, 'a1')).toBeUndefined();
      await waitForAsk(1);
      // gstack-timing-ok: a negative window: an ask for the action left unchecked would come within it.
      await settle(100);
      expect(asked.map((entry) => entry.context.action.id)).toEqual(['f1']);
    });
  }, 20000);

  it('stores a failure the screens draw nothing for when the AI fails', async () => {
    await withAi(async () => {
      const { fiona, paul, initial } = await setupSession('checks-failed');
      await sendAndCollect(paul, withActions(initial, [proposal('a1', 'Communicate better')]));
      await waitForAsk(1);
      const failure = once<SessionBlob>(fiona, 'session-update');
      asked[0].fail(new Error('AI API error 502'));
      expect(checkOf(await failure)).toMatchObject({ state: 'failed', key: actionTextKey('Communicate better') });
    });
  }, 20000);

  it('is wired in server.js: the check is built with the AI service and the live-session patch', () => {
    // `registerSocketHandlers` defaults it to a no-op, so a forgotten argument
    // would leave every suite green and no action ever checked. A source
    // check: it proves the argument is written, not that it runs.
    const source = readFileSync(join(__dirname, '..', 'server.js'), 'utf8');
    const call = (name: string) => {
      const start = source.indexOf(`${name}({`);
      expect(start, `${name} is not called in server.js`).toBeGreaterThan(-1);
      return source.slice(start, source.indexOf('})', start));
    };
    expect(call('registerSocketHandlers')).toContain('proposalReviews');
    // A saved AI configuration is read again at once on the pod that saved it.
    expect(call('registerSuperAdminRoutes')).toContain('proposalReviews');
    const factory = call('createProposalReviews');
    expect(factory).toContain('aiService');
    expect(factory).toContain('livePatch: liveSessionPatch');
  });
});

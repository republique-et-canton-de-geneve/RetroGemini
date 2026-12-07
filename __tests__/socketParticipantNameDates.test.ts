// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { io as ioClient, Socket } from 'socket.io-client';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createDataStore } from '../server/services/dataStore.js';
import { createBoundedCache } from '../server/services/boundedCache.js';
import { registerSocketHandlers } from '../server/services/socketHandlers.js';
import { createTestTokenService } from './helpers/socketAuth';

// `update-session` and the dates of participants' names (AGENTS.md, *Avatars*,
// "Your own name"). A dated name wins over the roster and the team record on
// every screen, and every client writes the whole participant list, so the
// server keeps a date only when it can vouch for it: the stored session holds
// that entry as it is (the own-name route's patch), or the team record holds
// the same name and date for that member. Anything else is saved with its name
// and without its date — before 48.0's dates, a name the roster and the record
// put right, as they always have. The pure rule is pinned in
// `__tests__/participantNameGuard.test.ts`; this file pins the wiring.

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

// When the own-name route dated Pia's rename in the team record.
const PIA_AT = 1_796_000_000_000;

type SessionBlob = Record<string, unknown>;
type Entry = { id: string; name: string; nameAt?: unknown };

const once = <T = unknown>(socket: Socket, event: string, timeout = 3000): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for "${event}"`)), timeout);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));

const people = (): Entry[] => [
  { id: 'fac1', name: 'Fiona' },
  { id: 'par1', name: 'Paul' },
  { id: 'par2', name: 'Pia' }
];

const baseSession = (id: string, participants: Entry[] = people()): SessionBlob => ({
  id,
  teamId: 'teamA',
  name: 'Sprint 12 Retro',
  date: '2026-07-01',
  status: 'IN_PROGRESS',
  phase: 'BRAINSTORM',
  columns: [{ id: 'c1', title: 'Went well', color: 'bg-emerald-100' }],
  settings: { isAnonymous: false, maxVotes: 3, timerSeconds: 300, timerRunning: false, timerInitial: 300 },
  participants,
  tickets: [],
  groups: [],
  actions: [],
  _rev: 0
});

const entryOf = (blob: SessionBlob, id: string): Entry | undefined =>
  (blob.participants as Entry[]).find((p) => p.id === id);

const withEntry = (blob: SessionBlob, entry: Entry): SessionBlob => ({
  ...structuredClone(blob),
  participants: (blob.participants as Entry[]).map((p) => (p.id === entry.id ? entry : p))
});

const withTicket = (blob: SessionBlob, ticketId: string): SessionBlob => ({
  ...blob,
  tickets: [...(blob.tickets as unknown[]), { id: ticketId, colId: 'c1', text: 'More pairing', authorId: 'par1', groupId: null, votes: [] }]
});

describe('update-session: dated participant names (integration)', () => {
  let dataStore: ReturnType<typeof createDataStore>;
  let httpServer: HttpServer;
  let io: Server;
  let port: number;
  let dir: string;
  let failPersistence = false;
  let failTeamReads = false;
  let teamReads = 0;
  const savedEnv: Record<string, string | undefined> = {};
  const clients: Socket[] = [];

  beforeAll(async () => {
    for (const key of PG_ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    dir = mkdtempSync(join(tmpdir(), 'retro-name-dates-'));
    process.env.DATA_STORE_PATH = join(dir, 'data.sqlite');

    dataStore = createDataStore({ rootDir: dir });
    await dataStore.initDatabase();
    await dataStore.saveTeam('teamA', {
      id: 'teamA',
      name: 'Team A',
      passwordHash: 'x',
      members: [
        { id: 'fac1', name: 'Fiona', color: 'bg-indigo-500', role: 'facilitator' },
        { id: 'par1', name: 'Paul', color: 'bg-rose-500', role: 'participant' },
        { id: 'par2', name: 'Pia', color: 'bg-amber-500', role: 'participant', nameAt: PIA_AT }
      ],
      archivedMembers: [{ id: 'old1', name: 'Olga', color: 'bg-sky-500', role: 'participant', nameAt: PIA_AT - 1 }],
      customTemplates: [],
      retrospectives: [],
      healthChecks: [],
      globalActions: [],
      teamFeedbacks: []
    });

    // The same store, with the team reads counted and both team reads and the
    // session save able to fail (a database outage).
    const store = {
      ...dataStore,
      loadTeamSummary: (...args: Parameters<typeof dataStore.loadTeamSummary>) => {
        teamReads++;
        if (failTeamReads) return Promise.reject(new Error('simulated team read failure'));
        return dataStore.loadTeamSummary(...args);
      },
      loadTeam: (...args: Parameters<typeof dataStore.loadTeam>) => {
        if (failTeamReads) return Promise.reject(new Error('simulated team read failure'));
        return dataStore.loadTeam(...args);
      },
      saveSessionState: (...args: Parameters<typeof dataStore.saveSessionState>) => {
        if (failPersistence) return Promise.reject(new Error('simulated database outage'));
        return dataStore.saveSessionState(...args);
      }
    };

    httpServer = createServer();
    io = new Server(httpServer, { path: '/socket.io' });
    registerSocketHandlers({ io, dataStore: store, sessionCache: createBoundedCache({ max: 100 }), tokenService });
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

  const sendAccepted = async (socket: Socket, session: SessionBlob): Promise<number> => {
    socket.emit('update-session', session);
    const ack = await once<{ rev: number }>(socket, 'session-ack');
    return ack.rev;
  };

  // The facilitator creates the session, a participant joins and receives it.
  const setupSession = async (sessionId: string, participants?: Entry[]) => {
    const fiona = await connect();
    fiona.emit('join-session', { sessionId, userId: 'fac1', userName: 'Fiona', sessionToken: teamToken });
    await once(fiona, 'member-roster');
    await sendAccepted(fiona, baseSession(sessionId, participants));

    const paul = await connect();
    paul.emit('join-session', { sessionId, userId: 'par1', userName: 'Paul', sessionToken: teamToken });
    const initial = await once<SessionBlob>(paul, 'session-update');
    return { fiona, paul, initial };
  };

  it('saves a name dated by a client with a date the team record does not hold, without the date', async () => {
    const { fiona, paul, initial } = await setupSession('names-planted');

    const toFiona = once<SessionBlob>(fiona, 'session-update');
    const toPaul = once<SessionBlob>(paul, 'session-update');
    const ack = once<{ rev: number }>(paul, 'session-ack');
    paul.emit('update-session', withTicket(withEntry(initial, { id: 'par2', name: 'Planted', nameAt: Date.now() }), 't1'));

    // The rest of the write is saved, the name with it; only the date goes.
    // The sender is sent what was saved, so its own copy loses the date too
    // and its next write does not carry it again.
    const saved = await toPaul;
    expect(entryOf(saved, 'par2')).toEqual({ id: 'par2', name: 'Planted' });
    expect(saved.tickets as unknown[]).toHaveLength(1);
    expect((await ack).rev).toBe(saved._rev);
    expect(entryOf(await toFiona, 'par2')).toEqual({ id: 'par2', name: 'Planted' });

    const stored = await dataStore.loadSessionState('names-planted') as SessionBlob;
    expect(entryOf(stored, 'par2')).toEqual({ id: 'par2', name: 'Planted' });
  }, 20000);

  it('vouches for the session\'s first write too', async () => {
    const fiona = await connect();
    fiona.emit('join-session', { sessionId: 'names-created', userId: 'fac1', userName: 'Fiona', sessionToken: teamToken });
    await once(fiona, 'member-roster');

    const planted = [
      { id: 'fac1', name: 'Fiona' },
      { id: 'par1', name: 'Planted', nameAt: PIA_AT + 5 },
      { id: 'par2', name: 'Pia', nameAt: PIA_AT },
      { id: 'old1', name: 'Olga', nameAt: PIA_AT - 1 }
    ];
    const saved = once<SessionBlob>(fiona, 'session-update');
    fiona.emit('update-session', baseSession('names-created', planted));

    // The record's own pairs stay, an archived member's included.
    const state = await saved;
    expect(entryOf(state, 'par1')).toEqual({ id: 'par1', name: 'Planted' });
    expect(entryOf(state, 'par2')).toEqual({ id: 'par2', name: 'Pia', nameAt: PIA_AT });
    expect(entryOf(state, 'old1')).toEqual({ id: 'old1', name: 'Olga', nameAt: PIA_AT - 1 });
  }, 20000);

  it('keeps the team record\'s name and date for a member, then reads the record no more for it', async () => {
    const { paul, initial } = await setupSession('names-record');

    const adopted = withEntry(initial, { id: 'par2', name: 'Pia', nameAt: PIA_AT });
    const rev = await sendAccepted(paul, adopted);
    const stored = await dataStore.loadSessionState('names-record') as SessionBlob;
    expect(entryOf(stored, 'par2')).toEqual({ id: 'par2', name: 'Pia', nameAt: PIA_AT });

    // Held as it is by the stored session now: the next write keeps it with
    // no read of the team record.
    const readsBefore = teamReads;
    await sendAccepted(paul, withTicket({ ...adopted, _rev: rev }, 't2'));
    expect(teamReads).toBe(readsBefore);
    const after = await dataStore.loadSessionState('names-record') as SessionBlob;
    expect(entryOf(after, 'par2')).toEqual({ id: 'par2', name: 'Pia', nameAt: PIA_AT });
  }, 20000);

  it('drops a date the stored session does not hold when the team record cannot be read', async () => {
    const { paul, initial } = await setupSession('names-unreadable');

    failTeamReads = true;
    try {
      const saved = once<SessionBlob>(paul, 'session-update');
      paul.emit('update-session', withEntry(initial, { id: 'par2', name: 'Pia', nameAt: PIA_AT }));
      expect(entryOf(await saved, 'par2')).toEqual({ id: 'par2', name: 'Pia' });
    } finally {
      failTeamReads = false;
    }
  }, 20000);

  it('saves the vouched write, not the sent one, when the database is down', async () => {
    const { fiona, paul, initial } = await setupSession('names-degraded');

    failPersistence = true;
    try {
      const toFiona = once<SessionBlob>(fiona, 'session-update');
      paul.emit('update-session', withEntry(initial, { id: 'par2', name: 'Planted', nameAt: Date.now() }));
      expect(entryOf(await toFiona, 'par2')).toEqual({ id: 'par2', name: 'Planted' });
    } finally {
      failPersistence = false;
    }
    await settle();
  }, 20000);
});

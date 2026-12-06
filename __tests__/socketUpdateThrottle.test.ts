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
import {
  registerSocketHandlers,
  validateSessionUpdateShape,
  consumeUpdateToken,
  parseUpdateThrottleConfig
} from '../server/services/socketHandlers.js';
import { createTestTokenService } from './helpers/socketAuth';

// Socket joins are authenticated since audit H1: the harness presents the
// same team session token the real client holds after login.
const tokenService = createTestTokenService();
const teamToken = tokenService.createSessionToken('teamA', null);

// Audit PR-12: per-socket `update-session` flood protection + cheap top-level
// shape validation. The shape check also closes a revision-poisoning gap:
// saveSessionState coerces `_rev` with Number(), so a crafted non-finite `_rev`
// ("abc", 1e999) would store NaN/Infinity as the session revision and disrupt
// the optimistic-concurrency CAS. The throttle is disabled by default (rate 0)
// and, when enabled, heals a throttled sender from cache instead of dropping.

describe('validateSessionUpdateShape (unit)', () => {
  it('accepts a well-formed blob with a finite numeric _rev', () => {
    expect(validateSessionUpdateShape({ _rev: 5, phase: 'BRAINSTORM' }, 's1')).toBeNull();
  });

  it('accepts a blob with no _rev (treated as 0 downstream)', () => {
    expect(validateSessionUpdateShape({ phase: 'BRAINSTORM' }, 's1')).toBeNull();
    expect(validateSessionUpdateShape({ _rev: null }, 's1')).toBeNull();
    expect(validateSessionUpdateShape({ _rev: undefined }, 's1')).toBeNull();
  });

  it('accepts a matching blob id', () => {
    expect(validateSessionUpdateShape({ id: 's1', _rev: 1 }, 's1')).toBeNull();
  });

  it('accepts _rev at the top of the safe-integer range', () => {
    expect(validateSessionUpdateShape({ _rev: 0 }, 's1')).toBeNull();
    expect(validateSessionUpdateShape({ _rev: Number.MAX_SAFE_INTEGER }, 's1')).toBeNull();
  });

  it('rejects non-object payloads', () => {
    expect(validateSessionUpdateShape(null, 's1')).toBeTruthy();
    expect(validateSessionUpdateShape(42 as unknown as object, 's1')).toBeTruthy();
    expect(validateSessionUpdateShape('str' as unknown as object, 's1')).toBeTruthy();
    expect(validateSessionUpdateShape([1, 2, 3] as unknown as object, 's1')).toBeTruthy();
  });

  it('rejects a blob claiming a different session id', () => {
    expect(validateSessionUpdateShape({ id: 'other', _rev: 1 }, 's1')).toContain('does not match');
  });

  it('rejects a _rev that is not a non-negative safe integer (would poison the CAS counter)', () => {
    // NaN-coercing values.
    expect(validateSessionUpdateShape({ _rev: 'abc' }, 's1')).toBe('invalid _rev');
    expect(validateSessionUpdateShape({ _rev: NaN }, 's1')).toBe('invalid _rev');
    expect(validateSessionUpdateShape({ _rev: {} }, 's1')).toBe('invalid _rev');
    expect(validateSessionUpdateShape({ _rev: [1] }, 's1')).toBe('invalid _rev');
    // Finite but non-advancing / out-of-range magnitudes.
    expect(validateSessionUpdateShape({ _rev: Infinity }, 's1')).toBe('invalid _rev');
    expect(validateSessionUpdateShape({ _rev: 2 ** 53 }, 's1')).toBe('invalid _rev'); // unsafe integer
    expect(validateSessionUpdateShape({ _rev: 1.5 }, 's1')).toBe('invalid _rev'); // non-integer
    expect(validateSessionUpdateShape({ _rev: -1 }, 's1')).toBe('invalid _rev'); // negative
  });
});

describe('parseUpdateThrottleConfig (unit)', () => {
  it('is disabled by default (rate 0)', () => {
    expect(parseUpdateThrottleConfig({})).toEqual({ rate: 0, burst: 1 });
  });

  it('reads a positive rate and derives a burst of 2x when unset', () => {
    expect(parseUpdateThrottleConfig({ SOCKET_UPDATE_RATE: '20' })).toEqual({ rate: 20, burst: 40 });
  });

  it('honors an explicit burst and floors a fractional one to a whole token count', () => {
    expect(parseUpdateThrottleConfig({ SOCKET_UPDATE_RATE: '10', SOCKET_UPDATE_BURST: '15' }))
      .toEqual({ rate: 10, burst: 15 });
    expect(parseUpdateThrottleConfig({ SOCKET_UPDATE_RATE: '10', SOCKET_UPDATE_BURST: '15.7' }).burst)
      .toBe(15);
  });

  it('rejects a sub-token burst (< 1) and falls back to the derived 2x-rate default', () => {
    // A burst of 0.5 would cap the bucket below one token and throttle forever.
    expect(parseUpdateThrottleConfig({ SOCKET_UPDATE_RATE: '10', SOCKET_UPDATE_BURST: '0.5' }).burst)
      .toBe(20);
    expect(parseUpdateThrottleConfig({ SOCKET_UPDATE_RATE: '10', SOCKET_UPDATE_BURST: '0' }).burst)
      .toBe(20);
  });

  it('treats invalid or non-positive rates as disabled', () => {
    expect(parseUpdateThrottleConfig({ SOCKET_UPDATE_RATE: '0' }).rate).toBe(0);
    expect(parseUpdateThrottleConfig({ SOCKET_UPDATE_RATE: '-5' }).rate).toBe(0);
    expect(parseUpdateThrottleConfig({ SOCKET_UPDATE_RATE: 'nope' }).rate).toBe(0);
  });
});

describe('consumeUpdateToken (unit)', () => {
  it('always allows when rate is 0 (disabled) and never touches the bucket', () => {
    const bucket: Record<string, number> = {};
    for (let i = 0; i < 100; i++) {
      expect(consumeUpdateToken(bucket, { rate: 0, burst: 5 }, 1000)).toBe(true);
    }
    expect(bucket.tokens).toBeUndefined();
  });

  it('allows up to the burst, then throttles until tokens refill', () => {
    const bucket: Record<string, number> = {};
    const config = { rate: 1, burst: 3 };
    // First three at the same instant succeed (bucket starts full at burst).
    expect(consumeUpdateToken(bucket, config, 1000)).toBe(true);
    expect(consumeUpdateToken(bucket, config, 1000)).toBe(true);
    expect(consumeUpdateToken(bucket, config, 1000)).toBe(true);
    // Fourth in the same instant is throttled.
    expect(consumeUpdateToken(bucket, config, 1000)).toBe(false);
    // After 1 second, one token has refilled (rate = 1/s).
    expect(consumeUpdateToken(bucket, config, 2000)).toBe(true);
    expect(consumeUpdateToken(bucket, config, 2000)).toBe(false);
  });

  it('never accumulates beyond the burst ceiling', () => {
    const bucket: Record<string, number> = {};
    const config = { rate: 5, burst: 5 };
    // Prime, then idle a long time: tokens cap at burst, not rate*elapsed.
    consumeUpdateToken(bucket, config, 0);
    consumeUpdateToken(bucket, config, 1_000_000); // huge gap
    expect(bucket.tokens).toBeLessThanOrEqual(5);
  });
});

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

type SessionBlob = Record<string, unknown>;

const once = <T = unknown>(socket: Socket, event: string, timeout = 3000): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for "${event}"`)), timeout);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

// A fixed wait, only for what must NOT happen (a refused write gets no ack).
const settle = (ms = 350) => new Promise((r) => setTimeout(r, ms));

// Waits until `done()` holds, checked after each of `events` (the test's own
// counters, registered first, have run by then), or until `ms` pass; the test
// asserts its counts either way. A fixed wait read every count at 350 ms, so a
// save slowed by a loaded runner (CI's whole-codebase coverage run) read as
// "no ack" though every write was acked a moment later; a write that never
// answers still fails the assertion once `ms` have passed.
const until = (socket: Socket, events: string[], done: () => boolean, ms = 5000): Promise<void> =>
  new Promise((resolve) => {
    const check = () => {
      if (done()) finish();
    };
    const finish = () => {
      clearTimeout(timer);
      events.forEach((event) => socket.off(event, check));
      resolve();
    };
    const timer = setTimeout(finish, ms);
    events.forEach((event) => socket.on(event, check));
    check();
  });

const baseSession = (id: string, overrides: SessionBlob = {}): SessionBlob => ({
  id,
  teamId: 'teamA',
  name: 'Sprint Retro',
  status: 'IN_PROGRESS',
  phase: 'BRAINSTORM',
  columns: [{ id: 'c1', title: 'Went well' }],
  settings: { maxVotes: 3, timerRunning: false },
  tickets: [],
  actions: [],
  happiness: {},
  finishedUsers: [],
  _rev: 0,
  ...overrides
});

describe('update-session throttle + shape (integration)', () => {
  let dataStore: ReturnType<typeof createDataStore>;
  let httpServer: HttpServer;
  let io: Server;
  let port: number;
  let dir: string;
  const savedEnv: Record<string, string | undefined> = {};
  const clients: Socket[] = [];

  beforeAll(async () => {
    for (const key of PG_ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    savedEnv.SOCKET_UPDATE_RATE = process.env.SOCKET_UPDATE_RATE;
    savedEnv.SOCKET_UPDATE_BURST = process.env.SOCKET_UPDATE_BURST;
    // Rate ~0 so no tokens refill during the test window: deterministically
    // exactly `burst` writes get through, the rest are throttled.
    process.env.SOCKET_UPDATE_RATE = '0.0001';
    process.env.SOCKET_UPDATE_BURST = '3';

    dir = mkdtempSync(join(tmpdir(), 'retro-throttle-'));
    process.env.DATA_STORE_PATH = join(dir, 'data.sqlite');

    dataStore = createDataStore({ rootDir: dir });
    await dataStore.initDatabase();

    await dataStore.saveTeam('teamA', {
      id: 'teamA',
      name: 'Team A',
      passwordHash: 'x',
      members: [{ id: 'fac1', name: 'Fiona', color: 'bg-indigo-500', role: 'facilitator' }],
      customTemplates: [],
      retrospectives: [],
      healthChecks: [],
      globalActions: [],
      teamFeedbacks: []
    });

    httpServer = createServer();
    io = new Server(httpServer, { path: '/socket.io' });
    registerSocketHandlers({ io, dataStore, sessionCache: createBoundedCache({ max: 100 }), tokenService });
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

  const joinSession = async (socket: Socket, sessionId: string, userId: string, userName: string) => {
    socket.emit('join-session', { sessionId, userId, userName, sessionToken: teamToken });
    await once(socket, 'member-roster');
  };

  it('throttles a rapid flood past the burst and heals the sender from cache instead of dropping', async () => {
    const fiona = await connect();
    await joinSession(fiona, 'throttle-flood', 'fac1', 'Fiona');

    // Establish the session first so the cache is populated (the realistic
    // steady state where a throttled write can be healed). This first write is
    // itself uncached, so it is not throttled and does not spend a token — the
    // flood below therefore starts with the full burst of 3.
    fiona.emit('update-session', baseSession('throttle-flood', { _rev: 1 }));
    await once(fiona, 'session-ack');

    let acks = 0;
    let heals = 0;
    // Every heal is announced first, so a client can tell "throttled" from an
    // ordinary state delivery (incident ISS).
    const answers: string[] = [];
    fiona.on('session-ack', () => { acks += 1; });
    fiona.on('session-update', () => { heals += 1; answers.push('session-update'); });
    fiona.on('session-update-refused', (refusal: { reason: string }) => answers.push(`refused:${refusal.reason}`));

    // Five valid writes fired back-to-back with monotonically increasing revs
    // (so none is stale — throttling is the only thing that can reject them).
    for (let i = 0; i < 5; i++) {
      fiona.emit('update-session', baseSession('throttle-flood', {
        _rev: 100 + i,
        tickets: [{ id: `t${i}`, colId: 'c1', text: `idea ${i}`, authorId: 'fac1', groupId: null, votes: [] }]
      }));
    }

    await until(fiona, ['session-ack', 'session-update'], () => acks === 3 && heals === 2);

    // burst = 3 → exactly three flood writes accepted (acked), two throttled
    // and healed with the cached authoritative state (never dropped).
    expect(acks).toBe(3);
    expect(heals).toBe(2);
    expect(answers).toEqual(['refused:throttled', 'session-update', 'refused:throttled', 'session-update']);

    // The database advanced only for the accepted writes; the flood never hit
    // it beyond the budget (establish rev 2, then three accepted flood writes).
    const stored = await dataStore.loadSessionState('throttle-flood') as SessionBlob;
    expect(Number(stored._rev)).toBe(103);
  }, 20000);

  it('ignores a crafted invalid _rev so it cannot poison the revision counter', async () => {
    const fiona = await connect();
    await joinSession(fiona, 'throttle-rev', 'fac1', 'Fiona');

    // First, a legitimate write establishes a numeric revision.
    fiona.emit('update-session', baseSession('throttle-rev', { _rev: 1 }));
    const firstAck = await once<{ rev: number }>(fiona, 'session-ack');
    expect(Number.isSafeInteger(firstAck.rev)).toBe(true);

    let acksAfter = 0;
    fiona.on('session-ack', () => { acksAfter += 1; });

    // Crafted blobs whose _rev is not a non-negative safe integer are dropped
    // before the CAS: NaN-coercing values and a finite-but-unsafe magnitude
    // (2**53) where `+ 1` would no longer advance the revision line.
    fiona.emit('update-session', baseSession('throttle-rev', { _rev: 'abc' as unknown as number }));
    fiona.emit('update-session', baseSession('throttle-rev', { _rev: {} as unknown as number }));
    fiona.emit('update-session', baseSession('throttle-rev', { _rev: 2 ** 53 }));
    await settle();

    expect(acksAfter).toBe(0); // none of the crafted writes was accepted

    // The stored revision is still a finite number, and a normal write still works.
    const stored = await dataStore.loadSessionState('throttle-rev') as SessionBlob;
    expect(Number.isFinite(Number(stored._rev))).toBe(true);
    expect(Number.isNaN(Number(stored._rev))).toBe(false);
  }, 20000);
});

// Regression for the "throttled write silently dropped when the cache cannot
// heal" gap (e.g. after a SESSION_CACHE_MAX LRU eviction). A cache that never
// retains the session simulates perpetual eviction: because the handler only
// throttles when it can heal from cache, every write must still be processed
// (acked) rather than dropped, even with the bucket drained.
describe('update-session throttle never drops a write it cannot heal (integration)', () => {
  let dataStore: ReturnType<typeof createDataStore>;
  let httpServer: HttpServer;
  let io: Server;
  let port: number;
  let dir: string;
  const savedEnv: Record<string, string | undefined> = {};
  const clients: Socket[] = [];

  beforeAll(async () => {
    for (const key of PG_ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    savedEnv.SOCKET_UPDATE_RATE = process.env.SOCKET_UPDATE_RATE;
    savedEnv.SOCKET_UPDATE_BURST = process.env.SOCKET_UPDATE_BURST;
    // A tight bucket (burst 1) that would throttle after the first write —
    // except the never-caching store means the throttle branch is never taken.
    process.env.SOCKET_UPDATE_RATE = '0.0001';
    process.env.SOCKET_UPDATE_BURST = '1';

    dir = mkdtempSync(join(tmpdir(), 'retro-nocache-'));
    process.env.DATA_STORE_PATH = join(dir, 'data.sqlite');

    dataStore = createDataStore({ rootDir: dir });
    await dataStore.initDatabase();
    await dataStore.saveTeam('teamA', {
      id: 'teamA',
      name: 'Team A',
      passwordHash: 'x',
      members: [{ id: 'fac1', name: 'Fiona', color: 'bg-indigo-500', role: 'facilitator' }],
      customTemplates: [],
      retrospectives: [],
      healthChecks: [],
      globalActions: [],
      teamFeedbacks: []
    });

    // A cache that never retains anything: get() always misses, has() is false.
    const neverCache = { get: () => undefined, set: () => {}, has: () => false };

    httpServer = createServer();
    io = new Server(httpServer, { path: '/socket.io' });
    registerSocketHandlers({ io, dataStore, sessionCache: neverCache as never, tokenService });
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

  it('acks every write even with the bucket drained, because none can be healed from cache', async () => {
    const fiona = ioClient(`http://127.0.0.1:${port}`, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false
    });
    clients.push(fiona);
    await once(fiona, 'connect');
    fiona.emit('join-session', { sessionId: 'nocache', userId: 'fac1', userName: 'Fiona', sessionToken: teamToken });
    await once(fiona, 'member-roster');

    let acks = 0;
    fiona.on('session-ack', () => { acks += 1; });

    // Four valid writes with increasing revs. With a normal cache and burst 1
    // only the first would be accepted and the rest healed; here the cache
    // never retains the session, so the throttle is skipped and all four are
    // processed rather than silently dropped.
    for (let i = 0; i < 4; i++) {
      fiona.emit('update-session', baseSession('nocache', {
        _rev: 10 + i,
        tickets: [{ id: `t${i}`, colId: 'c1', text: `x${i}`, authorId: 'fac1', groupId: null, votes: [] }]
      }));
    }
    await until(fiona, ['session-ack'], () => acks === 4);

    expect(acks).toBe(4);
    const stored = await dataStore.loadSessionState('nocache') as SessionBlob;
    expect(Number(stored._rev)).toBe(14);
  }, 20000);
});

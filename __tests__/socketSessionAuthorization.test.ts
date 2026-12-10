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

// Socket joins are authenticated since audit H1: the harness presents the
// same team session token the real client holds after login.
const tokenService = createTestTokenService();
const teamToken = tokenService.createSessionToken('teamA', null);
import {
  findProtectedFieldViolations,
  PROTECTED_SESSION_FIELDS,
  PROTECTED_SETTINGS_FIELDS
} from '../server/services/sessionGuard.js';
import {
  type TimerSettings,
  acknowledgeTimer,
  finishTimer,
  getHealthCheckPhaseDefaultTimerSeconds,
  resetTimer,
  startTimer
} from '../utils/sessionTimer';

// Server-side authorization of `update-session`. The UI only *hides* the
// facilitator controls (phase navigation, reveal toggles, vote allocation,
// column editing...), so before this guard any participant socket could send a
// full session blob that changed those fields and the server persisted and
// broadcast it. These tests prove the server itself never lets a
// non-facilitator write alter facilitator-only state, while every legitimate
// participant flow (tickets, votes, happiness/ROTI, timer-expiry sync, alarm
// acknowledgement) still goes through.
//
// Since incident ISS (2026-10-12) "never lets" means *restores*, not *refuses
// the whole write*: a participant write that also carries its own data is saved
// with the facilitator-only fields put back, and only a write whose sole
// changes were facilitator-only is healed without a save. Refusing the whole
// blob is what lost participants' cards when their client held a retro's old
// name. The healed-not-saved cases below are those pure ones;
// __tests__/socketWriteRefusal.test.ts covers the mixed write and the
// `session-update-refused` event in detail.
//
// The last describe covers the persistence-failure path: it used to cache and
// broadcast the raw client blob without any revision check, letting a stale
// snapshot clobber newer state for every connected client whenever the
// database hiccupped. It now applies the same compare-and-swap against the
// in-memory cache (degraded mode).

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

const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));

const baseSession = (id: string, overrides: SessionBlob = {}): SessionBlob => ({
  id,
  teamId: 'teamA',
  name: 'Sprint 12 Retro',
  date: '2026-07-01',
  status: 'IN_PROGRESS',
  phase: 'BRAINSTORM',
  icebreakerQuestion: 'What made you smile this sprint?',
  columns: [
    { id: 'c1', title: 'Went well', color: 'bg-emerald-100', border: 'border-emerald-300', icon: 'thumb_up', text: 'text-emerald-700', ring: 'ring-emerald-200' }
  ],
  settings: {
    isAnonymous: false,
    maxVotes: 3,
    oneVotePerTicket: false,
    revealBrainstorm: false,
    revealHappiness: false,
    revealRoti: false,
    timerSeconds: 300,
    timerRunning: false,
    timerInitial: 300
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  _rev: 0,
  ...overrides
});

// A health check as stored before health checks had a timer: its settings
// carry none of the five timer fields. Such a session reads as stopped at its
// phase default (utils/sessionTimer.ts → readTimer), and that default must
// never be written back by a participant's client.
const baseHealthCheck = (id: string, overrides: SessionBlob = {}): SessionBlob => ({
  id,
  teamId: 'teamA',
  name: 'Q3 Health Check',
  date: '2026-07-01',
  status: 'IN_PROGRESS',
  phase: 'SURVEY',
  templateId: 'team_health_en',
  templateName: 'Team Health Check',
  dimensions: [
    { id: 'd1', name: 'Speed', goodDescription: 'We ship quickly', badDescription: 'Everything takes ages' },
    { id: 'd2', name: 'Fun', goodDescription: 'We enjoy our work', badDescription: 'Work is a chore' }
  ],
  settings: { isAnonymous: false, revealRoti: false },
  ratings: {},
  actions: [],
  roti: {},
  finishedUsers: [],
  _rev: 0,
  ...overrides
});

const timerOf = (blob: SessionBlob): TimerSettings => blob.settings as TimerSettings;

describe('sessionGuard.findProtectedFieldViolations', () => {
  const authoritative = baseSession('s0', { _rev: 1 });

  const modified = (mutate: (blob: SessionBlob) => void): SessionBlob => {
    const blob = structuredClone(authoritative);
    mutate(blob);
    return blob;
  };

  it('reports no violation for an identical blob', () => {
    expect(findProtectedFieldViolations(structuredClone(authoritative), authoritative)).toEqual([]);
  });

  it('flags a phase change', () => {
    const incoming = modified((b) => { b.phase = 'CLOSE'; });
    expect(findProtectedFieldViolations(incoming, authoritative)).toContain('phase');
  });

  it('flags marking someone as having left, which only the facilitator does', () => {
    // A participant who could add ids would take teammates out of every
    // completion and vote counter's denominator.
    const incoming = modified((b) => { b.leftUsers = ['par2']; });
    expect(findProtectedFieldViolations(incoming, authoritative)).toContain('leftUsers');
    const malformed = modified((b) => { b.leftUsers = 'par2' as unknown as string[]; });
    expect(findProtectedFieldViolations(malformed, authoritative)).toContain('leftUsers');
  });

  it('lets anyone take a mark off: every client clears it when that person reconnects', () => {
    const marked = { ...structuredClone(authoritative), leftUsers: ['par1', 'par2'] };
    const cleared = { ...structuredClone(marked), leftUsers: ['par2'] };
    expect(findProtectedFieldViolations(cleared, marked)).toEqual([]);
    // A blob from a client that predates the field leaves it out entirely.
    const { leftUsers: _dropped, ...withoutField } = structuredClone(marked);
    expect(findProtectedFieldViolations(withoutField as SessionBlob, marked)).toEqual([]);
  });

  it('flags facilitator-only settings changes', () => {
    const incoming = modified((b) => {
      (b.settings as SessionBlob).revealBrainstorm = true;
      (b.settings as SessionBlob).maxVotes = 99;
    });
    const violations = findProtectedFieldViolations(incoming, authoritative);
    expect(violations).toContain('settings.revealBrainstorm');
    expect(violations).toContain('settings.maxVotes');
  });

  it('flags column edits and icebreaker changes', () => {
    const incoming = modified((b) => {
      (b.columns as SessionBlob[])[0].title = 'Hacked';
      b.icebreakerQuestion = 'Changed';
    });
    const violations = findProtectedFieldViolations(incoming, authoritative);
    expect(violations).toContain('columns');
    expect(violations).toContain('icebreakerQuestion');
  });

  it('flags a change of the template language', () => {
    // It decides which list "Random" draws the icebreaker from, so it is
    // template structure like `columns`, not participant data.
    const english = baseSession('s-lang', { _rev: 1, templateLanguage: 'en' });
    const incoming = { ...structuredClone(english), templateLanguage: 'fr' };
    expect(findProtectedFieldViolations(incoming, english)).toContain('templateLanguage');
  });

  it('ignores participant-writable data (tickets, votes, happiness, finishedUsers)', () => {
    const incoming = modified((b) => {
      b.tickets = [{ id: 't1', colId: 'c1', text: 'New ticket', authorId: 'par1', groupId: null, votes: ['par1'] }];
      b.happiness = { par1: 4 };
      b.finishedUsers = ['par1'];
      b.discussionNextTopicVotes = { t1: ['par1'] };
    });
    expect(findProtectedFieldViolations(incoming, authoritative)).toEqual([]);
  });

  it('ignores timer runtime fields and the participants panel toggle', () => {
    // Every client syncs timer expiry and alarm acknowledgement, and any user
    // can toggle the participants panel in health checks — these must never be
    // rejected.
    const incoming = modified((b) => {
      const settings = b.settings as SessionBlob;
      settings.timerRunning = true;
      settings.timerSeconds = 0;
      settings.timerStartedAt = Date.now();
      settings.timerAcknowledged = true;
      settings.participantsPanelCollapsed = true;
    });
    expect(findProtectedFieldViolations(incoming, authoritative)).toEqual([]);
  });

  it('treats null and undefined as equivalent', () => {
    const withNull = modified((b) => { b.discussionFocusId = null; });
    expect(findProtectedFieldViolations(withNull, authoritative)).toEqual([]);
  });

  it('is insensitive to object key order', () => {
    const incoming = modified((b) => {
      const col = (b.columns as SessionBlob[])[0];
      (b.columns as SessionBlob[])[0] = { ring: col.ring, title: col.title, id: col.id, color: col.color, border: col.border, icon: col.icon, text: col.text };
    });
    expect(findProtectedFieldViolations(incoming, authoritative)).toEqual([]);
  });

  it('flags a blob that drops the settings object entirely', () => {
    const incoming = modified((b) => { delete b.settings; });
    expect(findProtectedFieldViolations(incoming, authoritative).length).toBeGreaterThan(0);
  });

  it('flags a change of the timer length, which only the facilitator sets', () => {
    // Guards `timerInitial` staying in PROTECTED_SETTINGS_FIELDS: it is what
    // the editor, +30 s / +1 min and a phase change write, so a participant
    // who could change it would rewrite everyone's timebox. The other four
    // timer fields are open to every client (test above) — this one is not.
    const incoming = modified((b) => { (b.settings as SessionBlob).timerInitial = 600; });
    expect(findProtectedFieldViolations(incoming, authoritative)).toEqual(['settings.timerInitial']);
  });

  describe('on a health check stored before it had a timer', () => {
    // Health checks share the retrospective's timer and therefore its server
    // rule. A legacy health check has no timer fields at all, so these pin
    // that "absent" is compared like any other value: runtime writes pass,
    // seeding the facilitator-only length does not.
    const legacy = baseHealthCheck('hc-legacy', { _rev: 1 });

    it('lets anyone write the timer runtime fields', () => {
      // Guards the expiry sync and the alarm acknowledgement every client
      // writes: refusing them would leave a health check's timer stuck at
      // 0:00, ringing, for every participant.
      const incoming = structuredClone(legacy);
      const settings = incoming.settings as SessionBlob;
      settings.timerRunning = true;
      settings.timerSeconds = 0;
      settings.timerStartedAt = Date.now();
      settings.timerAcknowledged = true;
      expect(findProtectedFieldViolations(incoming, legacy)).toEqual([]);
    });

    it('flags seeding the timer length, even with the phase default', () => {
      // Guards the rule that a participant's client never writes the
      // fallback it displays: the server refuses the whole write, so a client
      // that "filled in" timerInitial would lose whatever it was sending.
      const incoming = structuredClone(legacy);
      resetTimer(timerOf(incoming), getHealthCheckPhaseDefaultTimerSeconds('SURVEY'));
      expect(timerOf(incoming).timerInitial).toBe(420);
      expect(findProtectedFieldViolations(incoming, legacy)).toEqual(['settings.timerInitial']);
    });
  });
});

describe('update-session authorization (integration)', () => {
  let dataStore: ReturnType<typeof createDataStore>;
  let httpServer: HttpServer;
  let io: Server;
  let port: number;
  let dir: string;
  let failPersistence = false;
  const savedEnv: Record<string, string | undefined> = {};
  const clients: Socket[] = [];

  beforeAll(async () => {
    for (const key of PG_ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    dir = mkdtempSync(join(tmpdir(), 'retro-authz-'));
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
        { id: 'par2', name: 'Pia', color: 'bg-amber-500', role: 'participant' }
      ],
      customTemplates: [],
      retrospectives: [],
      healthChecks: [],
      globalActions: [],
      teamFeedbacks: []
    });

    // Same store, but persistence can be switched off to simulate a database
    // outage (degraded-mode tests below).
    const flakyStore = {
      ...dataStore,
      saveSessionState: (...args: Parameters<typeof dataStore.saveSessionState>) => {
        if (failPersistence) return Promise.reject(new Error('simulated database outage'));
        return dataStore.saveSessionState(...args);
      }
    };

    httpServer = createServer();
    io = new Server(httpServer, { path: '/socket.io' });
    registerSocketHandlers({ io, dataStore: flakyStore, sessionCache: createBoundedCache({ max: 100 }), tokenService });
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

  const sendAccepted = async (socket: Socket, session: SessionBlob): Promise<number> => {
    socket.emit('update-session', session);
    const ack = await once<{ rev: number }>(socket, 'session-ack');
    return ack.rev;
  };

  // Facilitator creates the session, participant joins and receives it.
  const setupSession = async (sessionId: string, overrides: SessionBlob = {}) => {
    const fiona = await connect();
    await joinSession(fiona, sessionId, 'fac1', 'Fiona');
    const rev = await sendAccepted(fiona, baseSession(sessionId, overrides));

    const paul = await connect();
    paul.emit('join-session', { sessionId, userId: 'par1', userName: 'Paul', sessionToken: teamToken });
    const initial = await once<SessionBlob>(paul, 'session-update');
    return { fiona, paul, rev, initial };
  };

  it('rejects a participant write that changes the phase', async () => {
    const { fiona, paul, rev, initial } = await setupSession('authz-phase');

    const fionaUpdates: SessionBlob[] = [];
    fiona.on('session-update', (s: SessionBlob) => fionaUpdates.push(s));

    const refusal = once<{ reason: string; fields: string[] }>(paul, 'session-update-refused');
    const heal = once<SessionBlob>(paul, 'session-update');
    const attack = structuredClone(initial);
    attack.phase = 'CLOSE';
    attack.status = 'CLOSED';
    paul.emit('update-session', attack);

    // The sender is told why, then resynced with the authoritative state...
    expect(await refusal).toMatchObject({ reason: 'protected-fields', fields: ['phase', 'status'] });
    const healed = await heal;
    expect(healed.phase).toBe('BRAINSTORM');
    expect(healed._rev).toBe(rev);

    // ...nothing is broadcast to the others, and nothing is persisted.
    await settle();
    expect(fionaUpdates).toHaveLength(0);
    const stored = await dataStore.loadSessionState('authz-phase') as SessionBlob;
    expect(stored.phase).toBe('BRAINSTORM');
    expect(stored.status).toBe('IN_PROGRESS');
    expect(stored._rev).toBe(rev);
  }, 20000);

  it('rejects a participant write that flips reveal settings or vote allocation', async () => {
    const { fiona, paul, rev, initial } = await setupSession('authz-settings');

    const fionaUpdates: SessionBlob[] = [];
    fiona.on('session-update', (s: SessionBlob) => fionaUpdates.push(s));

    const heal = once<SessionBlob>(paul, 'session-update');
    const attack = structuredClone(initial);
    (attack.settings as SessionBlob).revealBrainstorm = true;
    (attack.settings as SessionBlob).maxVotes = 100;
    paul.emit('update-session', attack);

    const healed = await heal;
    expect((healed.settings as SessionBlob).revealBrainstorm).toBe(false);

    await settle();
    expect(fionaUpdates).toHaveLength(0);
    const stored = await dataStore.loadSessionState('authz-settings') as SessionBlob;
    expect((stored.settings as SessionBlob).revealBrainstorm).toBe(false);
    expect((stored.settings as SessionBlob).maxVotes).toBe(3);
    expect(stored._rev).toBe(rev);
  }, 20000);

  it('accepts a participant write that adds a ticket, votes and finishes', async () => {
    const { fiona, paul, rev, initial } = await setupSession('authz-ticket');

    const broadcast = once<SessionBlob>(fiona, 'session-update');
    const update = structuredClone(initial);
    update.tickets = [{ id: 't1', colId: 'c1', text: 'More pairing', authorId: 'par1', groupId: null, votes: ['par1'] }];
    update.happiness = { par1: 4 };
    update.finishedUsers = ['par1'];
    const newRev = await sendAccepted(paul, update);
    expect(newRev).toBe(rev + 1);

    const received = await broadcast;
    expect((received.tickets as SessionBlob[])).toHaveLength(1);

    const stored = await dataStore.loadSessionState('authz-ticket') as SessionBlob;
    expect((stored.tickets as SessionBlob[])).toHaveLength(1);
    expect(stored.happiness).toEqual({ par1: 4 });
  }, 20000);

  it('accepts a participant write that syncs timer expiry and acknowledges the alarm', async () => {
    const { fiona, paul, rev, initial } = await setupSession('authz-timer');

    // Facilitator starts the timer.
    const running = structuredClone(initial);
    (running.settings as SessionBlob).timerRunning = true;
    (running.settings as SessionBlob).timerStartedAt = Date.now() - 301000;
    (running.settings as SessionBlob).timerInitial = 300;
    const paulSawTimerStart = once(paul, 'session-update');
    const runningRev = await sendAccepted(fiona, { ...running, _rev: rev });
    await paulSawTimerStart;

    // Paul's client is the first to see the timer hit zero and syncs the end
    // state — a legitimate every-client write.
    const expiry = structuredClone(running);
    expiry._rev = runningRev;
    (expiry.settings as SessionBlob).timerRunning = false;
    (expiry.settings as SessionBlob).timerSeconds = 0;
    (expiry.settings as SessionBlob).timerAcknowledged = false;
    const expiryRev = await sendAccepted(paul, expiry);
    expect(expiryRev).toBe(runningRev + 1);

    // Paul acknowledges the alarm.
    const ack = structuredClone(expiry);
    ack._rev = expiryRev;
    (ack.settings as SessionBlob).timerAcknowledged = true;
    (ack.settings as SessionBlob).timerSeconds = 300;
    (ack.settings as SessionBlob).timerStartedAt = undefined;
    const ackRev = await sendAccepted(paul, ack);
    expect(ackRev).toBe(expiryRev + 1);
  }, 20000);

  it('accepts facilitator writes that change phase, columns and reveal settings', async () => {
    const { fiona, paul, rev, initial } = await setupSession('authz-facilitator');

    const broadcast = once<SessionBlob>(paul, 'session-update');
    const update = structuredClone(initial);
    update.phase = 'GROUP';
    (update.settings as SessionBlob).revealBrainstorm = true;
    (update.columns as SessionBlob[]).push({ id: 'c2', title: 'To improve', color: 'bg-rose-100', border: 'border-rose-300', icon: 'build', text: 'text-rose-700', ring: 'ring-rose-200' });
    const newRev = await sendAccepted(fiona, { ...update, _rev: rev });
    expect(newRev).toBe(rev + 1);

    const received = await broadcast;
    expect(received.phase).toBe('GROUP');
    const stored = await dataStore.loadSessionState('authz-facilitator') as SessionBlob;
    expect(stored.phase).toBe('GROUP');
    expect((stored.columns as SessionBlob[])).toHaveLength(2);
  }, 20000);

  it('rejects a teamId change from anyone, including the facilitator', async () => {
    const { fiona, rev } = await setupSession('authz-teamid');

    const heal = once<SessionBlob>(fiona, 'session-update');
    const hijack = baseSession('authz-teamid', { teamId: 'teamB', _rev: rev });
    fiona.emit('update-session', hijack);

    const healed = await heal;
    expect(healed.teamId).toBe('teamA');

    const stored = await dataStore.loadSessionState('authz-teamid') as SessionBlob;
    expect(stored.teamId).toBe('teamA');
    expect(stored._rev).toBe(rev);
  }, 20000);

  it('treats a user who is not a team member as a participant', async () => {
    const { fiona, rev } = await setupSession('authz-stranger');

    const fionaUpdates: SessionBlob[] = [];
    fiona.on('session-update', (s: SessionBlob) => fionaUpdates.push(s));

    const mallory = await connect();
    mallory.emit('join-session', { sessionId: 'authz-stranger', userId: 'mallory1', userName: 'Mallory', sessionToken: teamToken });
    const initial = await once<SessionBlob>(mallory, 'session-update');

    const heal = once<SessionBlob>(mallory, 'session-update');
    const attack = structuredClone(initial);
    attack.phase = 'CLOSE';
    mallory.emit('update-session', attack);

    const healed = await heal;
    expect(healed.phase).toBe('BRAINSTORM');

    await settle();
    expect(fionaUpdates).toHaveLength(0);
    const stored = await dataStore.loadSessionState('authz-stranger') as SessionBlob;
    expect(stored.phase).toBe('BRAINSTORM');
    expect(stored._rev).toBe(rev);
  }, 20000);

  it('saves a participant’s cards but never a facilitator-only field riding along with them', async () => {
    // The security half of incident ISS's fix. Restoring instead of refusing
    // must leave a participant exactly as unable to change a protected field
    // as before, so this drives every entry of the guard through the real
    // socket — a field added to the guard later is covered the day it is added.
    const { paul, initial } = await setupSession('authz-every-field', { leftUsers: ['gone1'], templateLanguage: 'en' });
    const tamper = (value: unknown): unknown => {
      if (typeof value === 'boolean') return !value;
      if (typeof value === 'number') return value + 7;
      if (Array.isArray(value)) return [...value, { id: 'planted' }];
      if (value && typeof value === 'object') return { ...value, planted: true };
      return value == null ? 'planted' : `${String(value)} (tampered)`;
    };
    const paths = [
      ...PROTECTED_SESSION_FIELDS,
      ...PROTECTED_SETTINGS_FIELDS.map((field) => `settings.${field}`),
      'leftUsers'
    ];

    let current = initial;
    for (const [i, path] of paths.entries()) {
      const attack = structuredClone(current);
      if (path === 'leftUsers') attack.leftUsers = ['gone1', 'fac1'];
      else if (path.startsWith('settings.')) {
        const key = path.slice('settings.'.length);
        const settings = attack.settings as SessionBlob;
        settings[key] = tamper(settings[key]);
      } else attack[path] = tamper(attack[path]);
      attack.tickets = [...(current.tickets as SessionBlob[]), { id: `t${i}`, colId: 'c1', text: path, authorId: 'par1', groupId: null, votes: [] }];

      const delivered = once<SessionBlob>(paul, 'session-update');
      const acked = once(paul, 'session-ack');
      paul.emit('update-session', attack);
      const saved = await delivered;
      await acked;

      expect(findProtectedFieldViolations(saved, current), path).toEqual([]);
      expect((saved.tickets as SessionBlob[]).map((t) => t.id), path).toContain(`t${i}`);
      current = saved;
    }

    const stored = await dataStore.loadSessionState('authz-every-field') as SessionBlob;
    expect(findProtectedFieldViolations(stored, initial)).toEqual([]);
    expect(stored.tickets as SessionBlob[]).toHaveLength(paths.length);
  }, 30000);

  // A session names the member who facilitates it (51.0, `facilitatorId`,
  // utils/sessionFacilitator.js): that member's writes change the
  // facilitator-only fields of that session; the team's facilitator's no
  // longer do, except the choice itself, which they may always make again.
  describe('a facilitator for one session', () => {
    const joinAs = async (sessionId: string, userId: string, userName: string) => {
      const socket = await connect();
      socket.emit('join-session', { sessionId, userId, userName, sessionToken: teamToken });
      const state = await once<SessionBlob>(socket, 'session-update');
      return { socket, state };
    };

    it('lets the member a session names facilitate it, and the team’s facilitator only take it back', async () => {
      const { fiona, paul, initial } = await setupSession('facil-named', { facilitatorId: 'par1' });

      // Paul facilitates this one: his phase change is saved and broadcast.
      const toFiona = once<SessionBlob>(fiona, 'session-update');
      const rev = await sendAccepted(paul, { ...structuredClone(initial), phase: 'GROUP' });
      expect((await toFiona).phase).toBe('GROUP');

      // Fiona does not: her phase change is put back...
      const refusal = once<{ reason: string; fields: string[] }>(fiona, 'session-update-refused');
      const heal = once<SessionBlob>(fiona, 'session-update');
      fiona.emit('update-session', { ...structuredClone(initial), phase: 'VOTE', _rev: rev });
      expect(await refusal).toMatchObject({ reason: 'protected-fields', fields: ['phase'] });
      expect((await heal).phase).toBe('GROUP');

      // ...but she takes the role back, and facilitates again.
      const back = await sendAccepted(fiona, { ...structuredClone(initial), phase: 'GROUP', facilitatorId: null, _rev: rev });
      expect(back).toBe(rev + 1);
      const next = await sendAccepted(fiona, { ...structuredClone(initial), phase: 'VOTE', facilitatorId: null, _rev: back });
      expect(next).toBe(back + 1);
      expect(await dataStore.loadSessionState('facil-named')).toMatchObject({ phase: 'VOTE', facilitatorId: null });
    }, 20000);

    it('lets the member who facilitates hand it on, and no other participant take it', async () => {
      const { paul, initial } = await setupSession('facil-hand-on', { facilitatorId: 'par1' });
      const { socket: pia } = await joinAs('facil-hand-on', 'par2', 'Pia');

      // Pia cannot make herself the facilitator...
      const piaHeal = once<SessionBlob>(pia, 'session-update');
      pia.emit('update-session', { ...structuredClone(initial), facilitatorId: 'par2' });
      expect((await piaHeal).facilitatorId).toBe('par1');

      // ...Paul hands it to her, on the same connection he facilitated with...
      const rev = await sendAccepted(paul, { ...structuredClone(initial), facilitatorId: 'par2' });

      // ...and the phase is hers from then on, no longer his.
      const paulHeal = once<SessionBlob>(paul, 'session-update');
      paul.emit('update-session', { ...structuredClone(initial), facilitatorId: 'par2', phase: 'GROUP', _rev: rev });
      expect((await paulHeal).phase).toBe('BRAINSTORM');
      await sendAccepted(pia, { ...structuredClone(initial), facilitatorId: 'par2', phase: 'GROUP', _rev: rev });
      expect(await dataStore.loadSessionState('facil-hand-on')).toMatchObject({ phase: 'GROUP', facilitatorId: 'par2' });
    }, 20000);

    it('never stores a facilitator that is not a member id, the facilitator’s write included', async () => {
      const { fiona, initial } = await setupSession('facil-shape');
      for (const planted of ['__proto__', 'a b', 42, { id: 'par1' }]) {
        const heal = once<SessionBlob>(fiona, 'session-update');
        fiona.emit('update-session', { ...structuredClone(initial), facilitatorId: planted });
        expect((await heal).facilitatorId ?? null, JSON.stringify(planted)).toBeNull();
      }
      // Its cards are kept when it carries some.
      const kept = once<SessionBlob>(fiona, 'session-update');
      const acked = once<{ rev: number }>(fiona, 'session-ack');
      fiona.emit('update-session', {
        ...structuredClone(initial),
        facilitatorId: 'a b',
        tickets: [{ id: 't-kept', colId: 'c1', text: 'Kept', authorId: 'fac1', groupId: null, votes: [] }]
      });
      const saved = await kept;
      const { rev } = await acked;
      expect(saved.facilitatorId ?? null).toBeNull();
      expect((saved.tickets as SessionBlob[]).map((ticket) => ticket.id)).toEqual(['t-kept']);

      await sendAccepted(fiona, { ...structuredClone(saved), facilitatorId: 'par1', _rev: rev });
      expect(await dataStore.loadSessionState('facil-shape')).toMatchObject({ facilitatorId: 'par1', _rev: rev + 1 });
    }, 20000);
  });

  it('survives malformed update payloads', async () => {
    const { fiona, paul, rev, initial } = await setupSession('authz-malformed');

    paul.emit('update-session', null);
    paul.emit('update-session', 42);
    paul.emit('update-session', [1, 2, 3]);
    paul.emit('update-session', { id: 'some-other-session', phase: 'CLOSE' });
    await settle();

    // The server is still alive and processes a valid write.
    const update = structuredClone(initial);
    update.tickets = [{ id: 't1', colId: 'c1', text: 'Still alive', authorId: 'par1', groupId: null, votes: [] }];
    const newRev = await sendAccepted(paul, update);
    expect(newRev).toBe(rev + 1);

    const stored = await dataStore.loadSessionState('authz-malformed') as SessionBlob;
    expect(stored.phase).toBe('BRAINSTORM');
    void fiona;
  }, 20000);

  describe('health checks: the same timer, the same rule', () => {
    // The session socket does not know a retro from a health check, and the
    // timer both now share (utils/sessionTimer.ts) writes the same fields in
    // both. These drive the writes the shared helpers actually produce
    // through the server, on a health check stored before it had a timer.
    const setupHealthCheck = async (sessionId: string) => {
      const fiona = await connect();
      await joinSession(fiona, sessionId, 'fac1', 'Fiona');
      const rev = await sendAccepted(fiona, baseHealthCheck(sessionId));

      const paul = await connect();
      paul.emit('join-session', { sessionId, userId: 'par1', userName: 'Paul', sessionToken: teamToken });
      const initial = await once<SessionBlob>(paul, 'session-update');
      return { fiona, paul, rev, initial };
    };

    it('accepts the facilitator starting the timer, then a participant writing its expiry and silencing the alarm', async () => {
      // Guards the every-client half of the timer on a health check: a
      // participant whose countdown reaches zero first writes the expiry, and
      // anyone silences the alarm. Refusing either would leave the timer
      // running or ringing for everyone.
      const { fiona, paul, rev, initial } = await setupHealthCheck('authz-hc-timer');
      expect(timerOf(initial).timerInitial).toBeUndefined();

      // The facilitator presses play on a legacy health check: this is the
      // write that first stores the timer fields, timerInitial included.
      const running = structuredClone(initial);
      const startedAt = Date.now() - 421_000;
      expect(startTimer(timerOf(running), startedAt, getHealthCheckPhaseDefaultTimerSeconds('SURVEY'))).toBe(true);
      const paulSawStart = once<SessionBlob>(paul, 'session-update');
      const runningRev = await sendAccepted(fiona, { ...running, _rev: rev });
      expect(runningRev).toBe(rev + 1);
      const seen = await paulSawStart;
      expect(timerOf(seen)).toMatchObject({ timerRunning: true, timerInitial: 420, timerStartedAt: startedAt });

      // Paul's client is the first to reach zero and writes the expiry.
      const fionaSawExpiry = once<SessionBlob>(fiona, 'session-update');
      const expiry = structuredClone(seen);
      expect(finishTimer(timerOf(expiry), startedAt, Date.now())).toBe(true);
      const expiryRev = await sendAccepted(paul, expiry);
      expect(expiryRev).toBe(runningRev + 1);
      expect(timerOf(await fionaSawExpiry)).toMatchObject({ timerRunning: false, timerSeconds: 0, timerAcknowledged: false });

      // Paul silences the alarm for everyone.
      const ack = structuredClone(expiry);
      ack._rev = expiryRev;
      expect(acknowledgeTimer(timerOf(ack), 420)).toBe(true);
      const ackRev = await sendAccepted(paul, ack);
      expect(ackRev).toBe(expiryRev + 1);

      const stored = await dataStore.loadSessionState('authz-hc-timer') as SessionBlob;
      expect(stored._rev).toBe(ackRev);
      expect(timerOf(stored)).toMatchObject({ timerRunning: false, timerSeconds: 420, timerInitial: 420, timerAcknowledged: true });
    }, 20000);

    it('never lets a participant write seed the timer length', async () => {
      // Guards `timerInitial` being facilitator-only on a health check too:
      // a participant whose client wrote the phase default it displays (or
      // pressed a shortcut it should not have) must not be obeyed.
      //
      // Updated for incident ISS: a reset writes the runtime fields every
      // client may write (timerSeconds, timerRunning...) along with the length,
      // so the server now saves those and restores the length, where it used
      // to refuse the whole write. The length is what this test is about, and
      // it is exactly as untouchable as before.
      const { fiona, paul, rev, initial } = await setupHealthCheck('authz-hc-length');

      const fionaSaw = once<SessionBlob>(fiona, 'session-update');
      const delivered = once<SessionBlob>(paul, 'session-update');
      const attack = structuredClone(initial);
      resetTimer(timerOf(attack), getHealthCheckPhaseDefaultTimerSeconds('SURVEY'));
      paul.emit('update-session', attack);

      // The sender gets what was saved, before its ack: no length in it...
      const saved = await delivered;
      expect(timerOf(saved).timerInitial).toBeUndefined();
      expect(saved._rev).toBe(rev + 1);
      // ...and so do the others.
      expect(timerOf(await fionaSaw).timerInitial).toBeUndefined();

      const stored = await dataStore.loadSessionState('authz-hc-length') as SessionBlob;
      expect(timerOf(stored).timerInitial).toBeUndefined();
      expect(stored._rev).toBe(rev + 1);
    }, 20000);

    it('heals without saving a participant write that only seeds the timer length', async () => {
      // The pure case: nothing of the participant's own is in the write, so
      // nothing is saved, nothing is broadcast, and the sender is told why.
      const { fiona, paul, rev, initial } = await setupHealthCheck('authz-hc-length-only');

      const fionaUpdates: SessionBlob[] = [];
      fiona.on('session-update', (s: SessionBlob) => fionaUpdates.push(s));

      const refusal = once<{ reason: string; fields: string[] }>(paul, 'session-update-refused');
      const heal = once<SessionBlob>(paul, 'session-update');
      const attack = structuredClone(initial);
      timerOf(attack).timerInitial = getHealthCheckPhaseDefaultTimerSeconds('SURVEY');
      paul.emit('update-session', attack);

      expect(await refusal).toMatchObject({ reason: 'protected-fields', fields: ['settings.timerInitial'] });
      const healed = await heal;
      expect(timerOf(healed).timerInitial).toBeUndefined();
      expect(healed._rev).toBe(rev);

      await settle();
      expect(fionaUpdates).toHaveLength(0);
      const stored = await dataStore.loadSessionState('authz-hc-length-only') as SessionBlob;
      expect(timerOf(stored).timerInitial).toBeUndefined();
      expect(timerOf(stored).timerSeconds).toBeUndefined();
      expect(stored._rev).toBe(rev);
    }, 20000);
  });

  describe('degraded mode: persistence failure', () => {
    it('still rejects a stale blob instead of broadcasting it, and keeps live collaboration going', async () => {
      const { fiona, paul, rev, initial } = await setupSession('authz-outage');

      // Advance once more so the cache holds rev+1 while a stale client is
      // still on `rev`.
      const fresh = structuredClone(initial);
      fresh.tickets = [{ id: 't1', colId: 'c1', text: 'First', authorId: 'fac1', groupId: null, votes: [] }];
      const paulSawFresh = once(paul, 'session-update');
      const rev2 = await sendAccepted(fiona, { ...fresh, _rev: rev });
      await paulSawFresh;

      failPersistence = true;
      try {
        // A stale participant snapshot (built on rev, before t1 existed) must
        // not clobber the cached state nor reach the other clients — even
        // though the database is down and the CAS cannot run there.
        const fionaUpdates: SessionBlob[] = [];
        fiona.on('session-update', (s: SessionBlob) => fionaUpdates.push(s));

        const heal = once<SessionBlob>(paul, 'session-update');
        const stale = structuredClone(initial);
        stale.tickets = [];
        stale._rev = rev; // built before rev2
        paul.emit('update-session', stale);

        const healed = await heal;
        expect(healed._rev).toBe(rev2);
        expect((healed.tickets as SessionBlob[])).toHaveLength(1);
        await settle();
        expect(fionaUpdates).toHaveLength(0);

        // An up-to-date write keeps flowing during the outage (zero-downtime):
        // accepted from the in-memory cache, broadcast and acked with a bumped
        // rev.
        const broadcast = once<SessionBlob>(paul, 'session-update');
        const live = structuredClone(fresh);
        (live.tickets as SessionBlob[]).push({ id: 't2', colId: 'c1', text: 'Second', authorId: 'fac1', groupId: null, votes: [] });
        live._rev = rev2;
        const rev3 = await sendAccepted(fiona, live);
        expect(rev3).toBe(rev2 + 1);
        const received = await broadcast;
        expect((received.tickets as SessionBlob[])).toHaveLength(2);

        // The database never saw the writes made during the outage.
        const storedDuringOutage = await dataStore.loadSessionState('authz-outage') as SessionBlob;
        expect(storedDuringOutage._rev).toBe(rev2);
      } finally {
        failPersistence = false;
      }

      // After recovery the next write persists with a monotonically advanced
      // rev — the in-memory revs never went backwards.
      const afterRecovery = structuredClone(initial);
      afterRecovery.tickets = [
        { id: 't1', colId: 'c1', text: 'First', authorId: 'fac1', groupId: null, votes: [] },
        { id: 't2', colId: 'c1', text: 'Second', authorId: 'fac1', groupId: null, votes: [] },
        { id: 't3', colId: 'c1', text: 'Third', authorId: 'fac1', groupId: null, votes: [] }
      ];
      afterRecovery._rev = rev2 + 1;
      const rev4 = await sendAccepted(fiona, afterRecovery);
      expect(rev4).toBe(rev2 + 2);
      const stored = await dataStore.loadSessionState('authz-outage') as SessionBlob;
      expect(stored._rev).toBe(rev4);
      expect((stored.tickets as SessionBlob[])).toHaveLength(3);
    }, 20000);
  });
});

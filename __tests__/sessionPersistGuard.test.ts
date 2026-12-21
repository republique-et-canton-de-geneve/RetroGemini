import { beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import { createTeamService } from '../server/services/teamService.js';
import { registerTeamRoutes } from '../server/routes/teamRoutes.js';
import { createTeamAuthStateDouble } from './helpers/teamAuthStateDouble';

/**
 * The routes that persist a whole session into the team record
 * (`POST /api/team/:teamId/retrospective/:retroId` and its health check twin)
 * stored the blob as sent, whoever sent it. The record's copy is read by the
 * Dashboard, the Insights tab, the ratings round's "already asked" markers,
 * the agreement routes (the session's named facilitator), the Jira builder,
 * and the facilitator's own client, which pushes it into the live session on
 * opening. So a save is checked like a socket write (docs/agents/realtime.md):
 * the known fields keep their types, and a facilitator-only field changed by
 * anyone but the session's facilitator is put back, judged against the live
 * session when there is one (docs/agents/data-persistence.md).
 */

type Team = Record<string, any> & { id: string };

const createStore = () => {
  const teams = new Map<string, Team>();
  const sessions = new Map<string, Record<string, unknown>>();
  const index = new Map<string, string>();
  return {
    ...createTeamAuthStateDouble((teamId: string) => teams.has(teamId)),
    loadTeam: async (teamId: string) => teams.get(teamId) || null,
    loadTeamRaw: async (teamId: string) => teams.get(teamId) || null,
    teamExists: async (teamId: string) => teams.has(teamId),
    saveTeam: async (teamId: string, team: Team) => { teams.set(teamId, structuredClone(team)); },
    atomicTeamUpdate: async (teamId: string, updater: (team: Team) => Team | null) => {
      const existing = teams.get(teamId);
      if (!existing) return { success: false, error: 'team_not_found' };
      const updated = updater(structuredClone(existing));
      if (!updated) return { success: true, team: existing };
      teams.set(teamId, structuredClone(updated));
      return { success: true, team: updated };
    },
    loadTeamIndex: async () => new Map(index),
    atomicTeamIndexUpdate: async (updater: (i: Map<string, string>) => Map<string, string> | null) => {
      const next = updater(new Map(index));
      if (next) { index.clear(); for (const [k, v] of next) index.set(k, v); }
      return new Map(index);
    },
    loadGlobalSettings: async () => ({}),
    loadSessionState: async (sessionId: string) => (sessions.has(sessionId) ? structuredClone(sessions.get(sessionId)) : null),
    _teams: teams,
    _sessions: sessions
  };
};

// The double's token says which door it came through, as the real one's `via` claim does.
const tokenService = {
  createSessionToken: (teamId: string, _v: unknown, options: { via?: string } = {}) => `session|${options.via ?? 'none'}|${teamId}`,
  validateSessionToken: (token: string) => {
    if (typeof token !== 'string' || !token.startsWith('session|')) return null;
    const [, via, teamId] = token.split('|');
    return { teamId, visitorId: null, via: via === 'none' ? null : via, role: null };
  },
  invalidateSessionToken: () => {},
  createInviteCredential: (teamId: string, epoch: number) => `invite-${teamId}-${epoch}`,
  validateInviteCredential: () => null,
  validateSuperAdminAuth: () => false
};

describe('the routes that persist a whole session', () => {
  let baseUrl: string;
  let store: ReturnType<typeof createStore>;
  let teamId: string;
  let facilitatorId: string;

  const post = (path: string, body: unknown) =>
    fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const seat = () => ({ sessionToken: `session|team-password|${teamId}` });
  const invited = () => ({ sessionToken: `session|invite|${teamId}` });
  const saveRetro = (retrospective: Record<string, unknown>, credential: Record<string, unknown>) =>
    post(`/api/team/${teamId}/retrospective/r1`, { ...credential, retrospective });
  const saveCheck = (healthCheck: Record<string, unknown>, credential: Record<string, unknown>) =>
    post(`/api/team/${teamId}/healthcheck/h1`, { ...credential, healthCheck });
  const storedRetro = () => store._teams.get(teamId)!.retrospectives.find((r: Team) => r.id === 'r1');
  const storedCheck = () => store._teams.get(teamId)!.healthChecks.find((h: Team) => h.id === 'h1');

  const retro = (overrides: Record<string, unknown> = {}) => ({
    id: 'r1', teamId: 'x', name: 'Sprint 1', date: '10.01.2026', status: 'IN_PROGRESS', phase: 'BRAINSTORM',
    columns: [{ id: 'c1', title: 'Good' }], tickets: [], groups: [], actions: [], participants: [],
    settings: { isAnonymous: false, maxVotes: 5, revealRoti: false }, happiness: {}, roti: {}, finishedUsers: [],
    closedActionsSnapshot: [], _rev: 1, ...overrides
  });
  const check = (overrides: Record<string, unknown> = {}) => ({
    id: 'h1', teamId: 'x', name: 'Health', date: '10.01.2026', status: 'IN_PROGRESS', phase: 'SURVEY',
    templateId: 'team_health_en', templateName: 'Team Health', dimensions: [{ id: 'd1', name: 'Fun' }],
    settings: { isAnonymous: false, revealRoti: false }, ratings: {}, actions: [], participants: [], roti: {}, _rev: 1, ...overrides
  });

  beforeEach(async () => {
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    store = createStore();
    registerTeamRoutes({
      app, dataStore: store, teamService: createTeamService({ dataStore: store, tokenService }), tokenService,
      mailerService: { smtpEnabled: false, mailer: null }, logService: { addServerLog: () => {} }, escapeHtml: (s: string) => s
    });
    const server = await new Promise<{ url: string; close: () => void }>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () =>
        resolve({ url: `http://127.0.0.1:${(listening.address() as AddressInfo).port}`, close: () => listening.close() }));
    });
    baseUrl = server.url;
    const created = await (await post('/api/team/create', { name: 'Persist', password: 'password123456', facilitatorEmail: 'f@example.com' })).json();
    teamId = created.team.id;
    facilitatorId = created.team.members[0].id;
    store._teams.get(teamId)!.members.push({ id: 'p1', name: 'Pat', role: 'participant' });
    // Created by the facilitator, from the Dashboard: no stored copy to judge against.
    expect((await saveRetro(retro(), seat())).status).toBe(200);
    expect((await saveCheck(check(), seat())).status).toBe(200);
    return () => server.close();
  });

  it('refuses a session whose known fields are not of the type the screens write, and stores nothing', async () => {
    for (const bad of [{ actions: 'not a list' }, { tickets: {} }, { settings: [] }, { name: 42 }, { status: null }, { roti: 'x' }]) {
      const res = await saveRetro(retro({ ...bad, _rev: 2 }), seat());
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_session' });
    }
    expect((await saveRetro([] as never, seat())).status).toBe(400);
    expect((await saveCheck(check({ ratings: 'x', _rev: 2 }), seat())).status).toBe(400);
    expect((await saveCheck(check({ dimensions: 'x', _rev: 2 }), seat())).status).toBe(400);
    expect(storedRetro()).toMatchObject({ name: 'Sprint 1', status: 'IN_PROGRESS', actions: [] });
    expect(storedCheck()).toMatchObject({ ratings: {}, dimensions: [{ id: 'd1', name: 'Fun' }] });
  });

  // A session that left out a list every screen reads without a check, or
  // held an entry that is not an object in one, was stored as sent: one POST
  // from an invitation link planted a retro whose missing `actions` threw in
  // the Dashboard's body for every member of the team (review of the lane).
  it('stores the lists and maps every screen reads, and no entry that is not an object, whoever creates the session', async () => {
    const asParticipant = { ...invited(), actorId: 'p1' };
    const created = (path: string) => store._teams.get(teamId)![path === 'retro' ? 'retrospectives' : 'healthChecks'];

    expect((await post(`/api/team/${teamId}/retrospective/r2`, { ...asParticipant, retrospective: { name: 'Sprint X' } })).status).toBe(200);
    expect(created('retro').find((r: Team) => r.id === 'r2')).toMatchObject({
      name: 'Sprint X', columns: [], tickets: [], groups: [], actions: [], finishedUsers: [], settings: {}, happiness: {}, roti: {}
    });

    const plantedRetro = {
      name: 'Sprint Y', actions: [null, 'x', { id: 'a1', text: 'Kept', done: false }], tickets: [null],
      groups: [7], columns: [[]], participants: [null, { id: 'p1', name: 'Pat' }], openActionsSnapshot: [false]
    };
    expect((await post(`/api/team/${teamId}/retrospective/r3`, { ...asParticipant, retrospective: plantedRetro })).status).toBe(200);
    expect(created('retro').find((r: Team) => r.id === 'r3')).toMatchObject({
      actions: [{ id: 'a1', text: 'Kept' }], tickets: [], groups: [], columns: [], participants: [{ id: 'p1' }], openActionsSnapshot: []
    });

    expect((await post(`/api/team/${teamId}/healthcheck/h2`, { ...asParticipant, healthCheck: { name: 'Health X' } })).status).toBe(200);
    expect(created('check').find((h: Team) => h.id === 'h2')).toMatchObject({
      dimensions: [], actions: [], finishedUsers: [], settings: {}, ratings: {}, roti: {}
    });
    const plantedCheck = { name: 'Health Y', dimensions: [null, { id: 'd1', name: 'Fun' }], ratings: { p1: null, p2: { d1: { rating: 4 } } }, actions: [3] };
    expect((await post(`/api/team/${teamId}/healthcheck/h3`, { ...asParticipant, healthCheck: plantedCheck })).status).toBe(200);
    const check3 = created('check').find((h: Team) => h.id === 'h3');
    expect(check3).toMatchObject({ dimensions: [{ id: 'd1' }], actions: [], ratings: { p2: { d1: { rating: 4 } } } });
    expect(check3.ratings).not.toHaveProperty('p1');

    // A save of a stored session is held to the same, the facilitator's too.
    const nulls = retro({ _rev: 2, actions: [null, { id: 'a2', text: 'Also kept', done: false }], tickets: [null] });
    expect((await saveRetro(nulls, { ...seat(), actorId: facilitatorId })).status).toBe(200);
    expect(storedRetro()).toMatchObject({ actions: [{ id: 'a2' }], tickets: [] });
    expect(storedRetro().actions).toHaveLength(1);
  });

  it("puts back the facilitator-only fields a participant's save changes, and keeps the rest", async () => {
    const planted = retro({
      _rev: 2, phase: 'CLOSE', status: 'CLOSED', name: 'Renamed',
      closedActionsSnapshot: [{ id: 'old', text: 'Already asked', done: true }],
      settings: { isAnonymous: false, maxVotes: 99, revealRoti: true },
      tickets: [{ id: 't1', colId: 'c1', text: 'A card', authorId: 'p1', votes: [] }]
    });
    expect((await saveRetro(planted, { ...invited(), actorId: 'p1' })).status).toBe(200);
    expect(storedRetro()).toMatchObject({
      phase: 'BRAINSTORM', status: 'IN_PROGRESS', name: 'Sprint 1', closedActionsSnapshot: [],
      settings: { maxVotes: 5, revealRoti: false },
      tickets: [{ id: 't1', text: 'A card' }]
    });

    expect((await saveCheck(check({ _rev: 2, status: 'CLOSED', dimensions: [], ratings: { p1: { d1: 3 } } }), { ...invited(), actorId: 'p1' })).status).toBe(200);
    expect(storedCheck()).toMatchObject({ status: 'IN_PROGRESS', dimensions: [{ id: 'd1', name: 'Fun' }], ratings: { p1: { d1: 3 } } });
  });

  it("lets the session's facilitator change them: the team's, the member a session names, or an older client holding the password", async () => {
    expect((await saveRetro(retro({ _rev: 2, phase: 'VOTE' }), { ...seat(), actorId: facilitatorId })).status).toBe(200);
    expect(storedRetro().phase).toBe('VOTE');
    // A client of the release before sends no actor: the password's seat is the facilitator's.
    expect((await saveRetro(retro({ _rev: 3, phase: 'DISCUSS' }), seat())).status).toBe(200);
    expect(storedRetro().phase).toBe('DISCUSS');
    // The member a session names facilitates it, with an invitation link (51.0).
    expect((await saveRetro(retro({ _rev: 4, phase: 'DISCUSS', facilitatorId: 'p1' }), { ...seat(), actorId: facilitatorId })).status).toBe(200);
    expect((await saveRetro(retro({ _rev: 5, phase: 'CLOSE', status: 'CLOSED', facilitatorId: 'p1' }), { ...invited(), actorId: 'p1' })).status).toBe(200);
    expect(storedRetro()).toMatchObject({ phase: 'CLOSE', status: 'CLOSED' });
  });

  it("never lets an invitation link act as the team's own facilitator, nor a save without an actor", async () => {
    expect((await saveRetro(retro({ _rev: 2, phase: 'VOTE' }), { ...invited(), actorId: facilitatorId })).status).toBe(200);
    expect(storedRetro().phase).toBe('BRAINSTORM');
    expect((await saveRetro(retro({ _rev: 3, phase: 'VOTE' }), invited())).status).toBe(200);
    expect(storedRetro().phase).toBe('BRAINSTORM');
  });

  it('judges a participant against the live session, which is newer than the record, and caps a revision the session never reached', async () => {
    store._sessions.set('r1', { ...retro({ phase: 'VOTE', settings: { isAnonymous: false, maxVotes: 3, revealRoti: false } }), teamId, _rev: 7 });
    const synced = retro({ _rev: 7, phase: 'VOTE', settings: { isAnonymous: false, maxVotes: 3, revealRoti: false } });
    expect((await saveRetro(synced, { ...invited(), actorId: 'p1' })).status).toBe(200);
    expect(storedRetro()).toMatchObject({ phase: 'VOTE', settings: { maxVotes: 3 }, _rev: 7 });

    expect((await saveRetro(retro({ _rev: 999, phase: 'CLOSE', status: 'CLOSED' }), { ...invited(), actorId: 'p1' })).status).toBe(200);
    expect(storedRetro()).toMatchObject({ phase: 'VOTE', status: 'IN_PROGRESS', _rev: 7 });
  });
});

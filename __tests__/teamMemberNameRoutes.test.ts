import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import { createTeamService } from '../server/services/teamService.js';
import { registerTeamRoutes } from '../server/routes/teamRoutes.js';
import { keepRenamedNames, renameMember, renameParticipant } from '../server/routes/teamMemberNameRoutes.js';
import { MEMBER_NAME_MAX_LENGTH } from '../utils/memberName.js';
import { createTeamAuthStateDouble } from './helpers/teamAuthStateDouble';

/**
 * One person's own name, written by one narrow route (AGENTS.md, *Avatars*,
 * "Your own name").
 *
 * The name lives on the member row, which `/members` replaces wholesale with
 * whatever roster a client cached. So the route dates each rename with the
 * server's clock (`nameAt`) and is the only writer of that date: `/members`
 * and `/update` keep the stored name and date over a copy that does not carry
 * exactly the stored date, and store no date a copy brings. A stale tab, or a
 * join from a roster loaded before the rename, never puts the old name back.
 * The live session the rename came from is told at once, through the session
 * compare-and-swap.
 */

type Member = { id: string; name: string; role?: string; color?: string; nameAt?: number; email?: string };
type Team = Record<string, unknown> & { id: string; name: string; passwordHash: string; members: Member[]; archivedMembers?: Member[] };
type PatchArgs = { teamId: string; sessionId: string; purpose?: string; mutate: (session: any) => any };
const makePatch = () => vi.fn(async (_args: PatchArgs): Promise<string> => 'patched');

const createMockDataStore = () => {
  const teams = new Map<string, Team>();
  const indexMap = new Map<string, string>();
  const control = { writes: 0 };

  return {
    control,
    loadTeam: async (teamId: string) => teams.get(teamId) || null,
    teamExists: async (teamId: string) => teams.has(teamId),
    loadTeamAuthState: createTeamAuthStateDouble((teamId) => teams.has(teamId)).loadTeamAuthState,
    saveTeam: async (teamId: string, teamData: Team) => {
      teams.set(teamId, structuredClone(teamData));
    },
    loadTeamSummaries: async () => Array.from(teams.values()).map((team) => ({ ...structuredClone(team) })),
    deleteTeamRecord: async (teamId: string) => {
      teams.delete(teamId);
    },
    atomicTeamUpdate: async (teamId: string, updater: (team: Team) => Team | null) => {
      const existing = teams.get(teamId);
      if (!existing) return { success: false, error: 'team_not_found' };
      const updated = updater(structuredClone(existing));
      if (!updated) return { success: true, team: existing };
      control.writes += 1;
      teams.set(teamId, structuredClone(updated));
      return { success: true, team: updated };
    },
    loadTeamIndex: async () => new Map(indexMap),
    atomicTeamIndexUpdate: async (updater: (index: Map<string, string>) => Map<string, string> | null) => {
      const next = updater(new Map(indexMap));
      if (!next) return new Map(indexMap);
      indexMap.clear();
      for (const [k, v] of next) indexMap.set(k, v);
      return new Map(indexMap);
    },
    loadGlobalSettings: async () => ({}),
    _teams: teams
  };
};

// The double's session credential: the team id behind a fixed prefix.
const prefixedTeamId = (teamId: string) => `session-${teamId}`;

const createMockTokenService = () => ({
  createSessionToken: prefixedTeamId,
  validateSessionToken: (token: string) => {
    if (typeof token !== 'string' || !token.startsWith('session-')) return null;
    return { teamId: token.slice('session-'.length), visitorId: null };
  },
  invalidateSessionToken: () => {},
  createInviteCredential: (teamId: string, epoch: number) => `invite-${teamId}-${epoch}`,
  validateInviteCredential: () => null,
  validateSuperAdminAuth: () => false
});

const listen = async (app: express.Express) =>
  new Promise<{ baseUrl: string; close: () => Promise<void> }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((res) => server.close(() => res()))
      });
    });
  });

describe('POST /api/team/:teamId/member/name', () => {
  let baseUrl: string;
  let dataStore: ReturnType<typeof createMockDataStore>;
  let liveSessionPatch: ReturnType<typeof makePatch>;
  let teamId: string;
  let otherTeamId: string;
  let sessionToken: string;
  let facilitatorId: string;

  const post = async (path: string, body: unknown) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  const rename = (body: Record<string, unknown>) => post(`/api/team/${teamId}/member/name`, { sessionToken, ...body });
  const stored = () => dataStore._teams.get(teamId) as Team;
  const row = (id: string) => stored().members.find((member) => member.id === id);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  beforeEach(async () => {
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    dataStore = createMockDataStore();
    liveSessionPatch = makePatch();
    const tokenService = createMockTokenService();
    registerTeamRoutes({
      app,
      dataStore,
      teamService: createTeamService({ dataStore, tokenService }),
      tokenService,
      mailerService: { smtpEnabled: false, mailer: null },
      logService: { addServerLog: () => {} },
      escapeHtml: (s: string) => s,
      // The registrar's default is typed from its no-op, which takes nothing.
      liveSessionPatch: liveSessionPatch as never
    });
    const server = await listen(app);
    baseUrl = server.baseUrl;

    const created = await (await post('/api/team/create', {
      name: 'Names', password: 'password123456', facilitatorEmail: 'fac@example.com'
    })).json();
    teamId = created.team.id;
    ({ sessionToken } = created);
    facilitatorId = created.team.members[0].id;
    stored().members.push({ id: 'p1', name: 'Ada', color: 'bg-rose-500', role: 'participant' });
    stored().members.push({ id: 'p2', name: 'Grace', color: 'bg-sky-500', role: 'participant' });

    const other = await (await post('/api/team/create', {
      name: 'Others', password: 'password123456', facilitatorEmail: 'other@example.com'
    })).json();
    otherTeamId = other.team.id;

    return async () => {
      await server.close();
    };
  });

  it('renames one member, dated by the server, and answers the stored name and date', async () => {
    // Only Date is pinned: the request still runs on the real timers.
    const now = 1_800_000_000_000;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    try {
      const res = await rename({ memberId: 'p1', name: 'Ada Lovelace' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(row('p1')).toEqual({ id: 'p1', name: 'Ada Lovelace', color: 'bg-rose-500', role: 'participant', nameAt: now });
      expect(body).toEqual({ success: true, name: 'Ada Lovelace', nameAt: now });
      // Nobody else's row moves.
      expect(row('p2')).toEqual({ id: 'p2', name: 'Grace', color: 'bg-sky-500', role: 'participant' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('renames the facilitator too, and accepts the team password as the credential', async () => {
    const res = await post(`/api/team/${teamId}/member/name`, { password: 'password123456', memberId: facilitatorId, name: 'Jeanne' });
    expect(res.status).toBe(200);
    expect(row(facilitatorId)!.name).toBe('Jeanne');
  });

  it('stores the name cleaned by the shared rule', async () => {
    const res = await rename({ memberId: 'p1', name: '  Ada\t‮  King ' });
    expect(res.status).toBe(200);
    expect(row('p1')!.name).toBe('Ada King');
    expect((await res.json()).name).toBe('Ada King');
  });

  it('lets a person change the case of their own name', async () => {
    const res = await rename({ memberId: 'p1', name: 'ADA' });
    expect(res.status).toBe(200);
    expect(row('p1')!.name).toBe('ADA');
  });

  // Whatever this pod's clock says: the stored date is kept in a variable and
  // the answer pinned exactly, so the test reads the clock once.
  it("never dates a rename before the one it replaces: one millisecond after a stored date ahead of this pod's clock", async () => {
    const ahead = Date.now() + 60 * 60_000;
    row('p1')!.nameAt = ahead;
    await rename({ memberId: 'p1', name: 'Ada Lovelace' });
    expect(row('p1')!.nameAt).toBe(ahead + 1);
  });

  it.each([
    ['no credential', {}],
    ['a forged token', { sessionToken: 'forged' }],
    ['another team\'s token', { sessionToken: 'session-OTHER' }],
    ['a wrong password', { sessionToken: undefined, password: 'wrong-password' }]
  ])('refuses %s with 401 and writes nothing', async (_label, credential) => {
    const body: Record<string, unknown> = { memberId: 'p1', name: 'Mallory', ...credential };
    if (body.sessionToken === 'session-OTHER') body.sessionToken = `session-${otherTeamId}`;
    const writes = dataStore.control.writes;

    const res = await post(`/api/team/${teamId}/member/name`, body);

    expect(res.status).toBe(401);
    expect(dataStore.control.writes).toBe(writes);
    expect(row('p1')!.name).toBe('Ada');
    expect(liveSessionPatch).not.toHaveBeenCalled();
  });

  it.each([
    ['no member id', undefined],
    ['a member id that is not a string', 7],
    ['an empty member id', ''],
    ['__proto__', '__proto__'],
    ['a member id far too long', 'p'.repeat(65)]
  ])('refuses %s with 400 invalid_member and writes nothing', async (_label, memberId) => {
    const writes = dataStore.control.writes;
    const res = await rename({ memberId, name: 'Ada Lovelace' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_member' });
    expect(dataStore.control.writes).toBe(writes);
  });

  it.each([
    ['no name at all', undefined],
    ['an empty name', ''],
    ['spaces only', '   '],
    ['nothing but invisible characters', '‮\u0000﻿'],
    ['a name that is not text', 42],
    ['a list', ['Ada']],
    ['a name too long', 'a'.repeat(MEMBER_NAME_MAX_LENGTH + 1)]
  ])('refuses %s with 400 invalid_name and writes nothing', async (_label, name) => {
    const writes = dataStore.control.writes;
    const body: Record<string, unknown> = { memberId: 'p1' };
    if (name !== undefined) body.name = name;
    const res = await rename(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_name' });
    expect(dataStore.control.writes).toBe(writes);
    expect(row('p1')!.name).toBe('Ada');
  });

  // The name is on the member row: there is nothing to rename without one.
  it('refuses a member the team does not list with 404, an archived one included', async () => {
    stored().archivedMembers = [{ id: 'gone', name: 'Gone', role: 'participant' }];
    const writes = dataStore.control.writes;

    for (const memberId of ['nobody', 'gone']) {
      const res = await rename({ memberId, name: 'Someone' });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'member_not_found' });
    }
    expect(dataStore.control.writes).toBe(writes);
  });

  // The participants panel lists each name once (sessionRoster.ts →
  // sessionParticipants): a second person under a listed name would vanish.
  it('refuses a name another member holds with 409, whatever its case, a facilitator\'s included', async () => {
    const writes = dataStore.control.writes;
    for (const name of ['grace', ' GRACE ', stored().members[0].name.toUpperCase()]) {
      const res = await rename({ memberId: 'p1', name });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'name_taken' });
    }
    expect(dataStore.control.writes).toBe(writes);
    expect(row('p1')!.name).toBe('Ada');
  });

  // A session never drops a participant, so a former member stays listed in
  // it: their name, taken by someone else, would hide one of the two rows.
  it('refuses a name an archived member holds, as taken', async () => {
    stored().archivedMembers = [{ id: 'p9', name: 'Linus', role: 'participant' }];
    const writes = dataStore.control.writes;

    const res = await rename({ memberId: 'p1', name: ' LINUS ' });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'name_taken' });
    expect(dataStore.control.writes).toBe(writes);
    expect(row('p1')!.name).toBe('Ada');
  });

  it('carries the new name into the live session it came from, after the answer', async () => {
    const res = await rename({ memberId: 'p1', name: 'Ada Lovelace', sessionId: 'retro-1' });
    expect(res.status).toBe(200);
    const { nameAt } = await res.json();

    await settle();
    expect(liveSessionPatch).toHaveBeenCalledTimes(1);
    const [{ teamId: patchedTeam, sessionId, purpose, mutate }] = liveSessionPatch.mock.calls[0];
    expect(patchedTeam).toBe(teamId);
    expect(sessionId).toBe('retro-1');
    expect(purpose).toBe('Name');

    const live = {
      id: 'retro-1',
      teamId,
      participants: [{ id: 'p1', name: 'Ada', color: 'bg-rose-500', avatar: 'fox' }, { id: 'p2', name: 'Grace' }]
    };
    const next = mutate(live);
    expect(next.participants).toEqual([
      { id: 'p1', name: 'Ada Lovelace', nameAt, color: 'bg-rose-500', avatar: 'fox' },
      { id: 'p2', name: 'Grace' }
    ]);
    // Pure: the state it was shown is left as it was.
    expect(live.participants[0].name).toBe('Ada');
  });

  it('carries nothing into a session when none, or no session id, was named', async () => {
    expect((await rename({ memberId: 'p1', name: 'Ada Lovelace' })).status).toBe(200);
    expect((await rename({ memberId: 'p1', name: 'Ada King', sessionId: 42 })).status).toBe(200);
    expect((await rename({ memberId: 'p1', name: 'Ada Byron', sessionId: 's'.repeat(129) })).status).toBe(200);
    await settle();
    expect(liveSessionPatch).not.toHaveBeenCalled();
  });

  it('answers the rename even when the live session cannot be told', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    liveSessionPatch.mockRejectedValueOnce(new Error('store down'));

    const res = await rename({ memberId: 'p1', name: 'Ada Lovelace', sessionId: 'retro-1' });

    expect(res.status).toBe(200);
    await settle();
    expect(row('p1')!.name).toBe('Ada Lovelace');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  // CodeQL js/missing-rate-limiting: pinned, since a limiter a later refactor
  // drops would otherwise leave every other test green. Its code is also a
  // contract with the client, which takes it as final (dataService.ts,
  // NAME_FINAL_REFUSALS).
  it('refuses the 301st rename within a minute, with the code the client takes as final', async () => {
    const statuses: number[] = [];
    let last: Response | null = null;
    for (let i = 0; i < 301; i += 1) {
      last = await rename({ memberId: 'p1', name: `Ada ${i}` });
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 300)).not.toContain(429);
    expect(statuses[300]).toBe(429);
    expect(await last!.json()).toMatchObject({ error: 'too_many_requests' });
  }, 30_000);

  describe('the stale writers of the roster', () => {
    it('a /members post from a roster loaded before the rename keeps the new name and its date', async () => {
      const staleRoster = structuredClone(stored().members);
      await rename({ memberId: 'p1', name: 'Ada Lovelace' });
      const renamed = structuredClone(row('p1'));

      // A join from a roster loaded before the rename: everyone it held, and one more.
      const joined = [...staleRoster, { id: 'p3', name: 'Linus', role: 'participant' }];
      expect((await post(`/api/team/${teamId}/members`, { sessionToken, members: joined })).status).toBe(200);

      expect(row('p1')).toEqual(renamed);
      expect(row('p3')!.name).toBe('Linus');
    });

    it('a copy holding an older date than the stored one keeps the stored name too', async () => {
      await rename({ memberId: 'p1', name: 'Ada Lovelace' });
      const first = structuredClone(row('p1'));
      const copy = structuredClone(stored().members);
      await rename({ memberId: 'p1', name: 'Ada King' });

      expect((await post(`/api/team/${teamId}/members`, { sessionToken, members: copy })).status).toBe(200);

      expect(row('p1')!.name).toBe('Ada King');
      expect(row('p1')!.nameAt).toBeGreaterThan(first!.nameAt!);
    });

    // The Dashboard's member edit sends the row it holds, with the date it
    // read: a copy as new as the stored one is the latest word, as before.
    it('a copy holding the stored date carries its own name, as a Dashboard edit always has', async () => {
      await rename({ memberId: 'p1', name: 'Ada Lovelace' });
      const fresh = structuredClone(stored().members).map((member: Member) =>
        member.id === 'p1' ? { ...member, name: 'Ada (Dashboard)' } : member
      );

      expect((await post(`/api/team/${teamId}/members`, { sessionToken, members: fresh })).status).toBe(200);

      expect(row('p1')!.name).toBe('Ada (Dashboard)');
    });

    it('a member archived from a stale roster keeps the new name in the archived list', async () => {
      const staleRoster = structuredClone(stored().members);
      await rename({ memberId: 'p1', name: 'Ada Lovelace' });

      const remaining = staleRoster.filter((member: Member) => member.id !== 'p1');
      const archived = staleRoster.filter((member: Member) => member.id === 'p1');
      expect((await post(`/api/team/${teamId}/members`, { sessionToken, members: remaining, archivedMembers: archived })).status).toBe(200);

      expect(row('p1')).toBeUndefined();
      expect(stored().archivedMembers!.find((member) => member.id === 'p1')!.name).toBe('Ada Lovelace');
    });
  });

  // Only this route dates a name. Every client writes the roster, so a date a
  // copy carries is data: stored, it would outrank the member's own rename,
  // here and in every live session (participantNameGuard.js trusts the rows).
  describe('a date the route never wrote', () => {
    const PLANTED = Number.MAX_SAFE_INTEGER;
    const withRow = (members: Member[], id: string, patch: Partial<Member>) =>
      members.map((member) => (member.id === id ? { ...member, ...patch } : member));

    it('is not stored by /members on a row the store never dated, which still takes the name', async () => {
      const planted = withRow(structuredClone(stored().members), 'p1', { name: 'Planted', nameAt: PLANTED });

      expect((await post(`/api/team/${teamId}/members`, { sessionToken, members: planted })).status).toBe(200);

      expect(row('p1')).toEqual({ id: 'p1', name: 'Planted', color: 'bg-rose-500', role: 'participant' });
    });

    it('never outlasts the member\'s own rename, however often a cached roster carries it', async () => {
      const planted = withRow(structuredClone(stored().members), 'p1', { name: 'Planted', nameAt: PLANTED });
      await post(`/api/team/${teamId}/members`, { sessionToken, members: planted });
      await rename({ memberId: 'p1', name: 'Ada King' });
      const renamed = structuredClone(row('p1'));

      for (let i = 0; i < 2; i += 1) {
        expect((await post(`/api/team/${teamId}/members`, { sessionToken, members: planted })).status).toBe(200);
      }

      expect(renamed!.name).toBe('Ada King');
      expect(row('p1')).toEqual(renamed);
    });

    it('is not taken by /members from a copy dated after the stored date', async () => {
      await rename({ memberId: 'p1', name: 'Ada Lovelace' });
      const renamed = structuredClone(row('p1'));
      const ahead = withRow(structuredClone(stored().members), 'p1', { name: 'Ada B', nameAt: renamed!.nameAt! + 1 });

      expect((await post(`/api/team/${teamId}/members`, { sessionToken, members: ahead })).status).toBe(200);

      expect(row('p1')).toEqual(renamed);
    });

    it('is not stored by /update either, in either member list', async () => {
      await rename({ memberId: 'p2', name: 'Grace Hopper' });
      const renamed = structuredClone(row('p2'));
      const members = withRow(
        withRow(structuredClone(stored().members), 'p1', { name: 'Via Update', nameAt: PLANTED - 1 }),
        'p2',
        { name: 'Grace H', nameAt: PLANTED }
      );
      const archivedMembers = [{ id: 'p9', name: 'Former', role: 'participant', nameAt: PLANTED }];

      const res = await post(`/api/team/${teamId}/update`, { sessionToken, updates: { members, archivedMembers } });

      expect(res.status).toBe(200);
      expect(row('p1')).toEqual({ id: 'p1', name: 'Via Update', color: 'bg-rose-500', role: 'participant' });
      expect(row('p2')).toEqual(renamed);
      expect(stored().archivedMembers).toEqual([{ id: 'p9', name: 'Former', role: 'participant' }]);
    });

    // Value: protects=/update with one member list keeps a renamed name and leaves the other list, and /update with neither keeps both; fails_when=/update guard applies to the wrong list or drops dates; why_new=only the both-lists undated case was tested; seam=none; no_claim=in-memory store double stands in for the database
    it('keeps the new name when /update carries only the active list, and leaves the archived list as stored', async () => {
      stored().archivedMembers = [{ id: 'p9', name: 'Former', role: 'participant' }];
      const staleRoster = structuredClone(stored().members);
      await rename({ memberId: 'p1', name: 'Ada Lovelace' });
      const renamed = structuredClone(row('p1'));

      expect((await post(`/api/team/${teamId}/update`, { sessionToken, updates: { members: staleRoster } })).status).toBe(200);
      expect(row('p1')).toEqual(renamed);
      expect(stored().archivedMembers).toEqual([{ id: 'p9', name: 'Former', role: 'participant' }]);

      expect((await post(`/api/team/${teamId}/update`, { sessionToken, updates: { name: 'Renamed Team' } })).status).toBe(200);
      expect(row('p1')).toEqual(renamed);
    });

    it('keeps the new name when /update carries only the archived list, from a roster loaded before the rename', async () => {
      const staleRow = structuredClone(stored().members.find((member) => member.id === 'p1'));
      await rename({ memberId: 'p1', name: 'Ada Lovelace' });
      const renamed = structuredClone(row('p1'));

      expect((await post(`/api/team/${teamId}/update`, { sessionToken, updates: { archivedMembers: [staleRow] } })).status).toBe(200);

      expect(stored().archivedMembers).toEqual([renamed]);
      expect(row('p1')).toEqual(renamed);
    });
  });
});

describe('renameMember', () => {
  const team = { id: 't', members: [{ id: 'a', name: 'Ada' }, { id: 'g', name: 'Grace', nameAt: 5 }] };

  it('answers a new team, a new list and a new row, and leaves what it was shown', () => {
    const result = renameMember(team, 'a', 'Ada Lovelace', 1000);
    expect(result).toEqual({
      team: { id: 't', members: [{ id: 'a', name: 'Ada Lovelace', nameAt: 1000 }, { id: 'g', name: 'Grace', nameAt: 5 }] },
      name: 'Ada Lovelace',
      nameAt: 1000
    });
    expect(team.members[0]).toEqual({ id: 'a', name: 'Ada' });
  });

  it('dates a rename after a stored date ahead of the clock, and by the clock past the last exact number', () => {
    expect(renameMember(team, 'g', 'Grace Hopper', 2)).toMatchObject({ nameAt: 6 });
    const edge = { id: 't', members: [{ id: 'a', name: 'Ada', nameAt: Number.MAX_SAFE_INTEGER }] };
    expect(renameMember(edge, 'a', 'Ada Lovelace', 1000)).toMatchObject({ nameAt: 1000 });
  });

  it('answers an error code for a member it does not list, or a name another holds', () => {
    expect(renameMember(team, 'x', 'Xavier', 1)).toEqual({ error: 'member_not_found' });
    expect(renameMember(team, 'a', 'grace', 1)).toEqual({ error: 'name_taken' });
    expect(renameMember({ id: 't' }, 'a', 'Ada', 1)).toEqual({ error: 'member_not_found' });
  });

  it('answers name_taken for a name an archived member holds, and reads that list as data', () => {
    const withArchived = { id: 't', members: [{ id: 'a', name: 'Ada' }], archivedMembers: [{ id: 'b', name: 'Bob' }] };
    expect(renameMember(withArchived, 'a', 'bob', 1)).toEqual({ error: 'name_taken' });
    expect(renameMember({ ...withArchived, archivedMembers: 'nobody' }, 'a', 'Bob', 1)).toMatchObject({ name: 'Bob', nameAt: 1 });
  });
});

describe('renameParticipant', () => {
  const now = 1_000_000;

  it('answers null when there is nothing to change', () => {
    expect(renameParticipant(null, 'a', 'Ada', 5, now)).toBeNull();
    expect(renameParticipant({ participants: 'nobody' }, 'a', 'Ada', 5, now)).toBeNull();
    // Nobody is added here: the roster lists whoever joins.
    expect(renameParticipant({ participants: [{ id: 'g', name: 'Grace' }] }, 'a', 'Ada', 5, now)).toBeNull();
    expect(renameParticipant({ participants: [{ id: 'a', name: 'Ada', nameAt: 5 }] }, 'a', 'Ada', 5, now)).toBeNull();
  });

  // Two renames' patches can land out of order: the later one is kept.
  it('keeps a copy renamed later than this rename', () => {
    expect(renameParticipant({ participants: [{ id: 'a', name: 'Ada King', nameAt: 9 }] }, 'a', 'Ada', 5, now)).toBeNull();
  });

  // The roster rule renames a row and keeps its date (sessionRoster.ts): a
  // copy under this rename's own date but another name is put right.
  it('puts this rename back on a copy that carries its date under another name', () => {
    const session = { participants: [{ id: 'a', name: 'Old', nameAt: 5 }] };
    expect(renameParticipant(session, 'a', 'Ada', 5, now)!.participants).toEqual([{ id: 'a', name: 'Ada', nameAt: 5 }]);
  });

  // A participant entry is data every client writes, its date included. A
  // date far ahead of both the clock and this rename is not one the route
  // wrote, and kept every later rename out of the session.
  it('replaces a date far ahead of the clock that the route never wrote', () => {
    const planted = { participants: [{ id: 'a', name: 'Mallory', nameAt: now + 24 * 60 * 60_000 }] };
    expect(renameParticipant(planted, 'a', 'Ada', now - 10, now)!.participants).toEqual([{ id: 'a', name: 'Ada', nameAt: now - 10 }]);
  });

  it('skips an entry that is not a person, and reads the list as data', () => {
    const session = { participants: [null, 'a', { id: 'a', name: 'Ada' }] };
    expect(renameParticipant(session, 'a', 'Ada L', 5, now)!.participants).toEqual([null, 'a', { id: 'a', name: 'Ada L', nameAt: 5 }]);
  });
});

describe('keepRenamedNames', () => {
  const stored = [{ id: 'a', name: 'Ada Lovelace', nameAt: 10 }, { id: 'g', name: 'Grace' }];

  it('keeps the stored name and date over a copy without a date or with an older one', () => {
    expect(keepRenamedNames([{ id: 'a', name: 'Ada', color: 'c' }], stored)).toEqual([{ id: 'a', name: 'Ada Lovelace', nameAt: 10, color: 'c' }]);
    expect(keepRenamedNames([{ id: 'a', name: 'Ada', nameAt: 9 }], stored)).toEqual([{ id: 'a', name: 'Ada Lovelace', nameAt: 10 }]);
  });

  // The Dashboard's member edit sends the row it holds, the stored date included.
  it('carries a copy holding exactly the stored date as it was sent', () => {
    const same = [{ id: 'a', name: 'Ada (Dashboard)', nameAt: 10 }];
    expect(keepRenamedNames(same, stored)).toBe(same);
  });

  // Only /member/name dates a name: a later date is not one it wrote.
  it('keeps the stored name and date over a copy dated after them', () => {
    expect(keepRenamedNames([{ id: 'a', name: 'Ada B', nameAt: 11 }], stored)).toEqual([{ id: 'a', name: 'Ada Lovelace', nameAt: 10 }]);
    expect(keepRenamedNames([{ id: 'a', name: 'Ada B', nameAt: Number.MAX_SAFE_INTEGER }], stored))
      .toEqual([{ id: 'a', name: 'Ada Lovelace', nameAt: 10 }]);
  });

  it('takes the name of a row the stored record never dated, and no date with it', () => {
    expect(keepRenamedNames([{ id: 'g', name: 'G', nameAt: 99 }, { id: 'new', name: 'New', nameAt: 5, color: 'c' }], stored))
      .toEqual([{ id: 'g', name: 'G' }, { id: 'new', name: 'New', color: 'c' }]);
    expect(keepRenamedNames([{ id: 'g', name: 'G', nameAt: 99 }], [])).toEqual([{ id: 'g', name: 'G' }]);
    expect(keepRenamedNames([{ id: 'g', name: 'G', nameAt: null }] as never, 'no rows' as never)).toEqual([{ id: 'g', name: 'G' }]);
  });

  // Value: protects=a member stored in both lists keeps the later-dated name of the two; fails_when=the latest-date pick in keepRenamedNames is inverted or takes the first row seen; why_new=every other case stores one dated row per id; seam=none; no_claim=none beyond protects
  it('keeps the later-dated name when both stored lists hold the member', () => {
    const both = [{ id: 'a', name: 'Ada (old)', nameAt: 5 }, { id: 'a', name: 'Ada Lovelace', nameAt: 10 }];
    expect(keepRenamedNames([{ id: 'a', name: 'Ada' }], both)).toEqual([{ id: 'a', name: 'Ada Lovelace', nameAt: 10 }]);
    expect(keepRenamedNames([{ id: 'a', name: 'Ada' }], [...both].reverse())).toEqual([{ id: 'a', name: 'Ada Lovelace', nameAt: 10 }]);
  });

  it('leaves rows the stored record never dated, and anything that is not a row, as they came', () => {
    const rows = [{ id: 'g', name: 'G' }, { id: 'new', name: 'New' }, null, 'x', { name: 'no id' }];
    expect(keepRenamedNames(rows as never, stored)).toEqual(rows);
    expect(keepRenamedNames('not a list' as never, stored)).toBe('not a list');
    expect(keepRenamedNames(rows as never, 'no rows' as never)).toEqual(rows);
  });
});

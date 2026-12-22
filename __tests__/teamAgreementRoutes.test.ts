import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import { createTeamService } from '../server/services/teamService.js';
import { registerTeamRoutes } from '../server/routes/teamRoutes.js';
import { AGREEMENTS_MAX_ACTIVE, AGREEMENT_SOURCE_NAME_MAX_LENGTH, AGREEMENT_TEXT_MAX_LENGTH } from '../utils/agreements.js';
import { createTeamAuthStateDouble } from './helpers/teamAuthStateDouble';

// Half a surrogate pair, which PostgreSQL's `::jsonb` refuses.
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/**
 * The team's agreements are written by their own routes only (AGENTS.md,
 * *Team agreements*): a facilitator credential, one atomic team update per
 * write, input checked, and the team's live sessions told afterwards through
 * the session compare-and-swap. `/update` never replaces the list.
 */

type Agreement = { id: string; text: string; createdAt: number; archivedAt?: number; updatedAt?: number; source?: Record<string, unknown> };
type Team = Record<string, unknown> & { id: string; members: { id: string; role?: string }[]; agreements?: Agreement[]; retrospectives: Record<string, unknown>[]; healthChecks?: Record<string, unknown>[] };
type PatchArgs = { teamId: string; sessionId: string; purpose?: string; mutate: (session: any) => any };

const createMockDataStore = () => {
  const teams = new Map<string, Team>();
  const indexMap = new Map<string, string>();
  return {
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

// The double's session credential says which door it came through, as the
// real token's `via` claim does, and for single sign-on the link's `role`.
const tokenFor = (teamId: string, via: string, role = 'none') => `session|${via}|${teamId}|${role}`;
const createMockTokenService = () => ({
  createSessionToken: (teamId: string, _visitorId: unknown, options: { via?: string; role?: string } = {}) =>
    tokenFor(teamId, options.via ?? 'none', options.role ?? 'none'),
  validateSessionToken: (token: string) => {
    if (typeof token !== 'string' || !token.startsWith('session|')) return null;
    const [, via, teamId, role] = token.split('|');
    return { teamId, visitorId: null, via: via === 'none' ? null : via, role: role === 'none' ? null : role };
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

describe('the team agreement routes', () => {
  let baseUrl: string;
  let dataStore: ReturnType<typeof createMockDataStore>;
  let liveSessionPatch: ReturnType<typeof vi.fn>;
  let teamId: string;
  let facilitatorId: string;

  const post = async (path: string, body: unknown) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  const asFacilitator = (via = 'team-password') => ({ sessionToken: tokenFor(teamId, via) });
  const write = (action: string, body: Record<string, unknown>, credential: Record<string, unknown> = asFacilitator()) =>
    post(`/api/team/${teamId}/agreements/${action}`, { ...credential, ...body });
  const stored = () => dataStore._teams.get(teamId) as Team;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  beforeEach(async () => {
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    dataStore = createMockDataStore();
    liveSessionPatch = vi.fn(async (_args: PatchArgs) => 'patched');
    const tokenService = createMockTokenService();
    registerTeamRoutes({
      app,
      dataStore,
      teamService: createTeamService({ dataStore, tokenService }),
      tokenService,
      mailerService: { smtpEnabled: false, mailer: null },
      logService: { addServerLog: () => {} },
      escapeHtml: (s: string) => s,
      liveSessionPatch: liveSessionPatch as never
    });
    const server = await listen(app);
    baseUrl = server.baseUrl;

    const created = await (await post('/api/team/create', {
      name: 'Agreements', password: 'password123456', facilitatorEmail: 'fac@example.com'
    })).json();
    teamId = created.team.id;
    facilitatorId = created.team.members[0].id;
    stored().members.push({ id: 'p1', role: 'participant' });
    stored().retrospectives.push({ id: 'retro-1', teamId, name: 'Sprint 12', status: 'IN_PROGRESS', facilitatorId: 'p1' });
    stored().retrospectives.push({ id: 'retro-0', teamId, name: 'Sprint 11', status: 'CLOSED' });
    stored().healthChecks = [{ id: 'hc-1', teamId, name: 'Health Q3', status: 'IN_PROGRESS' }];

    return async () => {
      await server.close();
    };
  });

  it('adds an agreement with the facilitator password, and answers the whole list', async () => {
    const res = await write('add', { text: '  Cameras on  in planning ' }, { password: 'password123456' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.agreement).toMatchObject({ text: 'Cameras on in planning' });
    expect(body.agreement.id).toMatch(/^agr_[A-Za-z0-9_-]+$/);
    expect(typeof body.agreement.createdAt).toBe('number');
    expect(body.agreement.source).toBeUndefined();
    expect(body.agreements).toEqual([body.agreement]);
    expect(stored().agreements).toEqual([body.agreement]);
  });

  it('accepts the facilitator seat\'s tokens and refuses an invitation link\'s', async () => {
    expect((await write('add', { text: 'One' }, asFacilitator('team-password'))).status).toBe(200);
    expect((await write('add', { text: 'Two' }, asFacilitator('sso'))).status).toBe(200);
    const invited = await write('add', { text: 'Three', actorId: facilitatorId }, asFacilitator('invite'));
    expect(invited.status).toBe(403);
    expect(await invited.json()).toEqual({ error: 'agreements_forbidden' });
    expect((await write('add', { text: 'Four' }, asFacilitator('none'))).status).toBe(403);
    expect((await write('add', { text: 'Five' }, {})).status).toBe(401);
    expect(stored().agreements?.map((a) => a.text)).toEqual(['One', 'Two']);
  });

  it("tells a single sign-on participant's token from the facilitator's", async () => {
    const asSso = (role?: string) => ({ sessionToken: tokenFor(teamId, 'sso', role) });
    expect((await write('add', { text: 'Facilitator link' }, asSso('facilitator'))).status).toBe(200);
    // A token of the release before names no role: it keeps its meaning,
    // the facilitator seat, until it expires.
    expect((await write('add', { text: 'Older token' }, asSso())).status).toBe(200);
    const participant = await write('add', { text: 'Participant link' }, asSso('participant'));
    expect(participant.status).toBe(403);
    expect(await participant.json()).toEqual({ error: 'agreements_forbidden' });
    // Like an invitation link: the session's named facilitator adds from it.
    expect((await write('add', { text: 'Named', actorId: 'p1', sessionId: 'retro-1' }, asSso('participant'))).status).toBe(200);
    expect(stored().agreements?.map((a) => a.text)).toEqual(['Facilitator link', 'Older token', 'Named']);
  });

  it('lets the member a session names as its facilitator add from that session, with an invitation link', async () => {
    const res = await write('add', { text: 'Rotate the note taker', actorId: 'p1', sessionId: 'retro-1' }, asFacilitator('invite'));
    expect(res.status).toBe(200);
    const { agreement } = await res.json();
    expect(agreement.source).toEqual({ kind: 'retrospective', id: 'retro-1', name: 'Sprint 12' });
    // Another member, or the same member in a session that names nobody, is refused.
    expect((await write('add', { text: 'x', actorId: facilitatorId, sessionId: 'retro-1' }, asFacilitator('invite'))).status).toBe(403);
    expect((await write('add', { text: 'x', actorId: 'p1', sessionId: 'retro-0' }, asFacilitator('invite'))).status).toBe(403);
    expect((await write('archive', { agreementId: agreement.id, actorId: 'p1' }, asFacilitator('invite'))).status).toBe(403);
  });

  it("lets the session's named facilitator only add: editing, archiving, restoring and deleting stay the facilitator seat's", async () => {
    // The member a session names may hold an invitation link, and the record's
    // entry naming them is written by any team token: from a session, they add
    // what the session decided, and change nothing the team already holds.
    const { agreement } = await (await write('add', { text: 'Keep it short' })).json();
    const fromSession = { actorId: 'p1', sessionId: 'retro-1' };
    for (const [action, body] of [
      ['edit', { agreementId: agreement.id, text: 'Changed' }],
      ['archive', { agreementId: agreement.id }],
      ['restore', { agreementId: agreement.id }],
      ['delete', { agreementId: agreement.id }]
    ] as const) {
      const refused = await write(action, { ...body, ...fromSession }, asFacilitator('invite'));
      expect(refused.status, action).toBe(403);
      expect(await refused.json(), action).toEqual({ error: 'agreements_forbidden' });
    }
    expect(stored().agreements).toEqual([agreement]);
    // The seat still does all of it.
    expect((await write('archive', { agreementId: agreement.id })).status).toBe(200);
    expect((await write('restore', { agreementId: agreement.id })).status).toBe(200);
    expect((await write('delete', { agreementId: agreement.id })).status).toBe(200);
  });

  it('remembers the health check an agreement comes from, and the session a new one names when the record lacks it', async () => {
    const fromCheck = await (await write('add', { text: 'Ask for help early', sessionId: 'hc-1' })).json();
    expect(fromCheck.agreement.source).toEqual({ kind: 'healthcheck', id: 'hc-1', name: 'Health Q3' });
    const unsaved = await (await write('add', { text: 'Timebox', sessionId: 'retro-new', sessionKind: 'retrospective', sessionName: 'Fresh' })).json();
    expect(unsaved.agreement.source).toEqual({ kind: 'retrospective', id: 'retro-new', name: 'Fresh' });
    expect((await write('add', { text: 'x', sessionId: 'retro-new', sessionKind: 'party' })).status).toBe(400);
  });

  // PostgreSQL's ::jsonb refuses a lone surrogate and a NUL escape, and one
  // such row fails every read that projects the records (the login picker for
  // every team): nothing an agreement stores may hold either
  // (docs/agents/data-persistence.md, utils/textCut.js).
  it('stores the source session name cut whole and cleaned, and never half an emoji in the text', async () => {
    const longName = `${'n'.repeat(AGREEMENT_SOURCE_NAME_MAX_LENGTH - 1)}\ud83d\ude00 and the rest`;
    stored().retrospectives.push({ id: 'retro-long', teamId, name: longName, status: 'IN_PROGRESS' });
    const fromLong = await (await write('add', { text: 'Long names happen', sessionId: 'retro-long' })).json();
    expect(fromLong.agreement.source.name).toBe('n'.repeat(AGREEMENT_SOURCE_NAME_MAX_LENGTH - 1));

    const unsaved = await (await write('add', {
      text: 'Half \ud83d an emoji',
      sessionId: 'retro-unsaved',
      sessionKind: 'retrospective',
      sessionName: 'Fresh\u0000 start\ud83d'
    })).json();
    expect(unsaved.agreement.source.name).toBe('Fresh start');
    expect(unsaved.agreement.text).toBe('Half an emoji');

    const record = JSON.stringify(stored().agreements);
    expect(record.includes('\\u0000'), 'a NUL escape stored').toBe(false);
    expect(/\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f])/i.test(record), 'a lone surrogate stored').toBe(false);
    expect(stored().agreements?.some((entry) => LONE_SURROGATE.test(entry.text) || LONE_SURROGATE.test(String(entry.source?.name ?? '')))).toBe(false);
  });

  // The client re-sends a write whose answer it lost (a dropped connection, a
  // proxy's 502 while a pod drains: postAcrossRolloutFor), which may follow a
  // write the server made. An add carries one request id for all its sends.
  it('makes an add once per request id, however often it is sent, even at the limit', async () => {
    const first = await (await write('add', { text: 'Cameras on', requestId: 'req_1' })).json();
    const again = await write('add', { text: 'Cameras on', requestId: 'req_1' });
    expect(again.status).toBe(200);
    expect((await again.json()).agreement).toEqual(first.agreement);
    expect(stored().agreements).toEqual([first.agreement]);
    expect(first.agreement.requestId).toBe('req_1');

    const other = await (await write('add', { text: 'Cameras on', requestId: 'req_2' })).json();
    expect(other.agreement.id).not.toBe(first.agreement.id);
    expect(stored().agreements).toHaveLength(2);

    for (let index = 0; index < 48; index += 1) {
      expect((await write('add', { text: `Rule ${index}` })).status).toBe(200);
    }
    expect((await write('add', { text: 'One more' })).status).toBe(409);
    const late = await write('add', { text: 'Cameras on', requestId: 'req_1' });
    expect(late.status).toBe(200);
    expect((await late.json()).agreement).toEqual(first.agreement);

    for (const requestId of ['', 'has space', 'x'.repeat(65), 7]) {
      expect((await write('add', { text: 'Bad id', requestId })).status, String(requestId)).toBe(400);
    }
  });

  it('accepts a proposal once, however often it is sent, and records the decision in the session', async () => {
    const first = await (await write('add', { text: 'No laptops', sessionId: 'retro-1', proposalId: 'prop-1' })).json();
    const again = await (await write('add', { text: 'No laptops', sessionId: 'retro-1', proposalId: 'prop-1' })).json();
    expect(again.agreement).toEqual(first.agreement);
    expect(stored().agreements).toHaveLength(1);
    expect(first.agreement.source).toEqual({ kind: 'retrospective', id: 'retro-1', name: 'Sprint 12', proposalId: 'prop-1' });

    await settle();
    const call = liveSessionPatch.mock.calls.map(([args]) => args as PatchArgs).find((args) => args.sessionId === 'retro-1');
    expect(call).toBeDefined();
    const patched = call!.mutate({ id: 'retro-1', teamId, agreementDecisions: { other: { status: 'rejected' } } });
    expect(patched.agreementDecisions).toEqual({ other: { status: 'rejected' }, 'prop-1': { status: 'accepted', agreementId: first.agreement.id } });
    expect(patched.teamAgreements).toEqual([first.agreement]);
  });

  it('tells every session in progress, and leaves a session that already shows the list alone', async () => {
    const { agreements } = await (await write('add', { text: 'Start on time' })).json();
    await settle();
    const sessions = liveSessionPatch.mock.calls.map(([args]) => (args as PatchArgs).sessionId).sort();
    expect(sessions).toEqual(['hc-1', 'retro-1']);
    const call = liveSessionPatch.mock.calls[0][0] as PatchArgs;
    expect(call.mutate({ id: call.sessionId, teamAgreements: agreements })).toBeNull();
  });

  it('tells the newest health check in progress, whatever retrospectives a record still holds in progress', async () => {
    // Both lists are newest first. Ten retrospectives left in progress (never
    // closed) must not take every place a running health check needs.
    for (let i = 0; i < 10; i++) stored().retrospectives.unshift({ id: `stale-${i}`, teamId, name: `Old ${i}`, status: 'IN_PROGRESS' });
    await write('add', { text: 'Ask early' });
    await settle();
    const told = liveSessionPatch.mock.calls.map(([args]) => (args as PatchArgs).sessionId);
    expect(told).toContain('hc-1');
    expect(told).toContain('stale-9');
  });

  it('edits, archives, restores and deletes', async () => {
    const { agreement } = await (await write('add', { text: 'Be kind' })).json();
    const edited = await (await write('edit', { agreementId: agreement.id, text: 'Be kind, always' })).json();
    expect(edited.agreement).toMatchObject({ id: agreement.id, text: 'Be kind, always' });
    expect(typeof edited.agreement.updatedAt).toBe('number');

    const archived = await (await write('archive', { agreementId: agreement.id })).json();
    expect(typeof archived.agreement.archivedAt).toBe('number');
    const restored = await (await write('restore', { agreementId: agreement.id })).json();
    expect(restored.agreement.archivedAt).toBeUndefined();

    const deleted = await write('delete', { agreementId: agreement.id });
    expect(deleted.status).toBe(200);
    expect((await deleted.json()).agreements).toEqual([]);
    expect(stored().agreements).toEqual([]);
  });

  it('answers a delete sent again, once its answer was lost, with the list rather than an error', async () => {
    const { agreement } = await (await write('add', { text: 'Be kind' })).json();
    const { agreement: kept } = await (await write('add', { text: 'Start on time' })).json();
    expect((await write('delete', { agreementId: agreement.id })).status).toBe(200);

    const again = await write('delete', { agreementId: agreement.id });
    expect(again.status).toBe(200);
    const body = await again.json();
    expect(body).toEqual({ success: true, agreements: [kept] });
    expect(stored().agreements).toEqual([kept]);
  });

  it('checks every input', async () => {
    expect(await (await write('add', { text: '   ' })).json()).toEqual({ error: 'invalid_text' });
    expect((await write('add', { text: 'a'.repeat(AGREEMENT_TEXT_MAX_LENGTH + 1) })).status).toBe(400);
    expect((await write('add', { text: 'ok', proposalId: 'bad id' })).status).toBe(400);
    expect((await write('add', { text: 'ok', proposalId: 'p1' })).status).toBe(400);
    expect((await write('edit', { agreementId: 'no such', text: 'x' })).status).toBe(400);
    const missing = await write('edit', { agreementId: 'agr_missing', text: 'x' });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'agreement_not_found' });
    expect((await write('archive', { agreementId: 42 })).status).toBe(400);
    expect(stored().agreements ?? []).toEqual([]);
  });

  it('refuses a session id holding a control character or half a character, which PostgreSQL could not read back', async () => {
    // Stored as the agreement's source id: `value::jsonb` refuses the escapes
    // Node writes for a NUL and a lone surrogate, and one such team row fails
    // every read that projects the team records.
    for (const sessionId of ['retro\u00001', '\ud83dretro', 'retro\udc00', 'line\nbreak', 'del\u007f']) {
      const refused = await write('add', { text: 'Be kind', sessionId, sessionKind: 'retrospective', sessionName: 'Sprint 1' });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({ error: 'invalid_request' });
    }
    expect(stored().agreements ?? []).toEqual([]);
    // A whole emoji is a pair, and an ordinary id passes.
    expect((await write('add', { text: 'Be kind', sessionId: 'retro-😀', sessionKind: 'retrospective', sessionName: 'Sprint 1' })).status).toBe(200);
    expect((await write('add', { text: 'Start on time', sessionId: 'retro-2', sessionKind: 'retrospective', sessionName: 'Sprint 2' })).status).toBe(200);
  });

  it('keeps the number of agreements in force bounded', async () => {
    stored().agreements = Array.from({ length: AGREEMENTS_MAX_ACTIVE }, (_, i) => ({ id: `agr_${i}`, text: `T${i}`, createdAt: i }));
    const refused = await write('add', { text: 'One too many' });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'agreements_limit' });
    await write('archive', { agreementId: 'agr_0' });
    expect((await write('add', { text: 'Now it fits' })).status).toBe(200);
    expect((await write('restore', { agreementId: 'agr_0' })).status).toBe(409);
  });

  it('is never replaced by /update', async () => {
    const { agreements } = await (await write('add', { text: 'Keep it' })).json();
    const res = await post(`/api/team/${teamId}/update`, { password: 'password123456', updates: { agreements: [] } });
    expect(res.status).toBe(200);
    expect(stored().agreements).toEqual(agreements);
  });
});

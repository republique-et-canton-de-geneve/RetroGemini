// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createDataStore } from '../server/services/dataStore.js';
import { createTokenService } from '../server/services/sessionTokens.js';
import { createTeamService } from '../server/services/teamService.js';
import { hashPassword } from '../server/services/passwordHashing.js';
import { request as outboundRequest } from '../server/services/outboundHttp.js';
import { registerTeamRoutes } from '../server/routes/teamRoutes.js';
import { chosenJiraUser, nextJiraUsers } from '../server/routes/jiraRoutes.js';
import { assigneeScopeOf, jiraUserByAddress } from '../server/services/jiraAssignees.js';
import {
  defaultJiraMockUsers,
  JIRA_MOCK_CLOUD_EMAIL,
  JIRA_MOCK_CLOUD_TOKEN,
  JIRA_MOCK_PAT,
  startJiraMock,
  type JiraMock
} from './helpers/jiraMock';

/**
 * Where an issue goes once created, and whom it is assigned to:
 *
 *  - **the team's board** (`target.board`, read from Jira by `/jira/board`):
 *    on a Scrum board each issue goes into the active sprint, else the next
 *    one; on a Kanban board it is moved to the column the team chose, through
 *    a transition of its workflow;
 *  - **its members' Jira users** (`team.jiraUsers`, written by `/jira/users`
 *    once Jira found the user): an action's issue is assigned to its
 *    assignee's Jira user.
 *
 * Both are follow-ups of a creation (`jiraIssues.js`, "After the creation"),
 * and what is at stake is that **a follow-up never costs the issue**: its key
 * is stored before the follow-up starts, a refusal or a failure is reported on
 * the action's result in Jira's words, and nothing starts once the request is
 * out of time, the caller has gone or the pod drains.
 *
 * They run on a real data store (SQLite in a temporary directory), the real
 * routes and Jira client, and `helpers/jiraMock` in its Data Center and its
 * Cloud flavour, with the batch's clock in the test's hands.
 */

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
  'DATA_STORE_PATH',
  'SESSION_TOKEN_SECRET'
];

const SIGNING_SECRET = 'jira-board-test-signing-secret';
const TEAM_PASSWORD = 'team-password-jira-board';
const TEAM_ID = 'jira-board-team';
const RETRO_ID = 'retro-12';
const RETRO_SCOPE = `retro:${RETRO_ID}`;
const CLOCK_START = Date.parse('2026-10-20T10:00:00.000Z');

const TARGET = { mode: 'project', projectKey: 'PROJ', issueTypeId: '10001', labels: [] as string[] };
const OPS_TARGET = { mode: 'project', projectKey: 'OPS', issueTypeId: '10001', labels: [] as string[] };
const SESSION_TARGET = { mode: 'sessionParent', projectKey: 'PROJ', parentIssueTypeId: '10001', issueTypeId: '10005', labels: [] as string[] };
const SCRUM = { id: '7', type: 'scrum', name: 'PROJ Scrum board' };
const KANBAN = { id: '8', type: 'kanban', name: 'OPS Kanban board', column: { name: 'Selected for Development', statusIds: ['10001'] } };
const ALICE = { name: 'alice', displayName: 'Alice Martin' };
const SPRINT_12 = { name: 'Sprint 12', state: 'active' };

type Json = Record<string, any>;
type Store = ReturnType<typeof createDataStore>;
type Answer = { status: number; body: Json; text: string };
type Call = { url: string; method: string; body?: string };

const action = (id: string, overrides: Json = {}) => ({
  id,
  text: `Action ${id}`,
  assigneeId: null,
  done: false,
  type: 'new',
  proposalVotes: {},
  ...overrides
});

// Ann (m1) and Ben (m2); a1 is Ann's, a2 Ben's, a3 nobody's.
const teamRecord = (passwordHash: string, extra: Json = {}) => ({
  id: TEAM_ID,
  name: 'Board Team',
  passwordHash,
  members: [
    { id: 'm1', name: 'Ann', color: 'bg-indigo-500', role: 'facilitator' },
    { id: 'm2', name: 'Ben', color: 'bg-emerald-500', role: 'participant' }
  ],
  globalActions: [],
  retrospectives: [{
    id: RETRO_ID,
    teamId: TEAM_ID,
    name: 'Sprint 12',
    date: '2026-10-06',
    status: 'IN_PROGRESS',
    phase: 'REVIEW',
    templateLanguage: 'en',
    tickets: [],
    groups: [],
    actions: [action('a1', { assigneeId: 'm1' }), action('a2', { assigneeId: 'm2' }), action('a3')]
  }],
  healthChecks: [],
  ...extra
});

let dir: string;
let store: Store;
let server: JiraMock;
let cloud: JiraMock;
let passwordHash: string;
const savedEnv: Record<string, string | undefined> = {};

// The batch's clock, the drain and a hook run as each Jira call is sent.
interface Controls {
  clockMs: number;
  // How long Jira "takes" over a call, added to the clock as it is sent.
  msPerCall: (call: Call) => number;
  shuttingDown: boolean;
  onCall: ((call: Call) => Promise<void> | void) | null;
}

const startPod = async () => {
  const controls: Controls = { clockMs: CLOCK_START, msPerCall: () => 0, shuttingDown: false, onCall: null };
  const tokenService = createTokenService({ secureCompare: (a: string, b: string) => a === b, superAdminPassword: undefined, tokenSecret: SIGNING_SECRET });
  const teamService = createTeamService({ dataStore: store, tokenService });
  const transport = async (options: Call & Json) => {
    if (controls.onCall) await controls.onCall(options);
    controls.clockMs += controls.msPerCall(options);
    return outboundRequest(options);
  };
  const app = express();
  app.use(express.json());
  registerTeamRoutes({
    app,
    dataStore: store,
    teamService,
    tokenService,
    mailerService: { smtpEnabled: false, mailer: null },
    logService: { addServerLog: vi.fn() },
    escapeHtml: (value: string) => value,
    isShuttingDown: () => controls.shuttingDown,
    jiraClientOptions: { request: transport, timeoutMs: 1000, deadlineMs: 2000 },
    jiraIssuesOptions: { now: () => new Date(controls.clockMs) }
  });
  const listening = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => listening.once('listening', resolve));
  const base = `http://127.0.0.1:${(listening.address() as AddressInfo).port}`;
  const sessionToken = tokenService.createSessionToken(TEAM_ID, null);
  const post = async (path: string, payload: Json = {}): Promise<Answer> => {
    const response = await fetch(`${base}/api/team/${TEAM_ID}/jira${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionToken, ...payload })
    });
    const text = await response.text();
    let body: Json = {};
    try {
      body = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: response.status, body, text };
  };
  return {
    controls,
    post,
    close: () => new Promise<void>((resolve) => {
      listening.close(() => resolve());
      listening.closeAllConnections();
    })
  };
};

type Pod = Awaited<ReturnType<typeof startPod>>;
let pod: Pod;

const record = async () => (await store.loadTeam(TEAM_ID)) as Json;
const editRecord = async (edit: (team: Json) => void) => {
  const team = await record();
  edit(team);
  await store.saveTeam(TEAM_ID, team);
};

// The connection, the team's token (through the route, checked against the
// mock and sealed as in production) and, when given, its target.
const connect = async (jira: JiraMock, target: Json | null = null) => {
  await store.saveJiraSettings({ enabled: true, baseUrl: jira.url, allowSelfSignedCerts: false });
  const token = jira === cloud ? { token: JIRA_MOCK_CLOUD_TOKEN, email: JIRA_MOCK_CLOUD_EMAIL } : { token: JIRA_MOCK_PAT };
  expect((await pod.post('/token', token)).status).toBe(200);
  if (target) expect((await pod.post('/target', { target })).status).toBe(200);
  jira.reset();
};

const create = (body: Json) => pod.post('/issues', { requestedBy: 'Ann', ...body });
const callsTo = (jira: JiraMock, method: string, pathPart: string) =>
  jira.requests().filter((entry) => entry.method === method && entry.path.includes(pathPart));
const issue = (jira: JiraMock, key: string) => jira.issues().find((entry) => entry.key === key)!;

beforeAll(async () => {
  for (const key of PG_ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  dir = mkdtempSync(join(tmpdir(), 'retro-jira-board-'));
  process.env.DATA_STORE_PATH = join(dir, 'data.sqlite');
  store = createDataStore({ rootDir: dir });
  await store.initDatabase();
  passwordHash = await hashPassword(TEAM_PASSWORD);
  server = await startJiraMock({ contextPath: '/jira', deployment: 'Server' });
  cloud = await startJiraMock({ contextPath: '/jira', deployment: 'Cloud' });
});

afterAll(async () => {
  await server.close();
  await cloud.close();
  await store.closeDatabase();
  rmSync(dir, { recursive: true, force: true });
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await store.deleteTeamRecord(TEAM_ID);
  await store.saveTeam(TEAM_ID, teamRecord(passwordHash));
  await store.atomicTeamIndexUpdate(() => new Map([['board team', TEAM_ID]]));
  server.reset();
  cloud.reset();
  pod = await startPod();
});

afterEach(async () => {
  await pod.close();
  vi.restoreAllMocks();
});

describe('POST /jira/board', () => {
  it('reads a Scrum board, with the sprint an issue would go into now', async () => {
    await connect(server);
    const answer = await pod.post('/board', { boardId: '7' });
    expect(answer).toMatchObject({ status: 200, body: { board: { id: '7', name: 'PROJ Scrum board', type: 'scrum', sprint: SPRINT_12 } } });
  });

  it('names the next sprint when none is active, and none when the board has no open sprint', async () => {
    await connect(server);
    server.setSprints('7', [{ id: '40', name: 'Sprint 11', state: 'closed' }, { id: '42', name: 'Sprint 13', state: 'future' }, { id: '43', name: 'Sprint 14', state: 'future' }]);
    expect((await pod.post('/board', { boardId: '7' })).body.board.sprint).toEqual({ name: 'Sprint 13', state: 'future' });

    server.setSprints('7', [{ id: '40', name: 'Sprint 11', state: 'closed' }]);
    expect((await pod.post('/board', { boardId: '7' })).body.board.sprint).toBeNull();
  });

  it('names the board’s own sprint before another team’s that Jira lists on it', async () => {
    await connect(server);
    const theirs = { id: '50', name: 'Other team sprint', state: 'active' as const, originBoardId: '9' };
    server.setSprints('7', [theirs, { id: '42', name: 'Sprint 13', state: 'future' }]);
    expect((await pod.post('/board', { boardId: '7' })).body.board.sprint).toEqual({ name: 'Sprint 13', state: 'future' });

    server.setSprints('7', [theirs]);
    expect((await pod.post('/board', { boardId: '7' })).body.board.sprint).toEqual({ name: 'Other team sprint', state: 'active' });
  });

  it('reads a Kanban board’s columns, each with its statuses, without asking for sprints', async () => {
    await connect(cloud);
    const answer = await pod.post('/board', { boardId: '8' });
    expect(answer.body).toEqual({
      board: {
        id: '8',
        name: 'OPS Kanban board',
        type: 'kanban',
        columns: [
          { name: 'Backlog', statusIds: ['10000'] },
          { name: 'Selected for Development', statusIds: ['10001'] },
          { name: 'In Progress', statusIds: ['3'] },
          { name: 'Done', statusIds: ['10002'] }
        ]
      }
    });
    expect(callsTo(cloud, 'GET', '/sprint')).toEqual([]);
  });

  it('tells a team-managed board’s kind from its sprints: Scrum when it has them, Kanban when Jira refuses them', async () => {
    const boards = [
      { id: '21', name: 'Team-managed with sprints', type: 'simple' as const, sprints: [{ id: '50', name: 'TM Sprint 1', state: 'active' as const }], columns: [{ name: 'To Do', statusIds: ['10000'] }] },
      { id: '22', name: 'Team-managed without sprints', type: 'simple' as const, columns: [{ name: 'Doing', statusIds: ['3'] }] }
    ];
    const teamManaged = await startJiraMock({ contextPath: '/jira', deployment: 'Server', boards });
    try {
      await connect(teamManaged);
      expect((await pod.post('/board', { boardId: '21' })).body.board).toEqual({ id: '21', name: 'Team-managed with sprints', type: 'scrum', sprint: { name: 'TM Sprint 1', state: 'active' } });
      expect((await pod.post('/board', { boardId: '22' })).body.board).toEqual({ id: '22', name: 'Team-managed without sprints', type: 'kanban', columns: [{ name: 'Doing', statusIds: ['3'] }] });
    } finally {
      await teamManaged.close();
    }
  });

  it('answers a board Jira does not show the token as jira_board_not_found', async () => {
    await connect(server);
    expect(await pod.post('/board', { boardId: '99' })).toMatchObject({ status: 404, body: { error: 'jira_board_not_found' } });
  });

  it('refuses an id that is not a board id, before calling Jira', async () => {
    await connect(server);
    for (const boardId of ['7/../../api/2/myself', 'PROJ', '', 7, null]) {
      expect(await pod.post('/board', { boardId })).toMatchObject({ status: 400, body: { error: 'invalid_jira_target' } });
    }
    expect(server.requests()).toEqual([]);
  });

  it('answers 409 without a usable token, and marks a token Jira refuses', async () => {
    await store.saveJiraSettings({ enabled: true, baseUrl: server.url, allowSelfSignedCerts: false });
    expect(await pod.post('/board', { boardId: '7' })).toMatchObject({ status: 409, body: { error: 'jira_token_missing' } });

    await connect(server);
    server.setAuth({ bearer: 'another-token' });
    const refused = await pod.post('/board', { boardId: '7' });
    expect(refused.body.error).toBe('jira_auth_failed');
    // The settings say the token was refused until someone replaces it.
    expect((await pod.post('/status')).body.token).toMatchObject({ usable: true, refusedAt: expect.stringMatching(/^\d{4}-/) });
  });

  it('passes on a Jira that does not answer as the batch does', async () => {
    await connect(server);
    server.setBehaviour({ failStatus: 503, endpoints: ['board'] });
    const answer = await pod.post('/board', { boardId: '7' });
    expect(answer.status).toBe(502);
    expect(answer.body.error).toBe('jira_unavailable');
  });
});

describe('POST /jira/target with a board', () => {
  it('stores the board, rebuilt from what passes, and the status gives it back', async () => {
    await connect(server);
    const answer = await pod.post('/target', { target: { ...TARGET, board: { ...SCRUM, sprint: SPRINT_12, extra: 1 } } });
    expect(answer.status).toBe(200);
    expect(answer.body.target).toEqual({ ...TARGET, board: SCRUM });
    expect((await record()).jiraTarget).toEqual({ ...TARGET, board: SCRUM });
  });

  it('refuses a Kanban board without its column', async () => {
    await connect(server);
    expect(await pod.post('/target', { target: { ...OPS_TARGET, board: { id: '8', type: 'kanban' } } }))
      .toMatchObject({ status: 400, body: { error: 'invalid_jira_target' } });
  });
});

describe('POST /jira/users', () => {
  it('finds a Data Center user by login and stores the login and the display name, never the email', async () => {
    await connect(server);
    const answer = await pod.post('/users', { memberId: 'm1', login: ' alice ' });
    expect(answer).toMatchObject({ status: 200, body: { jiraUsers: { m1: ALICE } } });
    expect((await record()).jiraUsers).toEqual({ m1: ALICE });
    expect(answer.text).not.toContain('alice@example.org');
    expect(JSON.stringify(await record())).not.toContain('alice@example.org');
  });

  it('takes the user whose email or login it is among several found, and refuses a guess between them', async () => {
    await connect(server);
    // "ali" finds Alice and Alicia, and is neither's login.
    expect(await pod.post('/users', { memberId: 'm1', login: 'ali' })).toMatchObject({ status: 409, body: { error: 'jira_user_ambiguous' } });
    expect((await record()).jiraUsers).toBeUndefined();

    expect((await pod.post('/users', { memberId: 'm1', login: 'ALICIA@example.org' })).body.jiraUsers)
      .toEqual({ m1: { name: 'alicia', displayName: 'Alicia Keller' } });
  });

  it('answers jira_user_not_found for nobody, and for a user Jira deactivated', async () => {
    await connect(server);
    expect(await pod.post('/users', { memberId: 'm1', login: 'nobody' })).toMatchObject({ status: 404, body: { error: 'jira_user_not_found' } });
    expect(await pod.post('/users', { memberId: 'm1', login: 'carol' })).toMatchObject({ status: 404, body: { error: 'jira_user_not_found' } });
  });

  it('stores a Cloud user by account id, found by email', async () => {
    await connect(cloud);
    const answer = await pod.post('/users', { memberId: 'm2', login: 'bob@example.org' });
    expect(answer.body.jiraUsers).toEqual({ m2: { accountId: '5b10ac8d82e05b22cc7d0b0b', displayName: 'Bob Brown' } });
  });

  it('removes a member’s user on a blank login without calling Jira, and the map with the last one', async () => {
    await connect(server);
    await pod.post('/users', { memberId: 'm1', login: 'alice' });
    await pod.post('/users', { memberId: 'm2', login: 'bob' });
    server.reset();

    expect((await pod.post('/users', { memberId: 'm1', login: '  ' })).body).toEqual({ jiraUsers: { m2: { name: 'bob', displayName: 'Bob Brown' } } });
    expect((await pod.post('/users', { memberId: 'm2', login: null })).body).toEqual({ jiraUsers: {} });
    expect(server.requests()).toEqual([]);
    expect(Object.keys(await record())).not.toContain('jiraUsers');
  });

  it('refuses a member id or a login it cannot use, before calling Jira', async () => {
    await connect(server);
    for (const body of [
      { memberId: '__proto__', login: 'alice' },
      { memberId: '', login: 'alice' },
      { memberId: 'm1', login: 'alice\nX-Injected: 1' },
      { memberId: 'm1', login: 'a'.repeat(256) },
      { memberId: 'm1', login: 42 }
    ]) {
      expect(await pod.post('/users', body)).toMatchObject({ status: 400, body: { error: 'invalid_request' } });
    }
    expect(server.requests()).toEqual([]);
  });

  it('answers 409 without a usable token, except to remove a user', async () => {
    await store.saveJiraSettings({ enabled: true, baseUrl: server.url, allowSelfSignedCerts: false });
    expect(await pod.post('/users', { memberId: 'm1', login: 'alice' })).toMatchObject({ status: 409, body: { error: 'jira_token_missing' } });
    expect((await pod.post('/users', { memberId: 'm1', login: '' })).status).toBe(200);
  });

  it('heals junk on the map as it writes', async () => {
    await editRecord((team) => {
      team.jiraUsers = { m2: { name: 'bob', displayName: 'Bob Brown' }, 'bad id!': { name: 'x', displayName: 'X' }, m3: { displayName: 'nobody' } };
    });
    await connect(server);
    expect((await pod.post('/users', { memberId: 'm1', login: 'alice' })).body.jiraUsers).toEqual({ m2: { name: 'bob', displayName: 'Bob Brown' }, m1: ALICE });
  });
});

describe('the choice and the bound of the Jira users', () => {
  const found = (name: string, emailAddress: string | null = null) => ({ name, accountId: null, displayName: name, emailAddress });

  it('chooses the exact login or email, else the only user found', () => {
    expect(chosenJiraUser([found('alice'), found('alicia')], 'Alice')).toEqual(found('alice'));
    expect(chosenJiraUser([found('alice', 'alice@example.org'), found('alicia')], 'Alice@Example.org')).toEqual(found('alice', 'alice@example.org'));
    expect(chosenJiraUser([found('alicia')], 'ali')).toEqual(found('alicia'));
    expect(chosenJiraUser([found('alice'), found('alicia')], 'ali')).toBeNull();
    expect(chosenJiraUser([], 'ali')).toBeNull();
  });

  it('drops entries for ids on no roster first, then the oldest, never the one just written', () => {
    const team = {
      members: [{ id: 'm1' }, { id: 'm2' }, { id: 'm4' }],
      jiraUsers: { m1: ALICE, gone: ALICE, m2: ALICE, m4: ALICE }
    };
    expect(Object.keys(nextJiraUsers(team, 'm5', ALICE, { max: 4 }))).toEqual(['m1', 'm2', 'm4', 'm5']);
    expect(Object.keys(nextJiraUsers(team, 'm5', ALICE, { max: 2 }))).toEqual(['m4', 'm5']);
    expect(Object.keys(nextJiraUsers(team, 'm5', ALICE, { max: 1 }))).toEqual(['m5']);
  });
});

describe('POST /jira/issues: the assignee', () => {
  it('assigns the issue to its assignee’s Jira user once the key is stored, and reports it', async () => {
    await editRecord((team) => { team.jiraUsers = { m1: ALICE }; });
    await connect(server, TARGET);
    let keyStoredBeforeAssigning: unknown = null;
    pod.controls.onCall = async (call) => {
      if (call.method === 'PUT') keyStoredBeforeAssigning = (await record()).retrospectives[0].actions[0].jira?.key;
    };

    const answer = await create({ actionIds: ['a1', 'a2', 'a3'] });
    expect(answer.body.results).toEqual([
      { actionId: 'a1', status: 'created', key: 'PROJ-1', assignment: { status: 'assigned', displayName: 'Alice Martin' } },
      // Ben has no Jira user, a3 no assignee: no assignment said.
      { actionId: 'a2', status: 'created', key: 'PROJ-2' },
      { actionId: 'a3', status: 'created', key: 'PROJ-3' }
    ]);
    expect(keyStoredBeforeAssigning).toBe('PROJ-1');
    expect(issue(server, 'PROJ-1').assignee).toBe('alice');
    // Assigned by its own call: the creation sends no assignee to refuse it.
    expect(Object.keys(issue(server, 'PROJ-1').fields)).not.toContain('assignee');
    expect(callsTo(server, 'PUT', '/assignee')).toHaveLength(1);
  });

  it('assigns by account id on Cloud', async () => {
    await connect(cloud, TARGET);
    await pod.post('/users', { memberId: 'm2', login: 'bob@example.org' });
    const answer = await create({ actionIds: ['a2'] });
    expect(answer.body.results[0].assignment).toEqual({ status: 'assigned', displayName: 'Bob Brown' });
    expect(issue(cloud, 'PROJ-1').assignee).toBe('5b10ac8d82e05b22cc7d0b0b');
  });

  it('keeps the issue when Jira refuses the assignee, says why in Jira’s words, and goes on', async () => {
    await editRecord((team) => { team.jiraUsers = { m1: ALICE }; });
    await connect(server, TARGET);
    server.setBehaviour({ unassignableUsers: ['alice'] });

    const answer = await create({ actionIds: ['a1', 'a3'] });
    expect(answer.body.results).toEqual([
      { actionId: 'a1', status: 'created', key: 'PROJ-1', assignment: { status: 'not_assigned', reason: 'refused', jiraMessages: ["User 'alice' cannot be assigned issues."] } },
      { actionId: 'a3', status: 'created', key: 'PROJ-2' }
    ]);
    expect(answer.body.stopped).toBeUndefined();
    expect((await record()).retrospectives[0].actions[0].jira.key).toBe('PROJ-1');
  });

  it('reports an assignment Jira did not answer as failed', async () => {
    await editRecord((team) => { team.jiraUsers = { m1: ALICE }; });
    await connect(server, TARGET);
    server.setBehaviour({ failStatus: 503, endpoints: ['assign'] });
    const answer = await create({ actionIds: ['a1'] });
    expect(answer.body.results[0]).toEqual({ actionId: 'a1', status: 'created', key: 'PROJ-1', assignment: { status: 'not_assigned', reason: 'failed' } });
  });

  it('reads the assignee’s Jira user at the claim: one changed meanwhile is not used for an action already claimed', async () => {
    await editRecord((team) => { team.jiraUsers = { m1: ALICE }; });
    await connect(server, TARGET);
    pod.controls.onCall = async (call) => {
      if (call.method === 'POST' && call.url.endsWith('/rest/api/2/issue')) {
        await editRecord((team) => { team.jiraUsers = { m1: { name: 'bob', displayName: 'Bob Brown' } }; });
      }
    };
    await create({ actionIds: ['a1'] });
    expect(issue(server, 'PROJ-1').assignee).toBe('alice');
  });
});

// *Assignees* (51.0): a member without a Jira user stored in Settings → Jira
// is matched by the address on their roster row, exactly, and the dialog asks
// before anything is created whom each issue will go to (`/jira/assignees`).
describe('the Jira account a member’s address names', () => {
  const found = (name: string, emailAddress: string | null) => ({ name, accountId: null, displayName: name, emailAddress });

  it('is the account whose address it is, letter case aside, even masked as Data Center shows it', () => {
    const alice = found('alice', 'Alice@Example.org');
    expect(jiraUserByAddress([found('alicia', 'alicia@example.org'), alice], 'alice@example.org')).toEqual({ status: 'found', user: alice });
    expect(jiraUserByAddress([found('alice', 'alice at example dot org')], 'alice@example.org').status).toBe('found');
  });

  it('is the only account found when Jira hides the addresses, and none when it shows another one', () => {
    const hidden = found('alice', null);
    expect(jiraUserByAddress([hidden], 'alice@example.org')).toEqual({ status: 'found', user: hidden });
    expect(jiraUserByAddress([found('alicia', 'alicia@example.org')], 'alice@example.org')).toEqual({ status: 'not_found' });
    expect(jiraUserByAddress([], 'alice@example.org')).toEqual({ status: 'not_found' });
  });

  // A search that shows one address that is another matched more than the
  // whole address (a name or an address that merely starts so): the account
  // whose address Jira hides beside it may be anyone, never a match.
  it('is none when Jira hides one account’s address but shows another that is not it', () => {
    const shownOther = found('alice.uk', 'alice@example.org.uk');
    const hidden = found('alan', null);
    expect(jiraUserByAddress([shownOther, hidden], 'alice@example.org')).toEqual({ status: 'not_found' });
    expect(jiraUserByAddress([hidden, shownOther], 'alice@example.org')).toEqual({ status: 'not_found' });
    expect(jiraUserByAddress([shownOther, hidden, found('alan.b', null)], 'alice@example.org')).toEqual({ status: 'not_found' });
  });

  it('is ambiguous between two accounts with the address, or two that hide theirs: never a guess', () => {
    expect(jiraUserByAddress([found('alice', 'alice@example.org'), found('alice.admin', 'ALICE@example.org')], 'alice@example.org'))
      .toEqual({ status: 'ambiguous', count: 2 });
    expect(jiraUserByAddress([found('a', null), found('b', null)], 'alice@example.org')).toEqual({ status: 'ambiguous', count: 2 });
  });

  it('is checked where the issue is created: the project, or the parent issue a sub-task goes under', () => {
    expect(assigneeScopeOf(TARGET)).toEqual({ projectKey: 'PROJ' });
    expect(assigneeScopeOf(SESSION_TARGET)).toEqual({ projectKey: 'PROJ' });
    expect(assigneeScopeOf({ mode: 'parent', parentKey: 'OPS-7', issueTypeId: '10006', labels: [] })).toEqual({ issueKey: 'OPS-7' });
    expect(assigneeScopeOf(null)).toBeNull();
  });
});

// Ann (m1, stored as Alice in Settings → Jira), Ben (m2, bob@ on the roster),
// Cid (m3, an address Jira does not know), Dee (m4, neither) and Eve (m5,
// archived, alicia@ on her row).
const withAssignees = (team: Json) => {
  team.members = [
    { id: 'm1', name: 'Ann', color: 'bg-indigo-500', role: 'facilitator' },
    { id: 'm2', name: 'Ben', color: 'bg-emerald-500', role: 'participant', email: 'Bob@Example.org' },
    { id: 'm3', name: 'Cid', color: 'bg-amber-500', role: 'participant', email: 'cid@example.org' },
    { id: 'm4', name: 'Dee', color: 'bg-rose-500', role: 'participant' }
  ];
  team.archivedMembers = [{ id: 'm5', name: 'Eve', color: 'bg-sky-500', role: 'participant', email: 'alicia@example.org' }];
  team.jiraUsers = { m1: ALICE };
};

describe('POST /jira/assignees', () => {
  it('says for each member whom their issues go to in Jira, and whether Jira lets them be assigned there', async () => {
    await editRecord(withAssignees);
    await connect(server, TARGET);
    const answer = await pod.post('/assignees', { memberIds: ['m1', 'm2', 'm3', 'm4', 'm5', 'm1'] });
    expect(answer.status).toBe(200);
    expect(answer.body.assignees).toEqual({
      // The Jira user stored in Settings → Jira first,
      m1: { status: 'assignable', displayName: 'Alice Martin', match: 'link' },
      // else the roster's address, as the shared rule cleans it, exactly.
      m2: { status: 'assignable', displayName: 'Bob Brown', match: 'email', email: 'bob@example.org' },
      m3: { status: 'not_found', email: 'cid@example.org' },
      m4: { status: 'no_account' },
      // An archived member's actions keep their assignee.
      m5: { status: 'assignable', displayName: 'Alicia Keller', match: 'email', email: 'alicia@example.org' }
    });
    // Each member once; where the issues of the target go.
    const checks = callsTo(server, 'GET', '/user/assignable/search');
    expect(checks).toHaveLength(3);
    expect(checks.every((call) => call.path.includes('project=PROJ'))).toBe(true);
    // Checking changes nothing on the record.
    expect((await record()).jiraUsers).toEqual({ m1: ALICE });
  });

  // The one click checks before each creation: the check reads the roster and
  // the stored Jira users from the team's summary, never the record, which
  // holds the team's whole history.
  it('reads the roster from the team’s summary, never its whole record', async () => {
    await editRecord(withAssignees);
    await connect(server, TARGET);
    const loads = vi.spyOn(store, 'loadTeam');
    try {
      const answer = await pod.post('/assignees', { memberIds: ['m1', 'm5'] });
      expect(answer.body.assignees.m1).toMatchObject({ status: 'assignable', match: 'link' });
      expect(answer.body.assignees.m5).toMatchObject({ status: 'assignable', match: 'email', email: 'alicia@example.org' });
      expect(loads).not.toHaveBeenCalled();
    } finally {
      loads.mockRestore();
    }
  });

  // PostgreSQL's jsonb refuses some text Node reads (a lone surrogate, a NUL):
  // such a row fails the summary's projection, and the check reads the record.
  it('reads the whole record when the team’s summary cannot be projected', async () => {
    await editRecord(withAssignees);
    await connect(server, TARGET);
    const project = store.loadTeamSummary.bind(store);
    const summaries = vi.spyOn(store, 'loadTeamSummary').mockImplementation(async (teamId, options) => {
      if (options?.withJiraUsers) throw Object.assign(new Error('unsupported Unicode escape sequence'), { code: '22P05' });
      return project(teamId, options);
    });
    const loads = vi.spyOn(store, 'loadTeam');
    try {
      const answer = await pod.post('/assignees', { memberIds: ['m1'] });
      expect(answer.body.assignees.m1).toMatchObject({ status: 'assignable', match: 'link' });
      expect(loads).toHaveBeenCalledTimes(1);
    } finally {
      summaries.mockRestore();
      loads.mockRestore();
    }
  });

  // Value: protects=only a jsonb refusal of the summary falls back to the whole record;
  // fails_when=the fallback becomes a catch-all that hides a failing store;
  // why_new=only the jsonb case was tested; seam=none;
  // no_claim=real PostgreSQL errors (the store's summary read is spied to throw)
  it('answers a failure that is not a jsonb refusal as one, without reading the whole record', async () => {
    await editRecord(withAssignees);
    await connect(server, TARGET);
    const project = store.loadTeamSummary.bind(store);
    const summaries = vi.spyOn(store, 'loadTeamSummary').mockImplementation(async (teamId, options) => {
      if (options?.withJiraUsers) throw Object.assign(new Error('connection terminated'), { code: '57P01' });
      return project(teamId, options);
    });
    const loads = vi.spyOn(store, 'loadTeam');
    try {
      const answer = await pod.post('/assignees', { memberIds: ['m1'] });
      expect(answer.status).toBe(500);
      expect(loads).not.toHaveBeenCalled();
    } finally {
      summaries.mockRestore();
      loads.mockRestore();
    }
  });

  it('says who cannot be assigned issues where they go: the target’s project, or the parent issue named for this send', async () => {
    await editRecord(withAssignees);
    await connect(server, TARGET);
    server.setBehaviour({ unassignableUsers: ['bob'] });
    expect((await pod.post('/assignees', { memberIds: ['m2'] })).body.assignees.m2)
      .toEqual({ status: 'not_assignable', displayName: 'Bob Brown', match: 'email', email: 'bob@example.org' });

    const parent = server.addIssue({ projectKey: 'OPS', issueTypeId: '10001' });
    expect((await pod.post('/assignees', { memberIds: ['m1'], scope: { issueKey: parent } })).body.assignees.m1.status).toBe('assignable');
    expect(callsTo(server, 'GET', '/user/assignable/search').at(-1)!.path).toContain(`issueKey=${parent}`);
  });

  it('finds on Cloud an account that hides its address, and calls an address two accounts share ambiguous', async () => {
    await editRecord(withAssignees);
    await connect(cloud, TARGET);
    cloud.setUsers([
      ...defaultJiraMockUsers(),
      { name: 'bob.admin', accountId: '5b10ac8d82e05b22cc7d0b0c', displayName: 'Bob Brown (admin)', emailAddress: 'bob@example.org' },
      { name: 'cid', accountId: '5b10ac8d82e05b22cc7d0c0d', displayName: 'Cid Lagarde', emailAddress: 'cid@example.org', emailVisibility: 'hidden' }
    ]);
    expect((await pod.post('/assignees', { memberIds: ['m2', 'm3'] })).body.assignees).toEqual({
      m2: { status: 'ambiguous', email: 'bob@example.org', count: 2 },
      m3: { status: 'assignable', displayName: 'Cid Lagarde', match: 'email', email: 'cid@example.org' }
    });
  });

  it('says what Jira did not answer, starts nothing once out of time, and stops on a token Jira refuses', async () => {
    await editRecord(withAssignees);
    await connect(server, TARGET);
    server.setBehaviour({ failStatus: 503, endpoints: ['assignable'] });
    expect((await pod.post('/assignees', { memberIds: ['m1', 'm4'] })).body.assignees).toEqual({ m1: { status: 'unchecked' }, m4: { status: 'no_account' } });

    server.reset();
    // Each call takes the whole budget: the second member is never asked about.
    pod.controls.msPerCall = () => 13_000;
    expect((await pod.post('/assignees', { memberIds: ['m1', 'm2'] })).body.assignees).toEqual({
      m1: { status: 'assignable', displayName: 'Alice Martin', match: 'link' },
      m2: { status: 'unchecked' }
    });

    pod.controls.msPerCall = () => 0;
    server.setAuth({ bearer: 'another-token' });
    // Answered as every route answers Jira refusing the token: never a 401,
    // which would sign the facilitator out.
    const refused = await pod.post('/assignees', { memberIds: ['m1'] });
    expect(refused).toMatchObject({ status: 400, body: { error: 'jira_auth_failed' } });
    // The settings say the token was refused until someone replaces it.
    expect((await pod.post('/status')).body.token).toMatchObject({ usable: true, refusedAt: expect.stringMatching(/^\d{4}-/) });
  });

  // A Jira that asks to slow down, fails or redirects is asked nothing more
  // by this check: every further call would only meet the same answer and
  // keep the team's token throttled for the creation that follows.
  it('asks Jira about nobody else once it is rate limited, fails or redirects', async () => {
    await editRecord(withAssignees);
    await connect(server, TARGET);
    for (const failStatus of [429, 503, 302]) {
      server.reset();
      server.setBehaviour({ failStatus, endpoints: ['userSearch', 'assignable'] });
      const answer = await pod.post('/assignees', { memberIds: ['m1', 'm2', 'm3', 'm4', 'm5'] });
      expect(answer.status).toBe(200);
      expect(answer.body.assignees).toEqual({
        m1: { status: 'unchecked' },
        m2: { status: 'unchecked' },
        m3: { status: 'unchecked' },
        m4: { status: 'no_account' },
        m5: { status: 'unchecked' }
      });
      // The first member's call alone: nobody after it was asked about.
      expect(server.requests()).toHaveLength(1);
    }
    // Value: protects=a refusal Jira explains (400/403/404) is about its own call, so later members are still asked;
    // fails_when=JIRA_REFUSALS is dropped and every failure stops the check; why_new=the rows above cover 429/503/302 only;
    // seam=none; no_claim=real Jira semantics of each refusal (mock Jira server)
    for (const failStatus of [400, 403, 404]) {
      server.reset();
      server.setBehaviour({ failStatus, endpoints: ['userSearch', 'assignable'] });
      const answer = await pod.post('/assignees', { memberIds: ['m1', 'm2', 'm3', 'm4', 'm5'] });
      expect(answer.status).toBe(200);
      expect(answer.body.assignees.m5).toEqual({ status: 'unchecked' });
      // Every member with a Jira user or an address was asked about.
      expect(server.requests().length).toBeGreaterThanOrEqual(4);
    }
  });

  it('refuses what it cannot use before calling Jira', async () => {
    await editRecord(withAssignees);
    await connect(server, TARGET);
    for (const body of [{}, { memberIds: [] }, { memberIds: 'm1' }, { memberIds: ['m1', 42] }, { memberIds: Array.from({ length: 51 }, (_, i) => `m${i}`) }]) {
      expect((await pod.post('/assignees', body)).body.error).toBe('invalid_request');
    }
    for (const scope of [{ projectKey: 'not a key' }, { issueKey: 'PROJ' }, { projectKey: 'PROJ', issueKey: 'PROJ-1' }, 'PROJ']) {
      expect((await pod.post('/assignees', { memberIds: ['m1'], scope })).body.error).toBe('invalid_jira_target');
    }
    expect(server.requests()).toHaveLength(0);
  });

  it('answers 409 without a usable token, and jira_target_missing with no target and no scope', async () => {
    await editRecord(withAssignees);
    await store.saveJiraSettings({ enabled: true, baseUrl: server.url, allowSelfSignedCerts: false });
    expect(await pod.post('/assignees', { memberIds: ['m1'] })).toMatchObject({ status: 409, body: { error: 'jira_token_missing' } });
    await connect(server);
    expect((await pod.post('/assignees', { memberIds: ['m1'] })).body.error).toBe('jira_target_missing');
    expect((await pod.post('/assignees', { memberIds: ['m1'], scope: { projectKey: 'PROJ' } })).status).toBe(200);
  });
});

describe('POST /jira/issues: an assignee found by their address', () => {
  it('assigns the issue to the Jira account with its assignee’s address when no Jira user is stored for them', async () => {
    await editRecord(withAssignees);
    await connect(server, TARGET);
    const answer = await create({ actionIds: ['a1', 'a2'] });
    expect(answer.body.results).toEqual([
      { actionId: 'a1', status: 'created', key: 'PROJ-1', assignment: { status: 'assigned', displayName: 'Alice Martin' } },
      { actionId: 'a2', status: 'created', key: 'PROJ-2', assignment: { status: 'assigned', displayName: 'Bob Brown' } }
    ]);
    expect(issue(server, 'PROJ-2').assignee).toBe('bob');
    // The stored user needs no search; the address one, once.
    expect(callsTo(server, 'GET', '/user/search')).toHaveLength(1);
  });

  it('assigns nobody, and says why, when no Jira account or several have the address', async () => {
    await editRecord((team) => {
      withAssignees(team);
      team.jiraUsers = {};
      team.members[0].email = 'ann@example.org';
    });
    await connect(server, TARGET);
    server.setUsers([...defaultJiraMockUsers(), { name: 'bob.admin', accountId: 'x', displayName: 'Bob Brown (admin)', emailAddress: 'bob@example.org' }]);
    const answer = await create({ actionIds: ['a1', 'a2', 'a3'] });
    expect(answer.body.results).toEqual([
      { actionId: 'a1', status: 'created', key: 'PROJ-1', assignment: { status: 'not_assigned', reason: 'no_jira_user' } },
      { actionId: 'a2', status: 'created', key: 'PROJ-2', assignment: { status: 'not_assigned', reason: 'ambiguous_jira_user' } },
      { actionId: 'a3', status: 'created', key: 'PROJ-3' }
    ]);
    expect(callsTo(server, 'PUT', '/assignee')).toHaveLength(0);
  });

  it('looks an address up once per request, and says a search Jira did not answer as failed', async () => {
    await editRecord((team) => {
      withAssignees(team);
      team.retrospectives[0].actions[2].assigneeId = 'm2';
    });
    await connect(server, TARGET);
    await create({ actionIds: ['a2', 'a3'] });
    expect(callsTo(server, 'GET', '/user/search')).toHaveLength(1);
    expect(issue(server, 'PROJ-2').assignee).toBe('bob');

    server.setBehaviour({ failStatus: 503, endpoints: ['userSearch'] });
    await editRecord((team) => { team.retrospectives[0].actions.push(action('a4', { assigneeId: 'm2' })); });
    const answer = await create({ actionIds: ['a4'] });
    expect(answer.body.results[0]).toEqual({ actionId: 'a4', status: 'created', key: 'PROJ-3', assignment: { status: 'not_assigned', reason: 'failed' } });
  });
});

describe('POST /jira/issues: a Scrum board', () => {
  it('puts every issue in the active sprint, reading the sprints once per request', async () => {
    await connect(server, { ...TARGET, board: SCRUM });
    const answer = await create({ actionIds: ['a1', 'a3'] });

    expect(answer.body.results).toEqual([
      { actionId: 'a1', status: 'created', key: 'PROJ-1', placement: { status: 'placed', sprint: SPRINT_12 } },
      { actionId: 'a3', status: 'created', key: 'PROJ-2', placement: { status: 'placed', sprint: SPRINT_12 } }
    ]);
    expect(server.issues().map((entry) => entry.sprintId)).toEqual(['41', '41']);
    expect(callsTo(server, 'GET', '/board/7/sprint')).toHaveLength(1);
  });

  it('puts it in the next sprint when none is active', async () => {
    await connect(server, { ...TARGET, board: SCRUM });
    server.setSprints('7', [{ id: '42', name: 'Sprint 13', state: 'future' }, { id: '43', name: 'Sprint 14', state: 'future' }]);
    const answer = await create({ actionIds: ['a3'] });
    expect(answer.body.results[0].placement).toEqual({ status: 'placed', sprint: { name: 'Sprint 13', state: 'future' } });
    expect(issue(server, 'PROJ-1').sprintId).toBe('42');
  });

  it('puts it in the board’s own sprint, not in another team’s active sprint that Jira lists on the board', async () => {
    await connect(server, { ...TARGET, board: SCRUM });
    server.setSprints('7', [
      { id: '50', name: 'Other team sprint', state: 'active', originBoardId: '9' },
      { id: '42', name: 'Sprint 13', state: 'future' }
    ]);
    const answer = await create({ actionIds: ['a3'] });
    expect(answer.body.results[0].placement).toEqual({ status: 'placed', sprint: { name: 'Sprint 13', state: 'future' } });
    expect(issue(server, 'PROJ-1').sprintId).toBe('42');
  });

  it('says no_sprint when the board has no open sprint, and keeps the issue in the backlog', async () => {
    await connect(server, { ...TARGET, board: SCRUM });
    server.setSprints('7', [{ id: '40', name: 'Sprint 11', state: 'closed' }]);
    const answer = await create({ actionIds: ['a3'] });
    expect(answer.body.results[0]).toEqual({ actionId: 'a3', status: 'created', key: 'PROJ-1', placement: { status: 'not_placed', reason: 'no_sprint' } });
  });

  it('reports a sprint read that failed on every issue of the request, read once', async () => {
    await connect(server, { ...TARGET, board: SCRUM });
    server.setBehaviour({ failStatus: 500, endpoints: ['board'] });
    const answer = await create({ actionIds: ['a1', 'a3'] });
    expect(answer.body.results.map((result: Json) => result.placement)).toEqual([
      { status: 'not_placed', reason: 'failed' },
      { status: 'not_placed', reason: 'failed' }
    ]);
    expect(callsTo(server, 'GET', '/board/7/sprint')).toHaveLength(1);
    expect(server.issues()).toHaveLength(2);
  });

  it('says a refused move in Jira’s words', async () => {
    await connect(server, { ...TARGET, board: SCRUM });
    server.setBehaviour({ failStatus: 403, endpoints: ['sprintMove'] });
    const answer = await create({ actionIds: ['a3'] });
    expect(answer.body.results[0].placement).toEqual({
      status: 'not_placed',
      reason: 'refused',
      jiraMessages: ['You do not have the permission to perform this operation.']
    });
  });

  it('assigns, then places', async () => {
    await editRecord((team) => { team.jiraUsers = { m1: ALICE }; });
    await connect(server, { ...TARGET, board: SCRUM });
    await create({ actionIds: ['a1'] });
    const calls = server.requests().map((entry) => `${entry.method} ${entry.path.replace(/\?.*$/, '')}`);
    expect(calls).toEqual([
      'POST /jira/rest/api/2/issue',
      'PUT /jira/rest/api/2/issue/PROJ-1/assignee',
      'GET /jira/rest/agile/1.0/board/7/sprint',
      'POST /jira/rest/agile/1.0/sprint/41/issue'
    ]);
  });

  it('places the session parents the request created, at its end, in one call, and never a sub-task', async () => {
    await connect(server, { ...SESSION_TARGET, board: SCRUM });
    const answer = await create({ actionIds: ['a1', 'a3'], sessionId: RETRO_ID });

    expect(answer.body.results).toEqual([
      { actionId: 'a1', status: 'created', key: 'PROJ-2', parentKey: 'PROJ-1' },
      { actionId: 'a3', status: 'created', key: 'PROJ-3', parentKey: 'PROJ-1' }
    ]);
    expect(answer.body.parents).toEqual([{ scope: RETRO_SCOPE, status: 'created', key: 'PROJ-1', placement: { status: 'placed', sprint: SPRINT_12 } }]);
    const moves = callsTo(server, 'POST', '/sprint/41/issue');
    expect(moves.map((entry) => entry.body)).toEqual([{ issues: ['PROJ-1'] }]);
    // The sub-tasks are in their parent's sprint by Jira's own rule.
    expect(issue(server, 'PROJ-2').sprintId).toBeNull();
  });

  it('leaves a parent an earlier request created where it is now', async () => {
    await connect(server, { ...SESSION_TARGET, board: SCRUM });
    await create({ actionIds: ['a1'], sessionId: RETRO_ID });
    const before = server.requests().length;

    const second = await create({ actionIds: ['a3'], sessionId: RETRO_ID });
    expect(second.body.results).toEqual([{ actionId: 'a3', status: 'created', key: 'PROJ-3', parentKey: 'PROJ-1' }]);
    expect((second.body.parents ?? []).filter((entry: Json) => entry.placement)).toEqual([]);
    expect(server.requests().slice(before).filter((entry) => entry.path.includes('/sprint'))).toEqual([]);
  });

  it('starts no placement once the request stopped on a Jira in trouble', async () => {
    await connect(server, { ...SESSION_TARGET, board: SCRUM });
    // The parent is created; its first sub-task meets a rate limit.
    server.setBehaviour({ rateLimitNthCreate: 2 });
    const answer = await create({ actionIds: ['a1', 'a3'], sessionId: RETRO_ID });
    expect(answer.body.stopped).toBe('jira_rate_limited');
    expect(answer.body.parents).toEqual([{ scope: RETRO_SCOPE, status: 'created', key: 'PROJ-1', placement: { status: 'not_placed', reason: 'not_attempted' } }]);
    expect(callsTo(server, 'GET', '/sprint')).toEqual([]);
  });
});

describe('POST /jira/issues: a Kanban board', () => {
  it('moves each issue to the column through its workflow', async () => {
    await connect(server, { ...OPS_TARGET, board: KANBAN });
    const answer = await create({ actionIds: ['a3'] });
    expect(answer.body.results[0]).toEqual({ actionId: 'a3', status: 'created', key: 'OPS-1', placement: { status: 'placed', column: 'Selected for Development' } });
    expect(issue(server, 'OPS-1').statusId).toBe('10001');
    expect(callsTo(server, 'POST', '/transitions').map((entry) => entry.body)).toEqual([{ transition: { id: '21' } }]);
  });

  it('moves nothing when the issue already is in the column', async () => {
    await connect(server, { ...OPS_TARGET, board: { ...KANBAN, column: { name: 'Backlog', statusIds: ['10000'] } } });
    const answer = await create({ actionIds: ['a3'] });
    expect(answer.body.results[0].placement).toEqual({ status: 'placed', column: 'Backlog' });
    expect(callsTo(server, 'POST', '/transitions')).toEqual([]);
  });

  it('takes the first of the column’s statuses the workflow reaches', async () => {
    await connect(server, { ...OPS_TARGET, board: { ...KANBAN, column: { name: 'Doing', statusIds: ['10001', '3'] } } });
    server.setBehaviour({ unreachableStatuses: ['10001'] });
    const answer = await create({ actionIds: ['a3'] });
    expect(answer.body.results[0].placement).toEqual({ status: 'placed', column: 'Doing' });
    expect(issue(server, 'OPS-1').statusId).toBe('3');
  });

  it('says no_transition when the workflow reaches none of them', async () => {
    await connect(server, { ...OPS_TARGET, board: KANBAN });
    server.setBehaviour({ unreachableStatuses: ['10001'] });
    const answer = await create({ actionIds: ['a3'] });
    expect(answer.body.results[0].placement).toEqual({ status: 'not_placed', reason: 'no_transition' });
    expect(issue(server, 'OPS-1').statusId).toBe('10000');
  });

  it('says a refused transition in Jira’s words', async () => {
    await connect(server, { ...OPS_TARGET, board: KANBAN });
    server.setBehaviour({ refuseTransitions: true });
    const answer = await create({ actionIds: ['a3'] });
    expect(answer.body.results[0].placement).toEqual({ status: 'not_placed', reason: 'refused', jiraMessages: ['Resolution is required.'] });
  });

  it('moves the sub-tasks themselves, and never their parent', async () => {
    await connect(server, { mode: 'sessionParent', projectKey: 'OPS', parentIssueTypeId: '10001', issueTypeId: '10006', labels: [], board: KANBAN });
    const answer = await create({ actionIds: ['a3'], sessionId: RETRO_ID });
    expect(answer.body.results[0]).toEqual({ actionId: 'a3', status: 'created', key: 'OPS-2', parentKey: 'OPS-1', placement: { status: 'placed', column: 'Selected for Development' } });
    expect(answer.body.parents).toEqual([{ scope: RETRO_SCOPE, status: 'created', key: 'OPS-1' }]);
    expect(issue(server, 'OPS-1').statusId).toBe('10000');
  });
});

describe('POST /jira/issues: no follow-up out of time', () => {
  it('starts none once the request is past its follow-up budget, and says so', async () => {
    await editRecord((team) => { team.jiraUsers = { m1: ALICE }; });
    await connect(server, { ...TARGET, board: SCRUM });
    // The creation takes Jira thirteen seconds: past the 12 s budget.
    pod.controls.msPerCall = (call) => (call.method === 'POST' && call.url.endsWith('/rest/api/2/issue') ? 13000 : 0);

    const answer = await create({ actionIds: ['a1'] });
    expect(answer.body.results).toEqual([{
      actionId: 'a1',
      status: 'created',
      key: 'PROJ-1',
      assignment: { status: 'not_assigned', reason: 'not_attempted' },
      placement: { status: 'not_placed', reason: 'not_attempted' }
    }]);
    expect(server.requests().map((entry) => entry.method)).toEqual(['POST']);
    expect((await record()).retrospectives[0].actions[0].jira.key).toBe('PROJ-1');
  });

  it('starts none while the pod drains, and the rest waits for the next request', async () => {
    await editRecord((team) => { team.jiraUsers = { m1: ALICE }; });
    await connect(server, { ...TARGET, board: SCRUM });
    pod.controls.onCall = (call) => {
      if (call.method === 'POST' && call.url.endsWith('/rest/api/2/issue')) pod.controls.shuttingDown = true;
    };

    const answer = await create({ actionIds: ['a1', 'a3'] });
    expect(answer.body).toMatchObject({
      results: [{
        actionId: 'a1',
        status: 'created',
        key: 'PROJ-1',
        assignment: { status: 'not_assigned', reason: 'not_attempted' },
        placement: { status: 'not_placed', reason: 'not_attempted' }
      }],
      remaining: ['a3'],
      stopped: 'server_restarting'
    });
    expect(server.requests()).toHaveLength(1);
  });
});

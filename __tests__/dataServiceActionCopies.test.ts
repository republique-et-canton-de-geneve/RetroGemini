import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionItem, Team } from '../types';

/**
 * The copies of an action the screens hold, and what reaches the team record
 * (docs/agents/data-persistence.md → *Copies of an action*):
 *
 * - a health check's own action keeps the assignee its session gives it: the
 *   cache's older copy is no longer imposed on every save;
 * - a display copy (the Dashboard's Actions tab, a session's open-actions
 *   snapshot) stores no display field: `originRetro`, `originDate` and
 *   `contextText` stay on the screen;
 * - each change of an action's state is stamped, so the newer copy wins.
 */

let sequence = 0;
const flush = () => new Promise(resolve => setTimeout(resolve, 50));
type Call = { url: string; body: Record<string, any> };

describe('the copies of an action', () => {
  let dataService: typeof import('../services/dataService').dataService;
  let stored: Team;
  let calls: Call[];

  beforeEach(async () => {
    vi.resetModules();
    calls = [];
    global.fetch = vi.fn().mockImplementation(async (url: string, options?: { body?: string }) => {
      const body = JSON.parse(options?.body || '{}');
      calls.push({ url: url.toString(), body });
      if (url.toString() === '/api/team/create') {
        stored = {
          id: `team-${++sequence}`, name: body.name, passwordHash: 'x',
          members: [{ id: 'admin-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' }],
          archivedMembers: [], customTemplates: [], retrospectives: [], globalActions: []
        };
        return { ok: true, status: 201, json: async () => ({ team: structuredClone(stored), sessionToken: 'token' }) };
      }
      return { ok: true, status: 200, json: async () => ({ success: true, team: structuredClone(stored) }) };
    }) as unknown as typeof fetch;
    dataService = (await import('../services/dataService')).dataService;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const signedIn = async () => {
    const team = await dataService.createTeam('Copies', 'secret-password', 'fac@example.com');
    await flush();
    calls = [];
    return team;
  };
  const persisted = (pattern: RegExp) => calls.filter(call => pattern.test(call.url)).map(call => call.body);

  it("saves the assignee a health check's session gives one of its own actions", async () => {
    const team = await signedIn();
    const check = dataService.createHealthCheckSession(team.id, 'Health', 'team_health_en');
    const followUp: ActionItem = { id: 'a1', text: 'Pair more', assigneeId: null, done: false, type: 'new', proposalVotes: {} };
    dataService.updateHealthCheckSession(team.id, { ...check, actions: [followUp] });
    await flush();
    calls = [];

    // The Close step's assignment (HealthCheckSession → handleAssignAction).
    const session = dataService.getHealthCheck(team.id, check.id)!;
    dataService.updateHealthCheckSession(team.id, {
      ...session,
      actions: session.actions.map(a => (a.id === 'a1' ? { ...a, assigneeId: 'admin-1', stateChangedAt: new Date().toISOString() } : a))
    });
    await flush();

    const saves = persisted(new RegExp(`/healthcheck/${check.id}$`));
    expect(saves.at(-1)?.healthCheck.actions[0].assigneeId).toBe('admin-1');
    expect(dataService.getHealthCheck(team.id, check.id)?.actions[0].assigneeId).toBe('admin-1');
  });

  it("keeps a newer change the record holds over a health check session's older copy", async () => {
    const team = await signedIn();
    const check = dataService.createHealthCheckSession(team.id, 'Health', 'team_health_en');
    const followUp: ActionItem = { id: 'a1', text: 'Pair more', assigneeId: null, done: false, type: 'new', proposalVotes: {} };
    dataService.updateHealthCheckSession(team.id, { ...check, actions: [followUp] });
    await flush();
    const before = dataService.getHealthCheck(team.id, check.id)!;

    // The Dashboard assigns it (a stamped write), then the session saves the
    // copy it held from before.
    dataService.updateGlobalAction(team.id, { ...followUp, assigneeId: 'admin-1' });
    await flush();
    calls = [];
    dataService.updateHealthCheckSession(team.id, { ...before, name: 'Health, renamed' });
    await flush();

    const saves = persisted(new RegExp(`/healthcheck/${check.id}$`));
    expect(saves.at(-1)?.healthCheck.actions[0].assigneeId).toBe('admin-1');
  });

  // The persist routes judge facilitator-only changes by who saves
  // (server/services/persistedSessionGuard.js): each save names its member.
  it('names the member who saves a session, retrospective or health check', async () => {
    const team = await signedIn();
    const retro = dataService.createSession(team.id, 'Sprint 1', []);
    const check = dataService.createHealthCheckSession(team.id, 'Health', 'team_health_en');
    await flush();
    calls = [];
    dataService.updateSession(team.id, { ...retro, phase: 'VOTE' }, { actorId: 'admin-1' });
    dataService.updateHealthCheckSession(team.id, { ...check, phase: 'DISCUSS' }, { actorId: 'admin-1' });
    await flush();
    expect(persisted(new RegExp(`/retrospective/${retro.id}$`)).at(-1)).toMatchObject({ actorId: 'admin-1', retrospective: { phase: 'VOTE' } });
    expect(persisted(new RegExp(`/healthcheck/${check.id}$`)).at(-1)).toMatchObject({ actorId: 'admin-1', healthCheck: { phase: 'DISCUSS' } });
  });

  it('stores no display field of a copy the Dashboard writes back, and stamps the change', async () => {
    const team = await signedIn();
    const action = dataService.addGlobalAction(team.id, 'Fix the build', null);
    await flush();
    calls = [];

    // The Actions tab's copy (Dashboard.tsx → allActions).
    const displayCopy = { ...action, originRetro: 'Dashboard', contextText: 'Card: flaky tests', originDate: '10.01.2026' };
    dataService.updateGlobalAction(team.id, { ...displayCopy, assigneeId: 'admin-1' } as ActionItem);
    await flush();

    const sent = persisted(new RegExp(`/api/team/${team.id}/action$`)).at(-1)?.action;
    expect(sent).toMatchObject({ id: action.id, assigneeId: 'admin-1' });
    for (const field of ['originRetro', 'contextText', 'originDate']) {
      expect(sent, field).not.toHaveProperty(field);
      expect(dataService.getTeam(team.id)?.globalActions[0], field).not.toHaveProperty(field);
    }
    expect(typeof sent.stateChangedAt).toBe('string');
  });
});

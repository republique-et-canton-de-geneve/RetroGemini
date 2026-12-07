import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Team } from '../types';
import { translateErrorMessage } from '../i18n/errorMessages';
import { createTranslator } from '../i18n/translate';

/**
 * `dataService.renameMember` (AGENTS.md, *Avatars*, "Your own name"): one
 * awaited write through the name route, after the writes already queued, then
 * the name and date the server stored put on the cached row. It never posts
 * the roster itself: the route writes the row, dated, and `/members` keeps a
 * dated name over an older copy.
 */

let sequence = 0;
const createMockTeam = (overrides: Partial<Team> = {}): Team => ({
  id: `team-${++sequence}`,
  name: 'NameTeam',
  passwordHash: 'secret',
  members: [{ id: 'admin-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' }],
  archivedMembers: [],
  customTemplates: [],
  retrospectives: [],
  globalActions: [],
  ...overrides
});

const flush = () => new Promise(resolve => setTimeout(resolve, 50));

type FetchCall = { url: string; body: Record<string, unknown> };
type Override = { ok: boolean; status: number; body?: unknown; html?: boolean } | null;

describe('dataService.renameMember', () => {
  let dataService: typeof import('../services/dataService').dataService;
  let mockTeam: Team;
  let calls: FetchCall[];
  let respond: (url: string, body: Record<string, unknown>) => Override;
  const nameCalls = () => calls.filter(c => /\/member\/name$/.test(c.url));

  beforeEach(async () => {
    vi.resetModules();
    calls = [];
    respond = () => null;
    global.fetch = vi.fn().mockImplementation(async (url: string, options?: { body?: string }) => {
      const urlPath = url.toString();
      const body = JSON.parse(options?.body || '{}');
      calls.push({ url: urlPath, body });

      const override = respond(urlPath, body);
      if (override) {
        return {
          ok: override.ok,
          status: override.status,
          json: async () => {
            if (override.html) throw new SyntaxError('Unexpected token \'<\', "<!DOCTYPE "... is not valid JSON');
            return override.body;
          }
        };
      }
      if (urlPath === '/api/team/create') {
        mockTeam = createMockTeam({ name: body.name });
        return { ok: true, status: 201, json: async () => ({ team: structuredClone(mockTeam), sessionToken: `token-${mockTeam.id}` }) };
      }
      if (/\/member\/name$/.test(urlPath)) {
        return { ok: true, status: 200, json: async () => ({ success: true, name: String(body.name).trim(), nameAt: 1234 }) };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    }) as unknown as typeof fetch;
    dataService = (await import('../services/dataService')).dataService;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const createTeam = async () => {
    const team = await dataService.createTeam('Alpha', 'secret-password', 'fac@example.com');
    await flush();
    calls = [];
    return team;
  };

  it('posts the name on its route, with the session it was changed in, and nothing else', async () => {
    const team = await createTeam();

    await dataService.renameMember('admin-1', 'Jeanne', 'retro-1');
    await flush();

    expect(calls.map(c => c.url)).toEqual([`/api/team/${team.id}/member/name`]);
    expect(nameCalls()[0].body).toMatchObject({ memberId: 'admin-1', name: 'Jeanne', sessionId: 'retro-1', sessionToken: `token-${team.id}` });
  });

  it('sends the name cleaned by the shared rule, and no session id when none is given', async () => {
    await createTeam();
    await dataService.renameMember('admin-1', '  Jeanne \t d’Arc ');
    expect(nameCalls()[0].body.name).toBe('Jeanne d’Arc');
    expect(nameCalls()[0].body).not.toHaveProperty('sessionId');
  });

  it('puts the stored name and date on the cached row, as a new row in a new list, and resolves with them', async () => {
    const team = await createTeam();
    const cached = dataService.getTeam(team.id)!;
    const rowBefore = cached.members[0];
    const listBefore = cached.members;

    const renamed = await dataService.renameMember('admin-1', 'Jeanne');

    const after = dataService.getTeam(team.id)!;
    expect(renamed).toEqual({ name: 'Jeanne', nameAt: 1234 });
    expect(after.members[0]).toEqual({ ...rowBefore, name: 'Jeanne', nameAt: 1234 });
    expect(after.members[0]).not.toBe(rowBefore);
    expect(after.members).not.toBe(listBefore);
    expect(rowBefore.name).toBe('Facilitator');
  });

  // A refresh answered while the write ran can hold a later rename of the
  // same person (from their other device): the late answer must not take it back.
  it('keeps a later rename a refresh brought in while the answer was on its way', async () => {
    const team = await createTeam();
    respond = (url) => /\/member\/name$/.test(url) ? { ok: true, status: 200, body: { success: true, name: 'Jeanne', nameAt: 1234 } } : null;
    const cached = dataService.getTeam(team.id)!;
    cached.members = [{ ...cached.members[0], name: 'Jeanne d’Arc', nameAt: 5000 }];

    const renamed = await dataService.renameMember('admin-1', 'Jeanne');

    expect(dataService.getTeam(team.id)!.members[0]).toMatchObject({ name: 'Jeanne d’Arc', nameAt: 5000 });
    expect(renamed).toEqual({ name: 'Jeanne d’Arc', nameAt: 5000 });
  });

  // A participant who renames right after joining: the join's roster post is
  // still queued, and the route only renames a row the team lists.
  it('waits for the writes queued before it, so a join lands before its rename', async () => {
    const team = await createTeam();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const answer = global.fetch as unknown as (url: string, options?: { body?: string }) => Promise<unknown>;
    global.fetch = vi.fn(async (url: string, options?: { body?: string }) => {
      if (/\/members$/.test(url.toString())) await gate;
      return answer(url, options);
    }) as unknown as typeof fetch;

    const joiner = dataService.addMember(team.id, 'Ada');
    const pending = dataService.renameMember(joiner.id, 'Ada Lovelace');
    await flush();
    expect(nameCalls()).toHaveLength(0);

    release();
    await pending;
    expect(calls.map(c => c.url.split('/').pop())).toEqual(['members', 'name']);
  });

  // Value: protects=a rename is sent after at most 3 s even when a write queued before it never settles; fails_when=the wait-cap race is removed and the rename awaits the queue alone; why_new=the test above releases the queue, so an uncapped wait still passes it; seam=none; no_claim=real network timing (fetch mocked to hang; fake clock; unit only)
  it('sends the rename once the wait for queued writes runs out, when one of them never settles', async () => {
    const team = await createTeam();
    const answer = global.fetch as unknown as (url: string, options?: { body?: string }) => Promise<unknown>;
    global.fetch = vi.fn(async (url: string, options?: { body?: string }) => {
      if (/\/members$/.test(url.toString())) return new Promise(() => {});
      return answer(url, options);
    }) as unknown as typeof fetch;
    vi.useFakeTimers();

    const joiner = dataService.addMember(team.id, 'Ada');
    const pending = dataService.renameMember(joiner.id, 'Ada Lovelace');
    await vi.advanceTimersByTimeAsync(2_900);
    expect(nameCalls()).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(200);
    expect(nameCalls()).toHaveLength(1);
    await expect(pending).resolves.toEqual({ name: 'Ada Lovelace', nameAt: 1234 });
  });

  describe('an answer that arrives late', () => {
    const holdNameAnswers = () => {
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const answer = global.fetch as unknown as (url: string, options?: { body?: string }) => Promise<unknown>;
      global.fetch = vi.fn(async (url: string, options?: { body?: string }) => {
        if (/\/member\/name$/.test(url.toString())) await gate;
        return answer(url, options);
      }) as unknown as typeof fetch;
      return () => release();
    };

    it('is kept off the cache after a sign-out, and still answers its caller', async () => {
      const team = await createTeam();
      const release = holdNameAnswers();

      const pending = dataService.renameMember('admin-1', 'Jeanne');
      await flush();
      dataService.logout();
      release();

      await expect(pending).resolves.toEqual({ name: 'Jeanne', nameAt: 1234 });
      expect(dataService.getTeam(team.id)).toBeFalsy();
    });

    it("is kept off another team's cache when that team logged in meanwhile", async () => {
      await createTeam();
      const release = holdNameAnswers();

      const pending = dataService.renameMember('admin-1', 'Jeanne');
      await flush();
      const other = await dataService.createTeam('Beta', 'secret-password', 'fac@example.com');
      release();
      await pending;

      expect(dataService.getTeam(other.id)!.members[0].name).toBe('Facilitator');
    });
  });

  it('retries a pod of the previous release (an HTML 404) until one that serves the route answers', async () => {
    await createTeam();
    let attempts = 0;
    respond = (url) => /\/member\/name$/.test(url) && attempts++ < 2 ? { ok: false, status: 404, html: true } : null;
    vi.useFakeTimers();

    const saving = dataService.renameMember('admin-1', 'Jeanne');
    await vi.advanceTimersByTimeAsync(10_000);

    await expect(saving).resolves.toEqual({ name: 'Jeanne', nameAt: 1234 });
    expect(nameCalls()).toHaveLength(3);
  });

  it('says at once that another member holds the name, and leaves the cache as it was', async () => {
    const team = await createTeam();
    respond = (url) => /\/member\/name$/.test(url) ? { ok: false, status: 409, body: { error: 'name_taken' } } : null;
    vi.useFakeTimers();

    const saving = dataService.renameMember('admin-1', 'Grace');
    const outcome = expect(saving).rejects.toThrow('Another member of the team already uses this name.');
    await vi.advanceTimersByTimeAsync(10_000);
    await outcome;

    expect(nameCalls()).toHaveLength(1);
    expect(dataService.getTeam(team.id)!.members[0].name).toBe('Facilitator');
  });

  // Answers of a pod that serves the route, which no retry will change: each
  // retry is one more request against them while the person watches "Saving…".
  it.each([
    [400, 'invalid_name'],
    [400, 'invalid_member'],
    [404, 'member_not_found'],
    [401, 'team_not_found'],
    [401, 'invalid_token'],
    [401, 'invalid_password'],
    [429, 'too_many_requests'],
  ])('says at once that a %i %s cannot be saved, without sending it again', async (status, code) => {
    await createTeam();
    respond = (url) => /\/member\/name$/.test(url) ? { ok: false, status, body: { error: code } } : null;
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const saving = dataService.renameMember('admin-1', 'Jeanne');
    const outcome = expect(saving).rejects.toThrow('The name could not be saved.');
    await vi.advanceTimersByTimeAsync(10_000);
    await outcome;

    expect(nameCalls()).toHaveLength(1);
  });

  it('throws without sending anything when signed out, or for a name the route would refuse', async () => {
    await expect(dataService.renameMember('admin-1', 'Jeanne')).rejects.toThrow('The name could not be saved.');
    await createTeam();
    await expect(dataService.renameMember('admin-1', '   ')).rejects.toThrow('The name could not be saved.');
    await expect(dataService.renameMember('', 'Jeanne')).rejects.toThrow('The name could not be saved.');
    expect(nameCalls()).toHaveLength(0);
  });

  it('keeps the cache as it was when the answer carries no name it can read', async () => {
    const team = await createTeam();
    respond = (url) => /\/member\/name$/.test(url) ? { ok: true, status: 200, body: { success: true, name: 42 } } : null;
    await expect(dataService.renameMember('admin-1', 'Jeanne')).rejects.toThrow('The name could not be saved.');
    expect(dataService.getTeam(team.id)!.members[0].name).toBe('Facilitator');
  });

  it('throws sentences the screens translate', async () => {
    const { NAME_NOT_SAVED, NAME_TAKEN } = await import('../services/dataService');
    const en = createTranslator('en');
    const fr = createTranslator('fr');
    expect(translateErrorMessage(NAME_NOT_SAVED, en)).toBe('The name could not be saved.');
    expect(translateErrorMessage(NAME_NOT_SAVED, fr)).toBe("Le nom n'a pas pu être enregistré.");
    expect(translateErrorMessage(NAME_TAKEN, en)).toBe('Another member of the team already uses this name.');
    expect(translateErrorMessage(NAME_TAKEN, fr)).toBe("Un autre membre de l'équipe utilise déjà ce nom.");
  });
});

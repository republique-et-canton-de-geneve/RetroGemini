import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { writeTeamAgreements, type AgreementApiDeps } from '../services/agreementsApi';
import type { Team } from '../types';

/**
 * The client side of the team agreement routes (docs/agents/agreements.md):
 * one rollout-tolerant POST per gesture, the route's own refusals final, the
 * answered list replacing the cached team's copy.
 */

const team = (id: string, extra: Partial<Team> = {}): Team => ({ id, name: id, members: [], retrospectives: [], healthChecks: [], globalActions: [], ...extra } as unknown as Team);

type Post = AgreementApiDeps['postAcrossRolloutFor'];

const depsFor = (cached: Team | null, answer: { data: unknown; error: string | null }, options: { credentials?: boolean } = {}) => {
  const post = vi.fn(async () => answer) as unknown as Post & ReturnType<typeof vi.fn>;
  const deps: AgreementApiDeps = {
    getAuthenticatedTeam: () => cached,
    hasTeamCredentials: () => options.credentials ?? true,
    postAcrossRolloutFor: post
  };
  return { deps, post: post as unknown as ReturnType<typeof vi.fn> };
};

describe('writeTeamAgreements', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  // The rollout retry re-sends the same body, a lost answer included: the id
  // lets the server tell a re-send of this add from a second one.
  it('sends each add with a request id of its own, which every re-send of it carries', async () => {
    const { deps, post } = depsFor(team('t1'), { data: { agreements: [] }, error: null });
    await writeTeamAgreements('add', { text: 'Cameras on' }, deps);
    await writeTeamAgreements('add', { text: 'Cameras on' }, deps);
    const [first, second] = post.mock.calls.map(([, body]) => body as Record<string, unknown>);
    expect(first).toEqual({ text: 'Cameras on', requestId: expect.stringMatching(/^req_[A-Za-z0-9_-]{16}$/) });
    expect(second.requestId).toEqual(expect.stringMatching(/^req_[A-Za-z0-9_-]{16}$/));
    expect(second.requestId).not.toBe(first.requestId);

    await writeTeamAgreements('add', { text: 'Kept', requestId: 'req_given' }, deps);
    expect((post.mock.calls[2] as [string, Record<string, unknown>])[1].requestId).toBe('req_given');
    await writeTeamAgreements('edit', { agreementId: 'agr_1', text: 'Edited' }, deps);
    expect((post.mock.calls[3] as [string, Record<string, unknown>])[1]).toEqual({ agreementId: 'agr_1', text: 'Edited' });
  });

  it('posts the gesture to its route and treats only the route’s own refusals as final', async () => {
    const { deps, post } = depsFor(team('t1'), { data: { agreements: [] }, error: null });
    await writeTeamAgreements('archive', { agreementId: 'agr_1' }, deps);
    expect(post).toHaveBeenCalledTimes(1);
    const [endpoint, body, isFinal] = post.mock.calls[0] as [string, Record<string, unknown>, (code: string) => boolean];
    expect(endpoint).toBe('/api/team/t1/agreements/archive');
    expect(body).toEqual({ agreementId: 'agr_1' });
    for (const code of ['invalid_text', 'invalid_request', 'invalid_agreement', 'agreements_forbidden', 'agreement_not_found', 'agreements_limit']) {
      expect(isFinal(code), code).toBe(true);
    }
    // An older pod's HTML 404 reads as an unknown error: retried across the rollout.
    expect(isFinal('unknown_error')).toBe(false);
  });

  it('writes nothing without a team or its credentials', async () => {
    const signedOut = depsFor(null, { data: null, error: null });
    expect(await writeTeamAgreements('add', { text: 'x' }, signedOut.deps)).toEqual({ ok: false, error: 'failed' });
    expect(signedOut.post).not.toHaveBeenCalled();

    const noCredentials = depsFor(team('t1'), { data: null, error: null }, { credentials: false });
    expect(await writeTeamAgreements('add', { text: 'x' }, noCredentials.deps)).toEqual({ ok: false, error: 'failed' });
    expect(noCredentials.post).not.toHaveBeenCalled();
  });

  it('says a full list and a refused credential in words of their own, anything else as a failure', async () => {
    expect(await writeTeamAgreements('add', {}, depsFor(team('t1'), { data: null, error: 'agreements_limit' }).deps))
      .toEqual({ ok: false, error: 'limit' });
    expect(await writeTeamAgreements('restore', {}, depsFor(team('t1'), { data: null, error: 'agreements_forbidden' }).deps))
      .toEqual({ ok: false, error: 'forbidden' });
    expect(await writeTeamAgreements('edit', {}, depsFor(team('t1'), { data: null, error: 'unknown_error' }).deps))
      .toEqual({ ok: false, error: 'failed' });
    expect(warn).toHaveBeenCalled();
    // A logout while the write ran: no error, no answer.
    expect(await writeTeamAgreements('delete', {}, depsFor(team('t1'), { data: null, error: null }).deps))
      .toEqual({ ok: false, error: 'failed' });
    // An answer without a list is not this route's.
    expect(await writeTeamAgreements('delete', {}, depsFor(team('t1'), { data: { success: true }, error: null }).deps))
      .toEqual({ ok: false, error: 'failed' });
  });

  it('answers the stored list, well-formed entries only, and keeps it in the cached team', async () => {
    const cached = team('t1');
    const stored = [{ id: 'agr_1', text: 'Cameras on', createdAt: 1 }, { id: 'bad id!', text: 'x', createdAt: 2 }, 'junk'];
    const result = await writeTeamAgreements('add', { text: 'Cameras on' }, depsFor(cached, {
      data: { success: true, agreements: stored, agreement: stored[0] },
      error: null
    }).deps);
    expect(result).toEqual({ ok: true, agreements: [stored[0]], agreement: stored[0] });
    expect(cached.agreements).toEqual([stored[0]]);
  });

  it('leaves another team’s cache alone when the session changed team while the write ran', async () => {
    const first = team('t1');
    const other = team('t2', { agreements: [{ id: 'agr_9', text: 'Theirs', createdAt: 9 }] });
    let calls = 0;
    const deps: AgreementApiDeps = {
      // The team at the start of the write, another one once it answers.
      getAuthenticatedTeam: () => (calls++ === 0 ? first : other),
      hasTeamCredentials: () => true,
      postAcrossRolloutFor: (async () => ({ data: { agreements: [{ id: 'agr_1', text: 'Ours', createdAt: 1 }] }, error: null })) as Post
    };
    const result = await writeTeamAgreements('add', { text: 'Ours' }, deps);
    expect(result.ok).toBe(true);
    expect(other.agreements).toEqual([{ id: 'agr_9', text: 'Theirs', createdAt: 9 }]);
    expect(first.agreements).toBeUndefined();
  });
});

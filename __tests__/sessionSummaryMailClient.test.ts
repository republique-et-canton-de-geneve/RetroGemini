import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendSummaryMail, summaryMailAvailable } from '../services/sessionSummaryMail';

/**
 * The browser's side of the summary e-mail (docs/agents/export-share.md): a
 * status that is false whenever it cannot be told, and a send that never
 * throws and says what happened in a code the dialog can put in words.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getAuthenticatedPassword: vi.fn(() => null),
    getSessionToken: vi.fn(() => 'rg1.token')
  }
}));

const respond = (status: number, body: unknown) =>
  vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('whether the summary e-mail is offered', () => {
  it('is what the server says, and false whenever the answer is not one', async () => {
    globalThis.fetch = respond(200, { email: true });
    expect(await summaryMailAvailable('team 1')).toBe(true);
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    expect(String(url)).toContain('/api/team/team%201/session-summary/status');
    expect(JSON.parse(String(init?.body))).toEqual({ sessionToken: 'rg1.token' });

    globalThis.fetch = respond(200, { email: 'yes' });
    expect(await summaryMailAvailable('team-1')).toBe(false);
    globalThis.fetch = respond(200, '<!doctype html>');
    expect(await summaryMailAvailable('team-1')).toBe(false);
    globalThis.fetch = respond(404, 'Cannot POST');
    expect(await summaryMailAvailable('team-1')).toBe(false);
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await summaryMailAvailable('team-1')).toBe(false);
  });
});

describe('sending a summary', () => {
  const request = {
    teamId: 'team-1',
    sessionType: 'retrospective' as const,
    sessionId: 'retro-1',
    memberId: 'ada',
    recipientIds: ['ada', 'bob'],
    language: 'fr'
  };

  it('names the session and the members by id, and answers the counts', async () => {
    globalThis.fetch = respond(200, { sent: 2, failed: 0, skipped: 1 });
    expect(await sendSummaryMail(request)).toEqual({ ok: true, sent: 2, failed: 0, skipped: 1 });
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({
      sessionToken: 'rg1.token',
      sessionType: 'retrospective',
      sessionId: 'retro-1',
      memberId: 'ada',
      recipientIds: ['ada', 'bob'],
      language: 'fr'
    });
  });

  it('reads counts that are not counts as none', async () => {
    globalThis.fetch = respond(200, { sent: 'two', failed: -1 });
    expect(await sendSummaryMail(request)).toEqual({ ok: true, sent: 0, failed: 0, skipped: 0 });
  });

  it('answers the route code of a refusal, and a code of its own for anything else', async () => {
    globalThis.fetch = respond(403, { error: 'facilitator_only' });
    expect(await sendSummaryMail(request)).toEqual({ ok: false, error: 'facilitator_only' });
    globalThis.fetch = respond(429, 'Too many requests');
    expect(await sendSummaryMail(request)).toEqual({ ok: false, error: 'too_many_summaries' });
    globalThis.fetch = respond(404, '<!doctype html>');
    expect(await sendSummaryMail(request)).toEqual({ ok: false, error: 'failed' });
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await sendSummaryMail(request)).toEqual({ ok: false, error: 'network' });
  });
});

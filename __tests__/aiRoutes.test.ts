import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import { registerAiRoutes } from '../server/routes/aiRoutes.js';
import { createTeamService } from '../server/services/teamService.js';

const request = async (app: express.Express, path: string, init: Parameters<typeof fetch>[1] = {}) => {
  const server = app.listen(0);
  try {
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind test server');
    }
    return await fetch(`http://127.0.0.1:${address.port}${path}`, init);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
};

const createAiServiceMock = () => ({
  suggestGroupTitle: vi.fn(async () => 'Suggested title'),
  suggestTicketGroups: vi.fn(async () => ({ groups: [] })),
  generateRetroSummary: vi.fn(async () => 'Summary'),
  generateReleaseAnalysis: vi.fn(async () => 'analysis'),
  reviewActionProposals: vi.fn(async () => ({ reviews: [] }))
});

type SessionClaims = { teamId: string; visitorId: string | null; createdAt: number; sessionEpoch?: string | null } | null;
type AuthState = { exists: boolean; sessionEpoch: string; revokedAt: number | null };

// The team service is the real one: the AI routes decide through it, on the
// team's auth row (decision D3b), so a double of it would test nothing.
const createApp = ({
  aiService = createAiServiceMock(),
  validateSessionToken = vi.fn((_token: string): SessionClaims => ({ teamId: 'team-1', visitorId: null, createdAt: 0, sessionEpoch: '0' })),
  loadTeamAuthState = vi.fn(async (_teamId: string): Promise<AuthState> => ({ exists: true, sessionEpoch: '0', revokedAt: null })),
  loadTeam = vi.fn(async () => ({ id: 'team-1', name: 'Team One' }))
} = {}) => {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  const dataStore = { loadTeam, loadTeamAuthState };
  const tokenService = { validateSessionToken };
  registerAiRoutes({
    app,
    tokenService,
    teamService: createTeamService({ dataStore, tokenService }),
    aiService
  });
  return { app, aiService, validateSessionToken, loadTeamAuthState, loadTeam };
};

const aiEndpoints = [
  { path: '/api/ai/suggest-group-title', body: { ticketTexts: ['a', 'b'] }, serviceCall: 'suggestGroupTitle' },
  {
    path: '/api/ai/suggest-groups',
    body: { tickets: [{ id: 't1', text: 'a' }, { id: 't2', text: 'b' }] },
    serviceCall: 'suggestTicketGroups'
  },
  { path: '/api/ai/generate-retro-summary', body: { sessionData: { name: 'Retro' } }, serviceCall: 'generateRetroSummary' },
  {
    path: '/api/ai/generate-release-analysis',
    body: { retrospectives: [{ id: 'r1' }] },
    serviceCall: 'generateReleaseAnalysis'
  },
  {
    path: '/api/ai/review-actions',
    body: { topic: { title: 'Communication' }, proposals: [{ id: 'p1', text: 'Mieux communiquer' }] },
    serviceCall: 'reviewActionProposals'
  }
] as const;

describe('AI route authentication', () => {
  it.each(aiEndpoints)('rejects $path without a session token before calling the AI service', async ({ path, body, serviceCall }) => {
    const validateSessionToken = vi.fn((_token: string): SessionClaims => null);
    const { app, aiService, loadTeamAuthState, loadTeam } = createApp({ validateSessionToken });

    const response = await request(app, path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'unauthorized' });
    expect(aiService[serviceCall]).not.toHaveBeenCalled();
    expect(loadTeamAuthState).not.toHaveBeenCalled();
    expect(loadTeam).not.toHaveBeenCalled();
  });

  it.each(aiEndpoints)('rejects $path when the token references a missing team', async ({ path, body, serviceCall }) => {
    const loadTeamAuthState = vi.fn(async (): Promise<AuthState> => ({ exists: false, sessionEpoch: '0', revokedAt: null }));
    const { app, aiService } = createApp({ loadTeamAuthState });

    const response = await request(app, path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, sessionToken: 'stale-token' })
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'unauthorized' });
    expect(aiService[serviceCall]).not.toHaveBeenCalled();
  });

  it('accepts an authenticated suggest-group-title call', async () => {
    const { app, aiService, validateSessionToken, loadTeamAuthState, loadTeam } = createApp();

    const response = await request(app, '/api/ai/suggest-group-title', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionToken: 'valid-token', ticketTexts: ['Great teamwork', 'Good communication'] })
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ title: 'Suggested title' });
    expect(validateSessionToken).toHaveBeenCalledWith('valid-token');
    expect(loadTeamAuthState).toHaveBeenCalledWith('team-1');
    // The team's existence comes from its auth row: the record, which these
    // routes never use, is not parsed for it.
    expect(loadTeam).not.toHaveBeenCalled();
    expect(aiService.suggestGroupTitle).toHaveBeenCalledWith(['Great teamwork', 'Good communication']);
  });

  it.each(aiEndpoints)('rejects $path with session_revoked when a password change revoked the token (decision D3b)', async ({ path, body, serviceCall }) => {
    const loadTeamAuthState = vi.fn(async (): Promise<AuthState> => ({ exists: true, sessionEpoch: 'rotated', revokedAt: 1 }));
    const { app, aiService } = createApp({ loadTeamAuthState });

    const response = await request(app, path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, sessionToken: 'valid-token' })
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'session_revoked' });
    expect(aiService[serviceCall]).not.toHaveBeenCalled();
  });

  it('accepts an authenticated retro summary call', async () => {
    const { app, aiService } = createApp();

    const response = await request(app, '/api/ai/generate-retro-summary', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionToken: 'valid-token', sessionData: { name: 'Sprint 42' } })
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ summary: 'Summary' });
    expect(aiService.generateRetroSummary).toHaveBeenCalledWith({ name: 'Sprint 42' });
  });

  it('still validates input after authentication', async () => {
    const { app, aiService } = createApp();

    const response = await request(app, '/api/ai/suggest-group-title', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionToken: 'valid-token', ticketTexts: [] })
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'missing_ticket_texts' });
    expect(aiService.suggestGroupTitle).not.toHaveBeenCalled();
  });

  it('truncates release analysis prompt fields before calling the AI service', async () => {
    const { app, aiService } = createApp();

    const retrospectives = Array.from({ length: 50 }, (_, index) => ({ id: `retro-${index}` }));
    const response = await request(app, '/api/ai/generate-release-analysis', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionToken: 'valid-token',
        retrospectives,
        customPrompt: 'x'.repeat(5000),
        additionalInstructions: 'y'.repeat(5000)
      })
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ analysis: 'analysis' });
    expect(aiService.generateReleaseAnalysis).toHaveBeenCalledWith(expect.objectContaining({
      retrospectives,
      customPrompt: 'x'.repeat(4000),
      additionalInstructions: 'y'.repeat(4000)
    }));
  });

  it('never rate-limits authenticated AI requests', async () => {
    const { app, aiService } = createApp();

    const responses = [];
    for (let index = 0; index < 35; index += 1) {
      responses.push(await request(app, '/api/ai/suggest-group-title', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionToken: 'valid-token', ticketTexts: ['a', 'b'] })
      }));
    }

    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(aiService.suggestGroupTitle).toHaveBeenCalledTimes(35);
  });

  it('does not let invalid-token spam consume an authenticated team rate-limit budget', async () => {
    const validateSessionToken = vi.fn((token: string): SessionClaims =>
      token === 'valid-token' ? { teamId: 'team-1', visitorId: null, createdAt: 0, sessionEpoch: '0' } : null
    );
    const { app, aiService } = createApp({ validateSessionToken });

    const spamResponses = [];
    for (let index = 0; index < 31; index += 1) {
      spamResponses.push(await request(app, '/api/ai/suggest-group-title', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionToken: 'garbage-token', ticketTexts: ['a', 'b'] })
      }));
    }

    expect(spamResponses.slice(0, 30).every((response) => response.status === 401)).toBe(true);
    expect(spamResponses[30].status).toBe(429);

    const authenticatedResponse = await request(app, '/api/ai/suggest-group-title', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionToken: 'valid-token', ticketTexts: ['a', 'b'] })
    });

    expect(authenticatedResponse.status).toBe(200);
    expect(aiService.suggestGroupTitle).toHaveBeenCalledTimes(1);
  });

  it('rejects release analysis requests that would silently omit selected retrospectives', async () => {
    const { app, aiService } = createApp();

    const response = await request(app, '/api/ai/generate-release-analysis', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionToken: 'valid-token',
        retrospectives: Array.from({ length: 51 }, (_, index) => ({ id: `retro-${index}` }))
      })
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'too_many_retrospectives', maxRetrospectives: 50 });
    expect(aiService.generateReleaseAnalysis).not.toHaveBeenCalled();
  });
  // The review of a Discuss topic's proposals (46.0) is answered for one topic:
  // what reaches the AI is bounded, whatever a client sends.
  it('refuses an action review with nothing to review', async () => {
    const { app, aiService } = createApp();
    for (const proposals of [undefined, [], [{ id: 'p1', text: '   ' }], [{ id: 42, text: 'x' }]]) {
      const response = await request(app, '/api/ai/review-actions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionToken: 'valid-token', topic: { title: 'T' }, proposals })
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'missing_proposals' });
    }
    expect(aiService.reviewActionProposals).not.toHaveBeenCalled();
  });

  it('answers an action review with 404 when AI is off', async () => {
    const aiService = createAiServiceMock();
    aiService.reviewActionProposals.mockResolvedValueOnce(null as never);
    const { app } = createApp({ aiService });
    const response = await request(app, '/api/ai/review-actions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionToken: 'valid-token', topic: { title: 'T' }, proposals: [{ id: 'p1', text: 'Mieux communiquer' }] })
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'ai_not_enabled' });
    // A screen from before 48.0 sends no other proposal: the AI gets none.
    const [args] = aiService.reviewActionProposals.mock.calls[0] as unknown as [{ otherProposals: string[] }];
    expect(args.otherProposals).toEqual([]);
  });

  it('bounds what an action review hands the AI', async () => {
    const { app, aiService } = createApp();
    const response = await request(app, '/api/ai/review-actions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionToken: 'valid-token',
        retroName: 'r'.repeat(500),
        language: 'de',
        topic: { title: 't'.repeat(900), column: 42, isGroup: 'yes' },
        cards: [
          ...Array.from({ length: 45 }, (_, index) => ({ text: `card ${index}`, comments: Array.from({ length: 15 }, (__, c) => `comment ${c}`) })),
          { text: 7 }
        ],
        proposals: [
          ...Array.from({ length: 25 }, (_, index) => ({ id: `p${index}`, text: 'x'.repeat(900), accepted: index === 0 })),
          null
        ],
        otherTopics: [...Array.from({ length: 45 }, (_, index) => `topic ${index}`), { title: 'not text' }],
        // The topic's other proposals, for context (48.0): texts only, bounded as the proposals are.
        otherProposals: [...Array.from({ length: 25 }, (_, index) => `other ${index} ${'y'.repeat(900)}`), 42, '   ', null]
      })
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reviews: [] });
    const [args] = aiService.reviewActionProposals.mock.calls[0] as unknown as [{
      retroName: string; language: string; topic: { title: string; column?: string; isGroup: boolean };
      cards: { text: string; comments: string[] }[]; proposals: { id: string; text: string; accepted: boolean }[]; otherTopics: string[];
      otherProposals: string[];
    }];
    expect(args.retroName).toHaveLength(200);
    expect(args.language).toBe('en');
    expect(args.topic).toEqual({ title: 't'.repeat(500), column: undefined, isGroup: false });
    expect(args.cards).toHaveLength(30);
    expect(args.cards[0].comments).toHaveLength(10);
    expect(args.proposals).toHaveLength(20);
    expect(args.proposals[0]).toEqual({ id: 'p0', text: 'x'.repeat(500), accepted: true });
    expect(args.otherTopics).toHaveLength(30);
    expect(args.otherProposals).toHaveLength(20);
    expect(args.otherProposals[0]).toBe(`other 0 ${'y'.repeat(492)}`);
  });
});

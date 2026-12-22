import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventEmitter } from 'events';

// Mock http and https modules
const mockRequest = vi.fn();

vi.mock('node:https', () => ({
  default: {
    request: (...args: any[]) => mockRequest('https', ...args),
    Agent: class MockAgent {
      options: any;
      constructor(opts: any) { this.options = opts; }
    }
  }
}));

vi.mock('node:http', () => ({
  default: { request: (...args: any[]) => mockRequest('http', ...args) }
}));

import { createAiService } from '../server/services/aiService';

const mockDataStore = {
  loadGlobalSettings: vi.fn(),
  updateGlobalSettings: vi.fn()
};

/**
 * Helper: set up mockRequest to simulate a successful HTTP response.
 */
const setupMockResponse = (statusCode: number, body: string) => {
  mockRequest.mockImplementation((_protocol: string, _options: any, callback: any) => {
    const res = new EventEmitter() as any;
    res.statusCode = statusCode;

    // Call the callback with the response
    setTimeout(() => {
      callback(res);
      res.emit('data', Buffer.from(body));
      res.emit('end');
    }, 0);

    // Return the request object
    const req = new EventEmitter() as any;
    req.write = vi.fn();
    req.end = vi.fn();
    req.destroy = vi.fn();
    return req;
  });
};

describe('aiService', () => {
  let aiService: ReturnType<typeof createAiService>;

  beforeEach(() => {
    vi.clearAllMocks();
    aiService = createAiService({ dataStore: mockDataStore });
  });

  describe('getAiSettings', () => {
    it('returns null when AI is not configured', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({});
      const result = await aiService.getAiSettings();
      expect(result).toBeNull();
    });

    it('returns null when AI is disabled', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: false, apiUrl: 'https://example.com/v1' }
      });
      const result = await aiService.getAiSettings();
      expect(result).toBeNull();
    });

    it('returns null when apiUrl is empty', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: '' }
      });
      const result = await aiService.getAiSettings();
      expect(result).toBeNull();
    });

    it('returns settings when AI is enabled and configured', async () => {
      const ai = { enabled: true, apiUrl: 'https://example.com/v1', apiKey: 'sk-test', model: 'gpt-4' };
      mockDataStore.loadGlobalSettings.mockResolvedValue({ ai });
      const result = await aiService.getAiSettings();
      expect(result).toEqual(ai);
    });
  });

  describe('suggestGroupTitle', () => {
    it('returns null when AI is not configured', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({});
      const result = await aiService.suggestGroupTitle(['ticket 1', 'ticket 2']);
      expect(result).toBeNull();
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('calls the chat completion API with correct parameters', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1', apiKey: 'sk-abc', model: 'gpt-4o-mini' }
      });

      const responseBody = JSON.stringify({
        choices: [{ message: { content: 'Communication Issues' } }]
      });
      setupMockResponse(200, responseBody);

      const result = await aiService.suggestGroupTitle(['Bad communication', 'Need more meetings']);
      expect(result).toBe('Communication Issues');

      expect(mockRequest).toHaveBeenCalledWith(
        'https',
        expect.objectContaining({
          hostname: 'llm.example.com',
          path: '/v1/chat/completions',
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            'Authorization': 'Bearer sk-abc'
          })
        }),
        expect.any(Function)
      );

      // Verify the body written to the request
      const reqObj = mockRequest.mock.results[0].value;
      const writtenBody = JSON.parse(reqObj.write.mock.calls[0][0]);
      expect(writtenBody.model).toBe('gpt-4o-mini');
      expect(writtenBody.messages).toHaveLength(2);
      expect(writtenBody.messages[1].content).toContain('Bad communication');
      expect(writtenBody.messages[1].content).toContain('Need more meetings');
    });

    it('does not send Authorization header when apiKey is not set', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });

      setupMockResponse(200, JSON.stringify({
        choices: [{ message: { content: 'Test Title' } }]
      }));

      await aiService.suggestGroupTitle(['ticket 1']);

      const requestOptions = mockRequest.mock.calls[0][1];
      expect(requestOptions.headers['Authorization']).toBeUndefined();
    });

    it('does not include model when not set', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });

      setupMockResponse(200, JSON.stringify({
        choices: [{ message: { content: 'Test' } }]
      }));

      await aiService.suggestGroupTitle(['ticket 1']);

      const reqObj = mockRequest.mock.results[0].value;
      const writtenBody = JSON.parse(reqObj.write.mock.calls[0][0]);
      expect(writtenBody.model).toBeUndefined();
    });

    it('throws on API error', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });

      setupMockResponse(500, 'Internal Server Error');

      await expect(aiService.suggestGroupTitle(['ticket 1']))
        .rejects.toThrow('AI API error 500');
    });

    it('strips trailing slashes from apiUrl', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1/' }
      });

      setupMockResponse(200, JSON.stringify({
        choices: [{ message: { content: 'Title' } }]
      }));

      await aiService.suggestGroupTitle(['ticket 1']);

      const requestOptions = mockRequest.mock.calls[0][1];
      expect(requestOptions.path).toBe('/v1/chat/completions');
    });

    it('creates an Agent with rejectUnauthorized false when allowSelfSignedCerts is true', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1', allowSelfSignedCerts: true }
      });

      setupMockResponse(200, JSON.stringify({
        choices: [{ message: { content: 'Title' } }]
      }));

      await aiService.suggestGroupTitle(['ticket 1']);

      const requestOptions = mockRequest.mock.calls[0][1];
      expect(requestOptions.agent).toBeDefined();
      expect(requestOptions.agent.options.rejectUnauthorized).toBe(false);
    });

    it('does not create an agent when allowSelfSignedCerts is false', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1', allowSelfSignedCerts: false }
      });

      setupMockResponse(200, JSON.stringify({
        choices: [{ message: { content: 'Title' } }]
      }));

      await aiService.suggestGroupTitle(['ticket 1']);

      const requestOptions = mockRequest.mock.calls[0][1];
      expect(requestOptions.agent).toBeUndefined();
    });
  });

  describe('generateRetroSummary', () => {
    it('returns null when AI is not configured', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({});
      const result = await aiService.generateRetroSummary({ name: 'Test' });
      expect(result).toBeNull();
    });

    it('generates a summary from session data', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });

      setupMockResponse(200, JSON.stringify({
        choices: [{ message: { content: 'Great retro with key insights.' } }]
      }));

      const sessionData = {
        name: 'Sprint 42 Retro',
        columns: [{ id: 'col1', title: 'Went Well' }],
        tickets: [
          { id: 't1', colId: 'col1', text: 'Good teamwork', groupId: null },
          { id: 't2', colId: 'col1', text: 'Fast delivery', groupId: 'g1' }
        ],
        groups: [{ id: 'g1', title: 'Speed' }],
        actions: [
          { id: 'a1', text: 'Improve CI pipeline', done: false }
        ],
        happiness: { 'u1': 4, 'u2': 5 },
        roti: { 'u1': 3 }
      };

      const result = await aiService.generateRetroSummary(sessionData);
      expect(result).toBe('Great retro with key insights.');

      const reqObj = mockRequest.mock.results[0].value;
      const writtenBody = JSON.parse(reqObj.write.mock.calls[0][0]);
      expect(writtenBody.messages[1].content).toContain('Sprint 42 Retro');
      expect(writtenBody.messages[1].content).toContain('Good teamwork');
      expect(writtenBody.messages[1].content).toContain('Fast delivery');
      expect(writtenBody.messages[1].content).toContain('[Group: Speed]');
      expect(writtenBody.messages[1].content).toContain('Improve CI pipeline');
      expect(writtenBody.messages[1].content).toContain('4.5/5');
    });

    it('returns null when session has no tickets, actions, or votes', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });

      const result = await aiService.generateRetroSummary({ name: 'Empty Retro' });
      expect(result).toBeNull();
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('returns null when session has columns but no tickets', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });

      const result = await aiService.generateRetroSummary({
        name: 'Empty Retro',
        columns: [{ id: 'col1', title: 'Went Well' }],
        tickets: [],
        groups: [],
        actions: [],
        happiness: {},
        roti: {}
      });
      expect(result).toBeNull();
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('generates summary when session has only actions (no tickets)', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });

      setupMockResponse(200, JSON.stringify({
        choices: [{ message: { content: 'Action-focused retro.' } }]
      }));

      const result = await aiService.generateRetroSummary({
        name: 'Actions Only',
        columns: [],
        tickets: [],
        actions: [{ id: 'a1', text: 'Fix CI', done: false }]
      });
      expect(result).toBe('Action-focused retro.');
    });

    // The Welcome step asked another question than the sprint one
    // (docs/agents/mood.md, `moodForAi`): its answers come as `moodCheck`,
    // named, with the end of the scale that is good, since "Workload: 2/5"
    // alone does not say it.
    const promptFor = async (sessionData: Record<string, unknown>) => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });
      setupMockResponse(200, JSON.stringify({ choices: [{ message: { content: 'Summary.' } }] }));
      await aiService.generateRetroSummary({
        name: 'Sprint 43 Retro',
        columns: [{ id: 'col1', title: 'Went Well' }],
        tickets: [{ id: 't1', colId: 'col1', text: 'Good teamwork', groupId: null }],
        ...sessionData
      });
      const reqObj = mockRequest.mock.results[0].value;
      return JSON.parse(reqObj.write.mock.calls[0][0]).messages[1].content as string;
    };

    it('names the opening question another than the sprint one, with its average and its scale', async () => {
      const content = await promptFor({
        happiness: {},
        moodCheck: { question: 'workload', answers: { u1: 2, u2: 3, u3: 'x', u4: 9 } }
      });
      expect(content).toContain('## Opening check (Workload): 2.5/5 average (2 votes, 5 = best)');
      expect(content).not.toContain('Team Happiness');
    });

    it.each([
      ['the sprint question, whose answers come as happiness', { question: 'sprint', answers: { u1: 5 } }],
      ['a question this release does not know', { question: 'weather', answers: { u1: 5 } }],
      ['no valid score', { question: 'energy', answers: { u1: 'high', u2: 6 } }],
      ['no answers', { question: 'energy' }],
      ['not an object', 'energy']
    ])('reads no opening check from %s', async (_what, moodCheck) => {
      const content = await promptFor({ happiness: {}, moodCheck });
      expect(content).not.toContain('Opening check');
    });
  });

  // A lone UTF-16 surrogate the AI server escaped alone (half an emoji) would
  // be stored as a group title or a summary, and PostgreSQL's jsonb refuses
  // the team record holding it: the list of every team fails with it
  // (docs/agents/data-persistence.md). Every reply is made well-formed.
  describe('model text is well-formed before anyone stores it', () => {
    beforeEach(() => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });
    });

    it('replaces a lone surrogate in a suggested group title', async () => {
      setupMockResponse(200, '{"choices":[{"message":{"content":"Release \\ud83d"}}]}');
      const title = await aiService.suggestGroupTitle(['Slow release', 'Late release']);
      expect(title).toBe('Release �');
      expect(title?.isWellFormed()).toBe(true);
    });

    it('replaces a lone surrogate in a retrospective summary', async () => {
      setupMockResponse(200, '{"choices":[{"message":{"content":"A calm sprint \\udc00 overall."}}]}');
      const summary = await aiService.generateRetroSummary({
        name: 'Sprint 12',
        columns: [{ id: 'c1', title: 'Went well' }],
        tickets: [{ id: 't1', colId: 'c1', text: 'Pairing' }]
      });
      expect(summary).toBe('A calm sprint � overall.');
    });
  });

  describe('suggestTicketGroups', () => {
    it('returns null when AI is not configured', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({});
      const result = await aiService.suggestTicketGroups([
        { id: 't1', text: 'a' },
        { id: 't2', text: 'b' }
      ]);
      expect(result).toBeNull();
    });

    it('returns an empty groups list when fewer than two tickets are provided', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });
      const result = await aiService.suggestTicketGroups([{ id: 't1', text: 'only one' }]);
      expect(result).toEqual({ groups: [] });
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('parses valid JSON output and keeps only known ticket ids', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });

      const llmReply = JSON.stringify({
        groups: [
          { title: 'Communication', ticketIds: ['t1', 't2', 'ghost'] },
          { title: 'Tooling', ticketIds: ['t3', 't4'] }
        ]
      });
      setupMockResponse(200, JSON.stringify({ choices: [{ message: { content: llmReply } }] }));

      const result = await aiService.suggestTicketGroups([
        { id: 't1', text: 'Hard to reach the team', colId: 'c1', colTitle: 'Improve' },
        { id: 't2', text: 'Slack notifications missed', colId: 'c1', colTitle: 'Improve' },
        { id: 't3', text: 'CI is flaky', colId: 'c2', colTitle: 'Tools' },
        { id: 't4', text: 'Slow builds', colId: 'c2', colTitle: 'Tools' }
      ]);

      expect(result).toEqual({
        groups: [
          { title: 'Communication', ticketIds: ['t1', 't2'] },
          { title: 'Tooling', ticketIds: ['t3', 't4'] }
        ]
      });
    });

    it('strips markdown fences and prose around the JSON payload', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });

      const wrapped = 'Sure, here you go:\n```json\n' +
        JSON.stringify({ groups: [{ title: 'Theme', ticketIds: ['t1', 't2'] }] }) +
        '\n```';
      setupMockResponse(200, JSON.stringify({ choices: [{ message: { content: wrapped } }] }));

      const result = await aiService.suggestTicketGroups([
        { id: 't1', text: 'a' },
        { id: 't2', text: 'b' }
      ]);
      expect(result?.groups).toEqual([{ title: 'Theme', ticketIds: ['t1', 't2'] }]);
    });

    it('drops single-ticket clusters and duplicate ids across clusters', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });

      const llmReply = JSON.stringify({
        groups: [
          { title: 'First', ticketIds: ['t1', 't2'] },
          { title: 'Tiny', ticketIds: ['t3'] },
          { title: 'Overlap', ticketIds: ['t1', 't4'] }
        ]
      });
      setupMockResponse(200, JSON.stringify({ choices: [{ message: { content: llmReply } }] }));

      const result = await aiService.suggestTicketGroups([
        { id: 't1', text: 'one' },
        { id: 't2', text: 'two' },
        { id: 't3', text: 'three' },
        { id: 't4', text: 'four' }
      ]);

      expect(result?.groups).toEqual([
        { title: 'First', ticketIds: ['t1', 't2'] }
      ]);
    });

    // The title becomes a group's, stored in the session and the team record;
    // half an emoji there is text PostgreSQL's jsonb refuses (utils/textCut.js).
    it('cuts a long title at 80 characters without halving an emoji', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });
      const llmReply = JSON.stringify({ groups: [{ title: `${'d'.repeat(79)}😀 and more`, ticketIds: ['t1', 't2'] }] });
      setupMockResponse(200, JSON.stringify({ choices: [{ message: { content: llmReply } }] }));

      const result = await aiService.suggestTicketGroups([
        { id: 't1', text: 'a' },
        { id: 't2', text: 'b' }
      ]);
      expect(result?.groups).toEqual([{ title: 'd'.repeat(79), ticketIds: ['t1', 't2'] }]);
    });

    it('makes a group title well-formed text before it is stored', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });
      const llmReply = JSON.stringify({ groups: [{ title: 'Release \ud83d', ticketIds: ['t1', 't2'] }] });
      setupMockResponse(200, JSON.stringify({ choices: [{ message: { content: llmReply } }] }));

      const result = await aiService.suggestTicketGroups([{ id: 't1', text: 'a' }, { id: 't2', text: 'b' }]);
      expect(result?.groups).toEqual([{ title: 'Release \ufffd', ticketIds: ['t1', 't2'] }]);
    });

    it('returns an empty list when the LLM emits unparseable output', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({
        ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
      });
      setupMockResponse(200, JSON.stringify({ choices: [{ message: { content: 'not json at all' } }] }));

      const result = await aiService.suggestTicketGroups([
        { id: 't1', text: 'a' },
        { id: 't2', text: 'b' }
      ]);
      expect(result).toEqual({ groups: [] });
    });
  });

  // 49.0: the server checks every action added in a session, one at a time,
  // with the context server/services/proposalReviews.js builds from the stored
  // session. The verdict and its reason are written onto the session, shown to
  // everyone, so the reason is in the session's language.
  describe('checkAction', () => {
    const enabled = () => mockDataStore.loadGlobalSettings.mockResolvedValue({
      ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
    });
    const reply = (content: unknown) =>
      setupMockResponse(200, JSON.stringify({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }));
    const context = {
      sessionKind: 'retrospective',
      sessionName: 'AFC R&S 3/7 2703-Sprint 189',
      language: 'fr',
      topic: { kind: 'group', title: 'Communication', column: 'Went badly' },
      cards: [{ text: 'We learn about releases too late', comments: ['Again this sprint'] }],
      otherTopics: ['CI is slow'],
      otherProposals: ['Weekly PO/dev sync on Monday'],
      action: { id: 'a1', text: 'Mieux communiquer', accepted: false }
    };
    const sent = () => JSON.parse(mockRequest.mock.results[0].value.write.mock.calls[0][0]);

    it('returns null when AI is not configured, without calling it', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({});
      expect(await aiService.checkAction(context)).toBeNull();
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('hands the AI the action and its context, and asks for a reason in the session language', async () => {
      enabled();
      reply({ verdict: 'not_an_action', reason: 'Un souhait, pas une étape.' });

      await aiService.checkAction(context);

      const [system, user] = sent().messages;
      expect(system.content).toMatch(/not_an_action/);
      expect(system.content).toMatch(/Write the reason in French/);
      expect(system.content).toMatch(/whatever the verdict/);
      for (const expected of [
        'AFC R&S 3/7 2703-Sprint 189', 'Communication', 'Went badly', 'We learn about releases too late',
        'Again this sprint', 'CI is slow', 'Weekly PO/dev sync on Monday', 'Action to check: Mieux communiquer'
      ]) {
        expect(user.content).toContain(expected);
      }
      expect(user.content).not.toContain('already accepted');
    });

    it('asks for the language of the action when the session has none', async () => {
      enabled();
      reply({ verdict: 'concrete', reason: 'Clear.' });
      await aiService.checkAction({ ...context, language: null });
      expect(sent().messages[0].content).toMatch(/in the language the action is written in; if unsure, in English/);
    });

    it('describes a health check dimension, a ROTI follow-up, an action linked to nothing and an accepted one', async () => {
      enabled();
      for (const [topic, expected] of [
        [{ kind: 'dimension', title: 'Speed', good: 'We ship fast', bad: 'Everything drags' }, ['health check', 'Speed', 'We ship fast', 'Everything drags']],
        [{ kind: 'follow_up' }, ['ROTI']],
        [{ kind: 'none' }, ['not linked to a topic']]
      ] as const) {
        mockRequest.mockClear();
        reply({ verdict: 'concrete', reason: 'Clear.' });
        await aiService.checkAction({ ...context, sessionKind: topic.kind === 'dimension' ? 'healthcheck' : 'retrospective', topic, action: { ...context.action, accepted: true } });
        const user = sent().messages[1].content;
        for (const text of expected) expect(user).toContain(text);
        expect(user).toContain('(already accepted)');
      }
    });

    it('reads the verdict and its reason, cut at 300 code units and well formed', async () => {
      enabled();
      reply('```json\n' + JSON.stringify({ verdict: 'vague', reason: `  ${'a'.repeat(299)}🚀 and more` }) + '\n```');
      const result = await aiService.checkAction(context);
      expect(result).toEqual({ verdict: 'vague', reason: 'a'.repeat(299) });
    });

    it('throws on an answer it cannot read, or a verdict it does not know', async () => {
      enabled();
      reply('I think it is fine.');
      await expect(aiService.checkAction(context)).rejects.toThrow(/could not be read/);
      reply({ verdict: 'great', reason: 'x' });
      await expect(aiService.checkAction(context)).rejects.toThrow(/could not be read/);
    });
  });

  // The rewording of one action (49.0), asked by the facilitator or its author:
  // what replaces the action's text, never another action (P4).
  describe('rewordAction', () => {
    const enabled = () => mockDataStore.loadGlobalSettings.mockResolvedValue({
      ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
    });
    const reply = (content: unknown) =>
      setupMockResponse(200, JSON.stringify({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }));
    const context = {
      sessionKind: 'retrospective',
      sessionName: 'AFC R&S 3/7 2703-Sprint 189',
      language: 'fr',
      topic: { kind: 'group', title: 'Communication', column: 'Went badly' },
      cards: [{ text: 'We learn about releases too late', comments: ['Again this sprint'] }],
      otherTopics: ['CI is slow'],
      otherProposals: ['Weekly PO/dev sync on Monday'],
      action: { id: 'a1', text: 'Mieux communiquer', accepted: false },
      check: { verdict: 'not_an_action', reason: 'Un souhait, pas une étape.' }
    };
    const sent = () => JSON.parse(mockRequest.mock.results[0].value.write.mock.calls[0][0]);

    it('returns null when AI is not configured, without calling it', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({});
      expect(await aiService.rewordAction(context)).toBeNull();
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('asks for rewordings that replace the action, with its context and its check, in the session language', async () => {
      enabled();
      reply({ rewordings: ['Publier le calendrier des releases chaque lundi', 'Ajouter les dates de release au wiki de l\'équipe'] });

      await aiService.rewordAction(context);

      const [system, user] = sent().messages;
      expect(system.content).toMatch(/2 to 3 rewordings/);
      expect(system.content).toMatch(/replaces its text/);
      expect(system.content).toMatch(/Document in our team practices/);
      expect(system.content).toMatch(/Write the rewordings in French/);
      for (const expected of [
        'AFC R&S 3/7 2703-Sprint 189', 'Communication', 'We learn about releases too late', 'Weekly PO/dev sync on Monday',
        'not_an_action', 'Un souhait, pas une étape.', 'Action to reword: Mieux communiquer'
      ]) {
        expect(user.content).toContain(expected);
      }
    });

    it('asks for the language of the action when the session has none, and says nothing of a check it has not', async () => {
      enabled();
      reply({ rewordings: ['Share the release calendar every Monday'] });
      await aiService.rewordAction({ ...context, language: null, check: null });
      const [system, user] = sent().messages;
      expect(system.content).toMatch(/in the language the action is written in; if unsure, in English/);
      expect(user.content).not.toContain('not_an_action');
    });

    it('reads up to three rewordings, well formed and cut, never the action itself nor another proposal', async () => {
      enabled();
      reply('```json\n' + JSON.stringify({
        rewordings: [
          `  ${'a'.repeat(299)}🚀 and more`,
          'Mieux  communiquer',
          'weekly po/dev sync on monday',
          '   ',
          42,
          'Publier le calendrier des releases chaque lundi',
          'Publier le calendrier des releases chaque lundi ',
          'Ajouter les dates de release au wiki',
          'Demander au PO la date de chaque release'
        ]
      }) + '\n```');
      expect(await aiService.rewordAction(context)).toEqual({
        rewordings: ['a'.repeat(299), 'Publier le calendrier des releases chaque lundi', 'Ajouter les dates de release au wiki']
      });
    });

    it('throws on an answer it cannot read, or one with no rewording', async () => {
      enabled();
      reply('Here are some ideas.');
      await expect(aiService.rewordAction(context)).rejects.toThrow(/could not be read/);
      reply({ rewordings: ['Mieux communiquer', ''] });
      await expect(aiService.rewordAction(context)).rejects.toThrow(/no rewording/);
    });
  });

});

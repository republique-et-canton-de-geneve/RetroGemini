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

  // The facilitator's review of the actions proposed on a Discuss topic (46.0):
  // each proposal judged concrete, vague or not an action, and the ones that
  // are not concrete given a few concrete actions to propose instead.
  describe('reviewActionProposals', () => {
    const enabled = () => mockDataStore.loadGlobalSettings.mockResolvedValue({
      ai: { enabled: true, apiUrl: 'https://llm.example.com/v1' }
    });
    const reply = (content: unknown) =>
      setupMockResponse(200, JSON.stringify({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }));
    const input = {
      retroName: 'AFC R&S 3/7 2703-Sprint 189',
      language: 'fr',
      topic: { title: 'Communication', column: 'Went badly', isGroup: true },
      cards: [
        { text: 'We learn about releases too late', comments: ['Again this sprint'] },
        { text: 'PO and devs talk past each other', comments: [] }
      ],
      proposals: [
        { id: 'p1', text: 'Mieux communiquer', accepted: false },
        { id: 'p2', text: 'Weekly 15-minute PO/dev sync on Monday, run by Léa', accepted: true }
      ],
      otherTopics: ['CI is slow']
    };

    it('returns null when AI is not configured', async () => {
      mockDataStore.loadGlobalSettings.mockResolvedValue({});
      expect(await aiService.reviewActionProposals(input)).toBeNull();
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('reviews nothing, without calling the AI, when nothing is proposed', async () => {
      enabled();
      expect(await aiService.reviewActionProposals({ ...input, proposals: [] })).toEqual({ reviews: [] });
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('hands the AI the topic, its cards, their comments and every proposal', async () => {
      enabled();
      reply({ reviews: [] });

      await aiService.reviewActionProposals(input);

      const written = JSON.parse(mockRequest.mock.results[0].value.write.mock.calls[0][0]);
      const [system, user] = written.messages;
      expect(system.content).toMatch(/not_an_action/);
      expect(system.content).toMatch(/French/);
      for (const expected of [
        'AFC R&S 3/7 2703-Sprint 189', 'Communication', 'Went badly', 'We learn about releases too late',
        'Again this sprint', 'PO and devs talk past each other', '[p1] Mieux communiquer',
        '[p2] Weekly 15-minute PO/dev sync on Monday, run by Léa (already accepted)', 'CI is slow'
      ]) {
        expect(user.content).toContain(expected);
      }
      expect(user.content).not.toContain('Other actions already proposed');
    });

    // 48.0: the screen asks about one proposal at a time, and sends the
    // topic's other proposals so that a suggestion never repeats one of them.
    it("hands the AI the topic's other proposals for context, never to review", async () => {
      enabled();
      reply({ reviews: [
        { id: 'p1', verdict: 'vague', reason: 'Too broad.', suggestions: ['Share the release calendar every Monday'] },
        { id: 'Weekly 15-minute PO/dev sync on Monday', verdict: 'concrete', reason: '', suggestions: [] }
      ] });

      const result = await aiService.reviewActionProposals({
        ...input,
        proposals: [input.proposals[0]],
        otherProposals: ['Weekly 15-minute PO/dev sync on Monday', 'Send a daily release mail']
      });

      const written = JSON.parse(mockRequest.mock.results[0].value.write.mock.calls[0][0]);
      const [system, user] = written.messages;
      expect(user.content).toContain(
        'Other actions already proposed on this topic, for context only (do not review them):\n- Weekly 15-minute PO/dev sync on Monday\n- Send a daily release mail'
      );
      expect(user.content.indexOf('Other actions already proposed')).toBeLessThan(user.content.indexOf('Proposed actions to review:'));
      expect(user.content).toContain('Proposed actions to review:\n- [p1] Mieux communiquer');
      expect(system.content).toMatch(/Never suggest an action already proposed on the topic/);
      expect(result!.reviews.map((review: { id: string }) => review.id)).toEqual(['p1']);
    });

    // The owner's test of 46.0 (2026-11-30): a reason held a missing owner
    // against a proposal, though the next step assigns owners, and the
    // suggestions for "Arrêter de bloquer avant d'avoir essayé" were
    // practices themselves ("Propose an alternative before rejecting an idea").
    it('asks for actions the team finishes in the next sprint, never judges the owner, and turns a practice into documenting it', async () => {
      enabled();
      reply({ reviews: [] });

      await aiService.reviewActionProposals(input);

      const written = JSON.parse(mockRequest.mock.results[0].value.write.mock.calls[0][0]);
      const system: string = written.messages[0].content;
      expect(system).toMatch(/finish during the next sprint/);
      expect(system).toMatch(/the next step of the retrospective assigns each action its owner/);
      expect(system).toMatch(/Never call a proposal vague because it names no owner/);
      expect(system).toMatch(/A practice is not an action/);
      expect(system).toMatch(/"Document in our team practices: /);
      expect(system).toMatch(/A suggestion is never a practice/);
    });

    it('keeps one review per proposal it was asked about, at most three suggestions, and none for a concrete action', async () => {
      enabled();
      reply({
        reviews: [
          { id: 'p1', verdict: 'not_an_action', reason: ' A goal, not an action. ', suggestions: ['A', ' B ', '', 42, 'C', 'D'] },
          { id: 'p2', verdict: 'concrete', reason: '', suggestions: ['dropped'] },
          { id: 'ghost', verdict: 'vague', reason: 'invented id', suggestions: ['x'] },
          { id: 'p1', verdict: 'vague', reason: 'a second review of p1', suggestions: ['y'] }
        ]
      });

      expect(await aiService.reviewActionProposals(input)).toEqual({
        reviews: [
          { id: 'p1', verdict: 'not_an_action', reason: 'A goal, not an action.', suggestions: ['A', 'B', 'C'] },
          { id: 'p2', verdict: 'concrete', reason: '', suggestions: [] }
        ]
      });
    });

    it('drops a review whose verdict it does not know, and cuts a long suggestion', async () => {
      enabled();
      reply({
        reviews: [
          { id: 'p1', verdict: 'maybe', reason: 'unknown verdict', suggestions: ['x'] },
          { id: 'p2', verdict: 'vague', reason: 'No owner, no date.', suggestions: [`${'s'.repeat(299)}😀 tail`] }
        ]
      });

      expect(await aiService.reviewActionProposals(input)).toEqual({
        reviews: [{ id: 'p2', verdict: 'vague', reason: 'No owner, no date.', suggestions: ['s'.repeat(299)] }]
      });
    });

    // A batch of vague proposals can reach the output limit (Codex review,
    // PR #582): the cut reply lost its closing brackets and read as an empty
    // review. It is continued where it stopped, as the release analysis is.
    const replies = (contents: Array<{ content: string; finishReason?: string }>) => {
      let call = 0;
      mockRequest.mockImplementation((_protocol: string, _options: any, callback: any) => {
        const current = contents[Math.min(call, contents.length - 1)];
        call += 1;
        const res = new EventEmitter() as any;
        res.statusCode = 200;
        setTimeout(() => {
          callback(res);
          res.emit('data', Buffer.from(JSON.stringify({ choices: [{ message: { content: current.content }, finish_reason: current.finishReason ?? 'stop' }] })));
          res.emit('end');
        }, 0);
        const req = new EventEmitter() as any;
        req.write = vi.fn();
        req.end = vi.fn();
        req.destroy = vi.fn();
        return req;
      });
    };

    it('continues a reply cut at the output limit, and reads the whole of it', async () => {
      enabled();
      replies([
        { content: '{"reviews":[{"id":"p1","verdict":"not_an_action","reason":"A goal.","sugg', finishReason: 'length' },
        { content: 'estions":["Do X"]}]}' }
      ]);

      expect(await aiService.reviewActionProposals(input)).toEqual({
        reviews: [{ id: 'p1', verdict: 'not_an_action', reason: 'A goal.', suggestions: ['Do X'] }]
      });
      expect(mockRequest).toHaveBeenCalledTimes(2);
    });

    // A model that finishes its JSON and keeps writing to the output limit
    // must still be read (adversarial review, PR #582): "cut" is not "unfinished".
    it('reads a complete review even when the model kept writing to the output limit', async () => {
      enabled();
      replies([
        { content: '{"reviews":[{"id":"p1","verdict":"vague","reason":"Too broad.","suggestions":["Do X"]}]}\n\nSome closing notes', finishReason: 'length' },
        { content: ' that go on', finishReason: 'length' },
        { content: ' and on', finishReason: 'length' }
      ]);

      expect(await aiService.reviewActionProposals(input)).toEqual({
        reviews: [{ id: 'p1', verdict: 'vague', reason: 'Too broad.', suggestions: ['Do X'] }]
      });
    });

    it('fails, rather than answering an empty review, when a continued reply cannot be read', async () => {
      enabled();
      replies([
        { content: '{"reviews":[{"id":"p1","verdict":"vague"', finishReason: 'length' },
        { content: '```json\n{"reviews":[]}' }
      ]);

      await expect(aiService.reviewActionProposals(input)).rejects.toThrow(/could not be read/);
    });

    it('fails, rather than answering an empty review, when the reply stays cut', async () => {
      enabled();
      replies([{ content: '{"reviews":[{"id":"p1","verdict":"vague","reason":"x', finishReason: 'length' }]);

      await expect(aiService.reviewActionProposals(input)).rejects.toThrow(/output limit/);
    });

    // A lone surrogate escape the model writes decodes to text PostgreSQL's
    // jsonb refuses once a suggestion is proposed and stored
    // (docs/agents/data-persistence.md; red team, PR #582).
    it('makes the reason and the suggestions well-formed text', async () => {
      enabled();
      reply({ reviews: [{ id: 'p1', verdict: 'vague', reason: 'Too broad \ud83d', suggestions: ['Do X \udc00 now'] }] });

      const result = await aiService.reviewActionProposals(input);
      expect(result?.reviews[0].reason).toBe('Too broad \ufffd');
      expect(result?.reviews[0].suggestions).toEqual(['Do X \ufffd now']);
      expect(result?.reviews[0].suggestions[0].isWellFormed()).toBe(true);
    });

    it('reads a reply wrapped in a fence and prose, and reviews nothing from an unreadable one', async () => {
      enabled();
      reply('Here you go:\n```json\n{"reviews":[{"id":"p1","verdict":"vague","reason":"Too broad.","suggestions":["Do X"]}]}\n```');
      expect(await aiService.reviewActionProposals(input)).toEqual({
        reviews: [{ id: 'p1', verdict: 'vague', reason: 'Too broad.', suggestions: ['Do X'] }]
      });

      reply('not json at all');
      expect(await aiService.reviewActionProposals(input)).toEqual({ reviews: [] });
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

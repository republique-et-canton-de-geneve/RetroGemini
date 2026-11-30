import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import DiscussPhase from '../components/session/DiscussPhase';
import type { ActionItem, RetroSession, User } from '../types';
import { appFetch } from '../services/publicPath';
import { effectivePair } from './helpers/tailwindTheme';

/**
 * The facilitator's AI review of a Discuss topic's proposals (46.0): only the
 * facilitator can ask, only on a topic with something to review, and the answer
 * stays on their screen until they propose a suggestion, which then becomes a
 * proposal like any other.
 */

vi.mock('../services/publicPath', () => ({ appFetch: vi.fn() }));
vi.mock('../services/dataService', () => ({ dataService: { getSessionToken: vi.fn(() => 'token-1') } }));
vi.mock('../services/sessionRevocation', () => ({ noteRevokedResponse: vi.fn(async () => false) }));

const facilitator: User = { id: 'fac-1', name: 'Claire', color: 'bg-indigo-500', role: 'facilitator' };
const participant: User = { id: 'p-1', name: 'Lucas', color: 'bg-emerald-500', role: 'participant' };

const action = (id: string, text: string, overrides: Partial<ActionItem> = {}): ActionItem => ({
  id, text, assigneeId: null, done: false, type: 'proposal', linkedTicketId: 'g1', proposalVotes: {}, ...overrides
});

const session = (actions: ActionItem[]): RetroSession => ({
  id: 's1', teamId: 'team-1', name: 'AFC R&S 3/7 2703-Sprint 189', date: '2026-11-30', status: 'IN_PROGRESS', phase: 'DISCUSS',
  participants: [facilitator, participant], icebreakerQuestion: '', templateLanguage: 'fr',
  columns: [{ id: 'bad', title: 'Went badly', color: 'bg-rose-50', border: 'border-rose-300', icon: 'sentiment_dissatisfied', text: 'text-rose-700', ring: 'ring-rose-200', customColor: '#F43F5E' }],
  settings: { isAnonymous: false, maxVotes: 5, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false, revealRoti: false, timerSeconds: 0, timerRunning: false, timerInitial: 0 },
  tickets: [
    { id: 't1', colId: 'bad', text: 'We learn about releases too late', authorId: 'p-1', groupId: 'g1', votes: [],
      comments: [{ id: 'c1', authorId: 'fac-1', authorName: 'Claire', text: 'Again this sprint', createdAt: '2026-11-30' }] },
    { id: 't2', colId: 'bad', text: 'PO and devs talk past each other', authorId: 'p-1', groupId: 'g1', votes: [] },
    { id: 't3', colId: 'bad', text: 'CI is slow', authorId: 'p-1', groupId: null, votes: [] }
  ],
  groups: [{ id: 'g1', title: 'Communication', colId: 'bad', votes: [] }],
  actions, happiness: {}, roti: {}, finishedUsers: []
});

const PROPOSALS = [
  action('p1', 'Mieux communiquer'),
  action('p2', 'Weekly 15-minute PO/dev sync on Monday', { type: 'new' }),
  action('p3', 'Rejected idea', { rejected: true })
];

const discussProps = ({ user = facilitator, aiEnabled = true, actions = PROPOSALS, onProposeSuggestion = vi.fn() } = {}) => {
  const current = session(actions);
  return {
    session: current,
    currentUser: user,
    participantsCount: 2,
    isFacilitator: user.role === 'facilitator',
    sortedItems: [
      { id: 'g1', text: 'Communication', votes: 5, type: 'group' as const, ref: current.groups[0] },
      { id: 't3', text: 'CI is slow', votes: 2, type: 'ticket' as const, ref: current.tickets[2] }
    ],
    activeDiscussTicket: 'g1',
    setActiveDiscussTicket: vi.fn(),
    updateSession: vi.fn(),
    handleToggleNextTopicVote: vi.fn(),
    discussRefs: { current: {} },
    editingProposalId: null,
    editingProposalText: '',
    setEditingProposalText: vi.fn(),
    handleSaveProposalEdit: vi.fn(),
    handleCancelProposalEdit: vi.fn(),
    handleStartEditProposal: vi.fn(),
    handleDeleteProposal: vi.fn(),
    handleVoteProposal: vi.fn(),
    handleAcceptProposal: vi.fn(),
    handleUndoAcceptProposal: vi.fn(),
    handleRejectProposal: vi.fn(),
    handleUndoRejectProposal: vi.fn(),
    handleAddProposal: vi.fn(),
    newProposalText: '',
    setNewProposalText: vi.fn(),
    handleDirectAddAction: vi.fn(),
    setPhase: vi.fn(),
    aiEnabled,
    onProposeSuggestion
  };
};

const renderDiscuss = (options: Parameters<typeof discussProps>[0] = {}) => {
  const props = discussProps(options);
  return { onProposeSuggestion: props.onProposeSuggestion, ...render(<DiscussPhase {...props} />) };
};

const answer = (body: unknown, ok = true) =>
  vi.mocked(appFetch).mockResolvedValue({ ok, status: ok ? 200 : 500, json: async () => body } as Response);

const REVIEWS = {
  reviews: [
    { id: 'p1', verdict: 'not_an_action', reason: 'A goal, not something one can do.', suggestions: ['Hold a 15-minute release briefing each Monday', 'Publish the release calendar on the team page'] },
    { id: 'p2', verdict: 'concrete', reason: '', suggestions: [] }
  ]
};

beforeEach(() => {
  vi.mocked(appFetch).mockReset();
});

describe('Discuss: the AI review of a topic’s proposals', () => {
  it('is offered to the facilitator only, with AI on and something to review', () => {
    const { unmount } = renderDiscuss();
    expect(screen.getByRole('button', { name: 'Review with AI' })).toBeTruthy();
    unmount();

    for (const props of [{ user: participant }, { aiEnabled: false }, { actions: [action('p3', 'Rejected idea', { rejected: true })] }]) {
      const view = renderDiscuss(props);
      expect(screen.queryByRole('button', { name: 'Review with AI' })).toBeNull();
      view.unmount();
    }
  });

  it('sends the topic, its cards and comments, and the proposals not rejected', async () => {
    answer(REVIEWS);
    renderDiscuss();
    fireEvent.click(screen.getByRole('button', { name: 'Review with AI' }));
    await screen.findByText('A goal, not something one can do.');

    expect(appFetch).toHaveBeenCalledTimes(1);
    const [path, init] = vi.mocked(appFetch).mock.calls[0];
    expect(path).toBe('/api/ai/review-actions');
    expect(JSON.parse(String(init?.body))).toEqual({
      sessionToken: 'token-1',
      retroName: 'AFC R&S 3/7 2703-Sprint 189',
      language: 'fr',
      topic: { title: 'Communication', column: 'Went badly', isGroup: true },
      cards: [
        { text: 'We learn about releases too late', comments: ['Again this sprint'] },
        { text: 'PO and devs talk past each other', comments: [] }
      ],
      proposals: [
        { id: 'p1', text: 'Mieux communiquer', accepted: false },
        { id: 'p2', text: 'Weekly 15-minute PO/dev sync on Monday', accepted: true }
      ],
      otherTopics: ['CI is slow']
    });
  });

  it('says each verdict in words, and puts a suggestion to the vote once', async () => {
    answer(REVIEWS);
    const { onProposeSuggestion } = renderDiscuss();
    fireEvent.click(screen.getByRole('button', { name: 'Review with AI' }));
    const panel = await screen.findByRole('region', { name: 'AI review of the proposals' });

    const rows = within(panel).getAllByRole('listitem').filter((row) => row.hasAttribute('data-review-verdict'));
    expect(rows.map((row) => row.getAttribute('data-review-verdict'))).toEqual(['not_an_action', 'concrete']);
    expect(within(rows[0]).getByText('Not an action')).toBeTruthy();
    expect(within(rows[1]).getByText('Concrete action')).toBeTruthy();
    expect(within(rows[1]).queryByRole('button', { name: /^Propose/ })).toBeNull();

    const propose = within(rows[0]).getByRole('button', { name: 'Propose “Hold a 15-minute release briefing each Monday”' });
    fireEvent.click(propose);
    expect(onProposeSuggestion).toHaveBeenCalledWith('g1', 'Hold a 15-minute release briefing each Monday');

    // The same button now says it was proposed, and proposes nothing again.
    const proposed = within(rows[0]).getByRole('button', { name: 'Proposed “Hold a 15-minute release briefing each Monday”' });
    expect(proposed.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(proposed);
    expect(onProposeSuggestion).toHaveBeenCalledTimes(1);
  });

  it('reads at 4.5:1: the verdicts, the reason and the suggestions', async () => {
    answer(REVIEWS);
    renderDiscuss();
    fireEvent.click(screen.getByRole('button', { name: 'Review with AI' }));
    const panel = await screen.findByRole('region', { name: 'AI review of the proposals' });

    for (const text of ['Not an action', 'Concrete action', 'A goal, not something one can do.', 'Publish the release calendar on the team page', 'Only you can see this review. A suggestion you propose is put to the vote like any other proposal.']) {
      const pair = effectivePair(within(panel).getByText(text));
      expect(pair.ratio, `${text}: ${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  // A saved edit keeps the proposal's id: the verdict given to the old text
  // must not stand beside the new one (Codex review, PR #582).
  it('leaves out a proposal edited since the review, and says how many changed', async () => {
    answer(REVIEWS);
    const view = renderDiscuss();
    fireEvent.click(screen.getByRole('button', { name: 'Review with AI' }));
    await screen.findByText('A goal, not something one can do.');

    const edited = PROPOSALS.map((proposal) => (proposal.id === 'p1' ? { ...proposal, text: 'Share the release calendar every Monday' } : proposal));
    view.rerender(<DiscussPhase {...discussProps({ actions: edited })} />);

    const panel = screen.getByRole('region', { name: 'AI review of the proposals' });
    expect(within(panel).queryByText('A goal, not something one can do.')).toBeNull();
    expect(within(panel).queryByText('Not an action')).toBeNull();
    expect(within(panel).getByText('Concrete action')).toBeTruthy();
    // Said in the live region, so a screen reader hears it too.
    expect(within(panel).getByRole('status').textContent)
      .toBe('1 proposal reviewed. 1 proposal changed since this review. Review again to check it.');
  });

  // Every reviewed proposal deleted since: the panel says so, never nothing
  // (adversarial review, PR #582).
  it('says so when every reviewed proposal is gone', async () => {
    answer(REVIEWS);
    const view = renderDiscuss();
    fireEvent.click(screen.getByRole('button', { name: 'Review with AI' }));
    await screen.findByText('A goal, not something one can do.');

    view.rerender(<DiscussPhase {...discussProps({ actions: [action('p9', 'A new idea')] })} />);
    const panel = screen.getByRole('region', { name: 'AI review of the proposals' });
    expect(within(panel).getByRole('status').textContent).toBe('The proposals reviewed are no longer on this topic.');
  });

  // The review button is disabled while the review runs: closing then must
  // land on the proposal field, never on the page body (WCAG 2.4.3).
  it('closes back to the proposal field while the review still runs', async () => {
    vi.mocked(appFetch).mockImplementationOnce(() => new Promise<Response>(() => {}));
    renderDiscuss();
    fireEvent.click(screen.getByRole('button', { name: 'Review with AI' }));
    await screen.findByRole('region', { name: 'AI review of the proposals' });

    fireEvent.click(screen.getByRole('button', { name: 'Close the AI review' }));
    expect(document.activeElement).toBe(screen.getByPlaceholderText('Propose an action...'));
  });

  // Rejecting "Mieux communiquer" is the natural next step after "Not an
  // action": its concrete suggestions must stay on offer (red team, PR #582).
  it('keeps the review of a proposal the facilitator then rejects, suggestions included', async () => {
    answer(REVIEWS);
    const view = renderDiscuss();
    fireEvent.click(screen.getByRole('button', { name: 'Review with AI' }));
    await screen.findByText('A goal, not something one can do.');

    const rejected = PROPOSALS.map((proposal) => (proposal.id === 'p1' ? { ...proposal, rejected: true } : proposal));
    view.rerender(<DiscussPhase {...discussProps({ actions: rejected })} />);

    const panel = screen.getByRole('region', { name: 'AI review of the proposals' });
    expect(within(panel).getByText('Not an action')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Propose “Hold a 15-minute release briefing each Monday”' })).toBeTruthy();
    expect(within(panel).queryByText('The AI gave no review this time. Try again.')).toBeNull();
  });

  it('closes back to the proposal field once no proposal is left to review', async () => {
    answer({ reviews: [REVIEWS.reviews[0]] });
    const only = [action('p1', 'Mieux communiquer')];
    const view = renderDiscuss({ actions: only });
    fireEvent.click(screen.getByRole('button', { name: 'Review with AI' }));
    await screen.findByText('A goal, not something one can do.');

    view.rerender(<DiscussPhase {...discussProps({ actions: [{ ...only[0], rejected: true }] })} />);
    expect(screen.queryByRole('button', { name: 'Review with AI' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close the AI review' }));
    expect(document.activeElement).toBe(screen.getByPlaceholderText('Propose an action...'));
  });

  // One live region, kept from the request to the answer, says the outcome
  // (WCAG 4.1.3): the verdict list appearing tells a screen reader nothing.
  it('says in one live region that the review is under way, then what it found', async () => {
    let release: (value: Response) => void = () => {};
    vi.mocked(appFetch).mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }));
    renderDiscuss();
    fireEvent.click(screen.getByRole('button', { name: 'Review with AI' }));

    const panel = await screen.findByRole('region', { name: 'AI review of the proposals' });
    const status = within(panel).getByRole('status');
    expect(status.textContent).toBe('The AI is reviewing the proposals…');

    release({ ok: true, status: 200, json: async () => REVIEWS } as Response);
    await waitFor(() => expect(status.textContent).toBe('2 proposals reviewed.'));
    expect(within(panel).getByRole('status')).toBe(status);
  });

  it('says when the review failed, and closes back to its button', async () => {
    answer({ error: 'ai_error' }, false);
    renderDiscuss();
    const run = screen.getByRole('button', { name: 'Review with AI' });
    fireEvent.click(run);
    expect((await screen.findByRole('alert')).textContent).toBe('The review could not be done. Try again in a moment.');

    fireEvent.click(screen.getByRole('button', { name: 'Close the AI review' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'AI review of the proposals' })).toBeNull());
    expect(document.activeElement).toBe(run);
  });
});

// Value: protects=a slower earlier review answer never overwrites a newer one, and a malformed review is never drawn; fails_when=the latestRequest guard or readReviews filter is removed; why_new=tests above send one request with well-formed reviews; seam=none; no_claim=server and AI answers (appFetch mocked; unit only)
describe('useActionReviews: answers that arrive late or malformed', () => {
  it('keeps the newer answer when an older one arrives after it, and drops reviews it cannot draw', async () => {
    const { renderHook, act } = await import('@testing-library/react');
    const { useActionReviews } = await import('../components/session/actionReview');
    let releaseFirst: (value: Response) => void = () => {};
    vi.mocked(appFetch)
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { releaseFirst = resolve; }))
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ reviews: [
        { id: 'p1', verdict: 'vague', reason: 'Too broad.', suggestions: ['Do X'] },
        { id: 'p2', verdict: 'maybe', reason: '', suggestions: [] },
        { id: 'p3', verdict: 'vague', reason: 'r', suggestions: [42] }
      ] }) } as Response);
    const request = { retroName: 'R', language: 'en' as const, topic: { title: 'T', column: undefined, isGroup: false }, cards: [], proposals: [{ id: 'p1', text: 'a', accepted: false }], otherTopics: [] };
    const { result } = renderHook(() => useActionReviews());

    let first: Promise<void> = Promise.resolve();
    await act(async () => { first = result.current.run('g1', request); });
    await act(async () => { await result.current.run('g1', request); });
    expect(result.current.reviews.g1.reviews.map((review) => review.id)).toEqual(['p1']);

    await act(async () => {
      releaseFirst({ ok: true, status: 200, json: async () => ({ reviews: [{ id: 'old', verdict: 'concrete', reason: '', suggestions: [] }] }) } as Response);
      await first;
    });
    expect(result.current.reviews.g1.status).toBe('done');
    expect(result.current.reviews.g1.reviews.map((review) => review.id)).toEqual(['p1']);
  });
});

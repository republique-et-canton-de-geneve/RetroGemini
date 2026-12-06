import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import DiscussPhase from '../components/session/DiscussPhase';
import type { ActionItem, RetroSession, User } from '../types';
import { appFetch } from '../services/publicPath';
import { effectivePair } from './helpers/tailwindTheme';

/**
 * The facilitator's AI review of the actions proposed on a Discuss topic
 * (46.0), one proposal at a time from 48.0: only the facilitator can ask,
 * from the row of a proposal still to decide, and the answer stays on their
 * screen, inside that proposal's card, until they propose a suggestion, which
 * then becomes a proposal like any other. Reviewing every proposal at once
 * drew one large block under the list, far from what it judged.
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

/** The card of a proposal still to decide, or of a decided one. */
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-proposal-row="${id}"]`)!;
const decidedRow = (state: 'accepted' | 'rejected') => document.querySelector<HTMLElement>(`[data-proposal-state="${state}"]`)!;
const reviewButtonOf = (id: string) => within(rowOf(id)).getByRole('button', { name: 'Review with AI' });
const reviewOf = (text: string) => screen.findByRole('region', { name: `AI review of “${text}”` });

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

describe('Discuss: the AI review of one proposal', () => {
  it('is offered on each proposal still to decide, to the facilitator only, with AI on', () => {
    const { unmount } = renderDiscuss({ actions: [...PROPOSALS, action('p4', 'Publish the release notes'), action('p5', '   ')] });
    expect(screen.getAllByRole('button', { name: 'Review with AI' })).toHaveLength(2);
    expect(reviewButtonOf('p1')).toBeTruthy();
    expect(reviewButtonOf('p4')).toBeTruthy();
    // A decided proposal offers none (the review helps decide), nor a blank one.
    expect(within(decidedRow('accepted')).queryByRole('button', { name: 'Review with AI' })).toBeNull();
    expect(within(decidedRow('rejected')).queryByRole('button', { name: 'Review with AI' })).toBeNull();
    expect(within(rowOf('p5')).queryByRole('button', { name: 'Review with AI' })).toBeNull();
    unmount();

    for (const props of [{ user: participant }, { aiEnabled: false }]) {
      const view = renderDiscuss(props);
      expect(screen.queryByRole('button', { name: 'Review with AI' })).toBeNull();
      view.unmount();
    }
  });

  it('sends the one proposal, with the topic, its cards and comments, and the other proposals for context', async () => {
    answer(REVIEWS);
    renderDiscuss();
    fireEvent.click(reviewButtonOf('p1'));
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
      proposals: [{ id: 'p1', text: 'Mieux communiquer', accepted: false }],
      // Every other proposal of the topic, decided ones included: the AI
      // reviews none of them and suggests none of them again.
      otherProposals: ['Weekly 15-minute PO/dev sync on Monday', 'Rejected idea'],
      otherTopics: ['CI is slow']
    });
  });

  it("draws the verdict in words inside the proposal's own card, and puts a suggestion to the vote once", async () => {
    answer(REVIEWS);
    const { onProposeSuggestion } = renderDiscuss();
    fireEvent.click(reviewButtonOf('p1'));
    const review = await reviewOf('Mieux communiquer');
    await within(review).findByText('Not an action');

    expect(rowOf('p1').contains(review)).toBe(true);
    expect(screen.getAllByRole('region', { name: /^AI review of/ })).toHaveLength(1);
    expect(review.querySelector('[data-review-verdict]')?.getAttribute('data-review-verdict')).toBe('not_an_action');
    expect(within(review).getByText('A goal, not something one can do.')).toBeTruthy();
    // The proposal is not written out again: the review sits in its card.
    expect(within(review).queryByText('Mieux communiquer')).toBeNull();

    fireEvent.click(within(review).getByRole('button', { name: 'Propose “Hold a 15-minute release briefing each Monday”' }));
    expect(onProposeSuggestion).toHaveBeenCalledWith('g1', 'Hold a 15-minute release briefing each Monday');

    // The same button now says it was proposed, and proposes nothing again.
    const proposed = within(review).getByRole('button', { name: 'Proposed “Hold a 15-minute release briefing each Monday”' });
    expect(proposed.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(proposed);
    expect(onProposeSuggestion).toHaveBeenCalledTimes(1);
    expect(within(review).getByRole('button', { name: 'Propose “Publish the release calendar on the team page”' })).toBeTruthy();
  });

  it('says a concrete proposal is concrete, with nothing to propose', async () => {
    answer({ reviews: [{ id: 'p1', verdict: 'concrete', reason: '', suggestions: [] }] });
    renderDiscuss();
    fireEvent.click(reviewButtonOf('p1'));
    const review = await reviewOf('Mieux communiquer');

    expect(await within(review).findByText('Concrete action')).toBeTruthy();
    expect(within(review).queryByRole('button', { name: /^Propose/ })).toBeNull();
  });

  it('reads at 4.5:1: the note, the verdict, the reason and the suggestions', async () => {
    answer(REVIEWS);
    renderDiscuss();
    fireEvent.click(reviewButtonOf('p1'));
    const review = await reviewOf('Mieux communiquer');
    await within(review).findByText('Not an action');

    for (const text of ['AI review, visible only to you', 'Not an action', 'A goal, not something one can do.', 'Publish the release calendar on the team page']) {
      const pair = effectivePair(within(review).getByText(text));
      expect(pair.ratio, `${text}: ${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  // A saved edit keeps the proposal's id: the verdict given to the old text
  // must not stand beside the new one (Codex review, PR #582).
  it('leaves out the verdict of a proposal edited since, and says so', async () => {
    answer(REVIEWS);
    const view = renderDiscuss();
    fireEvent.click(reviewButtonOf('p1'));
    await screen.findByText('A goal, not something one can do.');

    const edited = PROPOSALS.map((proposal) => (proposal.id === 'p1' ? { ...proposal, text: 'Share the release calendar every Monday' } : proposal));
    view.rerender(<DiscussPhase {...discussProps({ actions: edited })} />);

    const review = await reviewOf('Share the release calendar every Monday');
    expect(within(review).queryByText('Not an action')).toBeNull();
    expect(within(review).queryByText('A goal, not something one can do.')).toBeNull();
    expect(within(review).queryByRole('button', { name: /^Propose/ })).toBeNull();
    // Said in the live region, so a screen reader hears it too.
    expect(within(review).getByRole('status').textContent).toBe('This proposal changed since this review. Review it again to check it.');
  });

  // Rejecting "Mieux communiquer" is the natural next step after "Not an
  // action": its concrete suggestions must stay on offer (red team, PR #582).
  it('keeps the review of a proposal the facilitator then rejects or accepts, suggestions included', async () => {
    answer(REVIEWS);
    const view = renderDiscuss();
    fireEvent.click(reviewButtonOf('p1'));
    await screen.findByText('A goal, not something one can do.');

    for (const decided of [{ rejected: true }, { type: 'new' as const }]) {
      view.rerender(<DiscussPhase {...discussProps({ actions: PROPOSALS.map((proposal) => (proposal.id === 'p1' ? { ...proposal, ...decided } : proposal)) })} />);
      const review = await reviewOf('Mieux communiquer');
      expect(review.closest('[data-proposal-state]')?.getAttribute('data-proposal-state')).toBe(decided.type === 'new' ? 'accepted' : 'rejected');
      expect(within(review).getByText('Not an action')).toBeTruthy();
      expect(within(review).getByRole('button', { name: 'Propose “Hold a 15-minute release briefing each Monday”' })).toBeTruthy();
    }
  });

  // One live region, there from the request on, says the outcome (WCAG
  // 4.1.3): a verdict appearing tells a screen reader nothing.
  it('says in one live region that the review is under way, then the verdict and its reason', async () => {
    let release: (value: Response) => void = () => {};
    vi.mocked(appFetch).mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }));
    renderDiscuss();
    fireEvent.click(reviewButtonOf('p1'));

    const review = await reviewOf('Mieux communiquer');
    const status = within(review).getByRole('status');
    expect(status.textContent).toBe('The AI is reviewing this proposal…');

    release({ ok: true, status: 200, json: async () => REVIEWS } as Response);
    await waitFor(() => expect(within(status).getByText('Not an action')).toBeTruthy());
    expect(within(status).getByText('A goal, not something one can do.')).toBeTruthy();
    expect(within(review).getByRole('status')).toBe(status);
  });

  // Disabled, the button dropped the focus to the page while the review ran
  // (WCAG 2.4.3).
  it('keeps its button focusable while the review runs, and closes back to it', async () => {
    vi.mocked(appFetch).mockImplementationOnce(() => new Promise<Response>(() => {}));
    renderDiscuss();
    const run = reviewButtonOf('p1');
    fireEvent.click(run);
    await reviewOf('Mieux communiquer');

    const busy = within(rowOf('p1')).getByRole('button', { name: 'Reviewing…' });
    expect(busy).toBe(run);
    expect(busy.hasAttribute('disabled')).toBe(false);
    expect(busy.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(busy);
    expect(appFetch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Close the AI review' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: /^AI review of/ })).toBeNull());
    expect(document.activeElement).toBe(reviewButtonOf('p1'));
  });

  it('closes back to the proposal field once its proposal offers no review', async () => {
    answer(REVIEWS);
    const view = renderDiscuss();
    fireEvent.click(reviewButtonOf('p1'));
    await screen.findByText('A goal, not something one can do.');

    view.rerender(<DiscussPhase {...discussProps({ actions: PROPOSALS.map((proposal) => (proposal.id === 'p1' ? { ...proposal, rejected: true } : proposal)) })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close the AI review' }));
    expect(document.activeElement).toBe(screen.getByPlaceholderText('Propose an action...'));
  });

  it('says when the review failed, in the proposal’s card', async () => {
    answer({ error: 'ai_error' }, false);
    renderDiscuss();
    fireEvent.click(reviewButtonOf('p1'));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('The review could not be done. Try again in a moment.');
    expect((await reviewOf('Mieux communiquer')).contains(alert)).toBe(true);
  });

  // A review of another proposal is no review of this one.
  it('says when the AI gave no review of the proposal', async () => {
    answer({ reviews: [{ id: 'p2', verdict: 'concrete', reason: '', suggestions: [] }] });
    renderDiscuss();
    fireEvent.click(reviewButtonOf('p1'));

    const review = await reviewOf('Mieux communiquer');
    await waitFor(() => expect(within(review).getByRole('status').textContent).toBe('The AI gave no review this time. Try again.'));
    expect(within(review).queryByText('Concrete action')).toBeNull();
  });

  it('reviews each proposal on its own: a second review leaves the first in its card', async () => {
    const actions = [action('p1', 'Mieux communiquer'), action('p4', 'Publish the release notes')];
    vi.mocked(appFetch)
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => REVIEWS } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ reviews: [
        { id: 'p4', verdict: 'vague', reason: 'Which notes, and where?', suggestions: ['Post the release notes in the team channel each Friday'] }
      ] }) } as Response);
    renderDiscuss({ actions });

    fireEvent.click(reviewButtonOf('p1'));
    await screen.findByText('A goal, not something one can do.');
    fireEvent.click(reviewButtonOf('p4'));
    const second = await reviewOf('Publish the release notes');
    await within(second).findByText('Which notes, and where?');

    expect(rowOf('p4').contains(second)).toBe(true);
    const first = await reviewOf('Mieux communiquer');
    expect(rowOf('p1').contains(first)).toBe(true);
    expect(within(first).getByText('Not an action')).toBeTruthy();
    expect(JSON.parse(String(vi.mocked(appFetch).mock.calls[1][1]?.body)).otherProposals).toEqual(['Mieux communiquer']);
  });
});

// Value: protects=a slower earlier review answer never overwrites a newer one, a review closed while it runs stays closed, and only a well-formed review of the proposal asked about is drawn; fails_when=the latestRequest guard, the close bump, the readReviews filter or the id match is removed; why_new=tests above send one request with well-formed reviews; seam=none; no_claim=server and AI answers (appFetch mocked; unit only)
describe('useActionReviews: answers that arrive late or malformed', () => {
  const request = {
    retroName: 'R', language: 'en' as const, topic: { title: 'T', column: undefined, isGroup: false }, cards: [],
    proposals: [{ id: 'p1', text: 'a', accepted: false }], otherProposals: [], otherTopics: []
  };
  const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body } as Response);

  it('keeps the newer answer when an older one arrives after it, and draws only a well-formed review of the proposal asked about', async () => {
    const { renderHook, act } = await import('@testing-library/react');
    const { useActionReviews } = await import('../components/session/actionReview');
    let releaseFirst: (value: Response) => void = () => {};
    vi.mocked(appFetch)
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { releaseFirst = resolve; }))
      .mockResolvedValueOnce(ok({ reviews: [
        { id: 'p2', verdict: 'concrete', reason: '', suggestions: [] },
        { id: 'p1', verdict: 'maybe', reason: '', suggestions: [] },
        { id: 'p1', verdict: 'vague', reason: 'r', suggestions: [42] },
        { id: 'p1', verdict: 'vague', reason: 'Too broad.', suggestions: ['Do X'] }
      ] }));
    const { result } = renderHook(() => useActionReviews());

    let first: Promise<void> = Promise.resolve();
    await act(async () => { first = result.current.run('p1', request); });
    await act(async () => { await result.current.run('p1', request); });
    expect(result.current.reviews.p1.review).toEqual({ id: 'p1', verdict: 'vague', reason: 'Too broad.', suggestions: ['Do X'] });

    await act(async () => {
      releaseFirst(ok({ reviews: [{ id: 'p1', verdict: 'concrete', reason: '', suggestions: [] }] }));
      await first;
    });
    expect(result.current.reviews.p1.status).toBe('done');
    expect(result.current.reviews.p1.review?.verdict).toBe('vague');
  });

  it('keeps a review closed while it runs closed when its answer arrives', async () => {
    const { renderHook, act } = await import('@testing-library/react');
    const { useActionReviews } = await import('../components/session/actionReview');
    let release: (value: Response) => void = () => {};
    vi.mocked(appFetch).mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }));
    const { result } = renderHook(() => useActionReviews());

    let pending: Promise<void> = Promise.resolve();
    await act(async () => { pending = result.current.run('p1', request); });
    act(() => result.current.close('p1'));
    await act(async () => {
      release(ok({ reviews: [{ id: 'p1', verdict: 'vague', reason: 'Too broad.', suggestions: ['Do X'] }] }));
      await pending;
    });
    expect(result.current.reviews.p1).toBeUndefined();
  });
});

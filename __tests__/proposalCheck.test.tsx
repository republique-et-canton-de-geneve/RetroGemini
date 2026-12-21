import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProposalCheck from '../components/session/ProposalCheck';
import ProposalActionRow from '../components/session/ProposalActionRow';
import { ActionCheckContext, type ActionCheckEnvironment } from '../components/session/actionCheckContext';
import { actionTextKey } from '../utils/actionCheck.js';
import type { ActionCheck, ActionItem } from '../types';

/**
 * The AI check of one action as every screen draws it (49.0): the verdict in
 * words with its reason behind a toggletip, "in progress" in words, nothing
 * for a failure or a check of another text; the rewording, offered to the
 * facilitator and to the action's author, shown to the asker only; and the
 * way back to the original wording.
 */

vi.mock('../services/dataService', () => ({
  dataService: { getSessionToken: vi.fn(() => 'team-token') }
}));
vi.mock('../services/sessionRevocation', () => ({
  noteRevokedResponse: vi.fn(async () => undefined)
}));

// `RequestInit` is a DOM global ESLint's environment does not name here.
type FetchInit = NonNullable<Parameters<typeof fetch>[1]>;

const TEXT = 'Communicate better';

const done = (verdict: 'concrete' | 'vague' | 'not_an_action', reason = 'A wish, not a step anyone can finish.', text = TEXT): ActionCheck =>
  ({ state: 'done', key: actionTextKey(text), at: '2026-12-07T10:00:00.000Z', verdict, reason });

const action = (extra: Partial<ActionItem> = {}): ActionItem => ({
  id: 'a1',
  text: TEXT,
  assigneeId: null,
  done: false,
  type: 'proposal',
  linkedTicketId: 't1',
  proposalVotes: {},
  authorId: 'author',
  ...extra
});

const environment = (extra: Partial<ActionCheckEnvironment> = {}): ActionCheckEnvironment => ({
  sessionId: 's1',
  aiEnabled: true,
  autoCheck: true,
  currentUserId: 'someone',
  isFacilitator: false,
  onApplyRewording: vi.fn(),
  onRestoreOriginal: vi.fn(),
  ...extra
});

const renderCheck = (item: ActionItem, env: ActionCheckEnvironment = environment(), surface?: 'light' | 'dark') => render(
  <ActionCheckContext.Provider value={env}>
    <ProposalCheck action={item} surface={surface} />
  </ActionCheckContext.Provider>
);

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  vi.clearAllMocks();
});

describe('the indicator of the AI check', () => {
  it('says each verdict in words, as an AI analysis, its icon hidden', () => {
    for (const [verdict, words] of [
      ['concrete', 'AI: concrete action'],
      ['vague', 'AI: needs more detail'],
      ['not_an_action', 'AI: not an action']
    ] as const) {
      const { unmount } = renderCheck(action({ aiReview: done(verdict) }));
      const trigger = screen.getByRole('button', { name: `${words}, show why` });
      expect(trigger.textContent).toContain(words);
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      for (const icon of trigger.querySelectorAll('.material-symbols-outlined')) {
        expect(icon.getAttribute('aria-hidden')).toBe('true');
      }
      unmount();
    }
  });

  it('says an analysis in progress in words', () => {
    renderCheck(action({ aiReview: { state: 'pending', key: actionTextKey(TEXT), at: '2026-12-07T10:00:00.000Z', claim: 'c1' } }));
    expect(screen.getByText('AI analysis in progress…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /show why/ })).toBeNull();
  });

  it('draws nothing for a failure, a check of another text, or no check at all', () => {
    for (const aiReview of [
      { state: 'failed', key: actionTextKey(TEXT), at: null } as ActionCheck,
      done('not_an_action', 'Old reason', 'Another text'),
      undefined
    ]) {
      const { container, unmount } = renderCheck(action({ aiReview }));
      expect(container.textContent).toBe('');
      unmount();
    }
  });

  it('draws nothing while AI is off, nor once the facilitator turned the analysis off', () => {
    for (const env of [environment({ aiEnabled: false }), environment({ autoCheck: false })]) {
      const { container, unmount } = renderCheck(action({ aiReview: done('vague') }), env);
      expect(container.textContent).toBe('');
      unmount();
    }
  });

  it('draws nothing for a rejected proposal', () => {
    const { container } = renderCheck(action({ rejected: true, aiReview: done('vague') }), environment({ isFacilitator: true }));
    expect(container.textContent).toBe('');
  });
});

describe('the reason behind the verdict (toggletip)', () => {
  it('opens on a click and closes on a second one, saying the reason in a status', async () => {
    const user = userEvent.setup();
    renderCheck(action({ aiReview: done('not_an_action') }));
    const trigger = screen.getByRole('button', { name: 'AI: not an action, show why' });

    await user.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(within(screen.getByRole('status')).getByText('A wish, not a step anyone can finish.')).toBeTruthy();

    await user.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('A wish, not a step anyone can finish.')).toBeNull();
  });

  it('opens with Enter or Space, and Escape closes it with the focus on its trigger', async () => {
    const user = userEvent.setup();
    renderCheck(action({ aiReview: done('vague', 'No result anyone can check.') }));
    const trigger = screen.getByRole('button', { name: 'AI: needs more detail, show why' });

    await user.tab();
    expect(document.activeElement).toBe(trigger);
    await user.keyboard('{Enter}');
    expect(screen.getByText('No result anyone can check.')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('No result anyone can check.')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    await user.keyboard(' ');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('closes on a press elsewhere on the page', async () => {
    const user = userEvent.setup();
    render(
      <ActionCheckContext.Provider value={environment()}>
        <ProposalCheck action={action({ aiReview: done('concrete', 'A step anyone can check.') })} />
        <button type="button">Elsewhere</button>
      </ActionCheckContext.Provider>
    );
    await user.click(screen.getByRole('button', { name: 'AI: concrete action, show why' }));
    expect(screen.getByText('A step anyone can check.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(screen.queryByText('A step anyone can check.')).toBeNull();
  });

  it('is no control at all for a verdict given no reason', () => {
    renderCheck(action({ aiReview: done('concrete', '') }));
    expect(screen.getByText('AI: concrete action')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the rewording', () => {
  const answer = (status: number, body: unknown) => fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  );

  it('is offered to the facilitator and to the author, to no one else', () => {
    for (const [env, offered] of [
      [environment({ isFacilitator: true }), true],
      [environment({ currentUserId: 'author' }), true],
      [environment({ currentUserId: 'someone-else' }), false],
      [environment({ isFacilitator: true, aiEnabled: false }), false]
    ] as const) {
      const { unmount } = renderCheck(action({ aiReview: done('vague') }), env);
      expect(!!screen.queryByRole('button', { name: 'Suggest a rewording' }), JSON.stringify(env)).toBe(offered);
      unmount();
    }
  });

  it('stays a gesture once the facilitator turned the analysis off', () => {
    renderCheck(action(), environment({ autoCheck: false, isFacilitator: true }));
    expect(screen.getByRole('button', { name: 'Suggest a rewording' })).toBeTruthy();
  });

  it('asks the server by ids, shows the choices to the asker, and a chosen one replaces the text', async () => {
    const user = userEvent.setup();
    const env = environment({ currentUserId: 'author' });
    let resolve: (value: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise<Response>((settle) => { resolve = settle; }));
    renderCheck(action({ aiReview: done('not_an_action') }), env);

    const ask = screen.getByRole('button', { name: 'Suggest a rewording' });
    await user.click(ask);
    const [url, init] = fetchMock.mock.calls[0] as [string, FetchInit];
    expect(url).toMatch(/\/api\/ai\/reword-action$/);
    expect(JSON.parse(String(init.body))).toEqual({ sessionToken: 'team-token', sessionId: 's1', actionId: 'a1' });
    // While it runs, the button stays focusable and says so.
    const busy = screen.getByRole('button', { name: 'Rewording…' });
    expect(busy.getAttribute('aria-disabled')).toBe('true');
    expect(busy.getAttribute('aria-busy')).toBe('true');

    await act(async () => {
      resolve(new Response(JSON.stringify({ rewordings: ['Share the release calendar every Monday', 'Add the release dates to the team wiki'] })));
    });
    const panel = await screen.findByRole('region', { name: `AI rewordings of “${TEXT}”` });
    expect(within(panel).getByText('AI rewordings, visible only to you')).toBeTruthy();
    await user.click(within(panel).getByRole('button', { name: 'Use “Add the release dates to the team wiki”' }));

    expect(env.onApplyRewording).toHaveBeenCalledWith('a1', 'Add the release dates to the team wiki');
    expect(screen.queryByRole('region', { name: `AI rewordings of “${TEXT}”` })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Suggest a rewording' }));
  });

  it('closes the choices with the focus back on the button that asked', async () => {
    const user = userEvent.setup();
    answer(200, { rewordings: ['Share the release calendar every Monday'] });
    renderCheck(action(), environment({ isFacilitator: true }));
    await user.click(screen.getByRole('button', { name: 'Suggest a rewording' }));
    await user.click(await screen.findByRole('button', { name: 'Close the rewordings' }));
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Suggest a rewording' }));
  });

  it('says in words when no rewording could be written', async () => {
    const user = userEvent.setup();
    for (const failure of [
      () => answer(500, { error: 'ai_error' }),
      () => answer(404, { error: 'ai_not_enabled' }),
      () => answer(200, { rewordings: [] }),
      () => fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    ]) {
      failure();
      const { unmount } = renderCheck(action(), environment({ isFacilitator: true }));
      await user.click(screen.getByRole('button', { name: 'Suggest a rewording' }));
      expect((await screen.findByRole('alert')).textContent).toBe('The rewording could not be done. Try again in a moment.');
      unmount();
    }
  });

  it('drops an answer that arrives once the choices were closed', async () => {
    const user = userEvent.setup();
    let resolve: (value: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise<Response>((settle) => { resolve = settle; }));
    renderCheck(action(), environment({ isFacilitator: true }));
    await user.click(screen.getByRole('button', { name: 'Suggest a rewording' }));
    await user.click(screen.getByRole('button', { name: 'Close the rewordings' }));
    await act(async () => {
      resolve(new Response(JSON.stringify({ rewordings: ['Too late'] })));
    });
    await waitFor(() => expect(screen.queryByText('Too late')).toBeNull());
  });
});

describe('the original wording', () => {
  it('stays in view for everyone, and the facilitator or the author can go back to it', async () => {
    const user = userEvent.setup();
    const reworded = action({ text: 'Share the release calendar every Monday', originalText: TEXT });

    const { unmount } = renderCheck(reworded, environment({ currentUserId: 'someone-else' }));
    expect(screen.getByText(`Original wording: “${TEXT}”`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back to the original' })).toBeNull();
    unmount();

    // Going back needs no AI.
    const env = environment({ currentUserId: 'author', aiEnabled: false });
    renderCheck(reworded, env);
    await user.click(screen.getByRole('button', { name: 'Back to the original' }));
    expect(env.onRestoreOriginal).toHaveBeenCalledWith('a1');
  });

  // The way back goes with the line that offers it: the focus moves on with
  // it, never to the page (WCAG 2.4.3).
  const Restorable: React.FC<{ env?: Partial<ActionCheckEnvironment>; after?: React.ReactNode }> = ({ env = {}, after }) => {
    const [item, setItem] = React.useState(action({ text: 'Share the release calendar every Monday', originalText: TEXT }));
    const value = environment({
      currentUserId: 'author',
      ...env,
      onRestoreOriginal: () => setItem((current) => ({ ...current, text: TEXT, originalText: undefined }))
    });
    return (
      <ActionCheckContext.Provider value={value}>
        <ProposalCheck action={item} />
        {after}
      </ActionCheckContext.Provider>
    );
  };

  it('gives the focus to the rewording button once the original wording is back', async () => {
    const user = userEvent.setup();
    render(<Restorable />);
    await user.click(screen.getByRole('button', { name: 'Back to the original' }));
    expect(screen.queryByText(`Original wording: “${TEXT}”`)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Suggest a rewording' }));
  });

  it('gives the keyboard to the next control once the original wording is back, AI switched off since', () => {
    render(<Restorable env={{ aiEnabled: false }} after={<button type="button">Vote for</button>} />);
    const restore = screen.getByRole('button', { name: 'Back to the original' });
    restore.focus();
    // A key's click: Enter or Space sends one with no count.
    fireEvent.click(restore, { detail: 0 });
    expect(screen.queryByRole('button', { name: 'Back to the original' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Vote for' }));
  });
});

describe('in the proposal row', () => {
  it('draws the check between the text and the votes, in both surfaces', () => {
    for (const surface of ['light', 'dark'] as const) {
      const { container, unmount } = render(
        <ActionCheckContext.Provider value={environment({ isFacilitator: true })}>
          <ProposalActionRow
            proposal={action({ aiReview: done('vague') })}
            participants={[]}
            currentUserId="fac"
            isFacilitator
            isEditing={false}
            editText=""
            onEditTextChange={() => {}}
            onStartEdit={() => {}}
            onSaveEdit={() => {}}
            onCancelEdit={() => {}}
            onVote={() => {}}
            onAccept={() => {}}
            onDelete={() => {}}
            showVoteTypes={false}
            anonymous={false}
            surface={surface}
          />
        </ActionCheckContext.Provider>
      );
      const row = container.querySelector('[data-proposal-row="a1"]') as HTMLElement;
      const check = row.querySelector('[data-action-check="a1"]') as HTMLElement;
      expect(check).toBeTruthy();
      const text = within(row).getByText(TEXT);
      const vote = within(row).getByRole('button', { name: 'Vote for' });
      expect(text.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(check.compareDocumentPosition(vote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      unmount();
    }
  });

  it('draws nothing of it without a session around it', () => {
    const { container } = render(
      <ProposalActionRow
        proposal={action({ aiReview: done('vague') })}
        participants={[]}
        currentUserId="fac"
        isFacilitator
        isEditing={false}
        editText=""
        onEditTextChange={() => {}}
        onStartEdit={() => {}}
        onSaveEdit={() => {}}
        onCancelEdit={() => {}}
        onVote={() => {}}
        onAccept={() => {}}
        onDelete={() => {}}
        showVoteTypes={false}
        anonymous={false}
      />
    );
    expect(container.querySelector('[data-action-check]')).toBeNull();
  });
});

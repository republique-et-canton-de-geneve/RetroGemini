import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProposalActionRow from '../components/session/ProposalActionRow';
import RotiFollowUpActions from '../components/session/RotiFollowUpActions';
import { ROTI_FOLLOW_UP_LINK_ID } from '../components/session/retroConstants';
import type { ActionItem, User } from '../types';

/**
 * Who voted on a proposal, and its text, in both session types and the ROTI
 * follow-ups (docs/agents/accessibility.md, docs/agents/session-shared.md).
 *
 *  - The "x/y voted" list opened on a mouse hover only: a keyboard or a
 *    screen reader could not reach it, a tap reached it by chance. It is a
 *    toggletip now, as the AI check's reason is (ProposalCheck.tsx): a press,
 *    Enter or Space opens it, Escape or a press elsewhere closes it.
 *  - The facilitator edited a proposal by clicking its text, a span with no
 *    keyboard path. The text is a button for the facilitator.
 *  - In an anonymous session the list named who voted and who had not, next
 *    to the vote counts: with two voters and one vote against, everyone knew
 *    whose it was. An anonymous session shows the count, never the names.
 */

const fran: User = { id: 'fran', name: 'Fran', color: 'bg-indigo-500', role: 'facilitator' };
const alice: User = { id: 'p1', name: 'Alice', color: 'bg-red-500', role: 'participant' };
const bob: User = { id: 'p2', name: 'Bob', color: 'bg-blue-500', role: 'participant' };

const proposal = (overrides: Partial<ActionItem> = {}): ActionItem => ({
  id: 'a1',
  text: 'Fix the build',
  assigneeId: null,
  done: false,
  type: 'proposal',
  linkedTicketId: 't1',
  proposalVotes: { p1: 'down' },
  ...overrides
});

const props = {
  participants: [fran, alice, bob],
  currentUserId: fran.id,
  isFacilitator: true,
  isEditing: false,
  editText: '',
  onEditTextChange: vi.fn(),
  onStartEdit: vi.fn(),
  onSaveEdit: vi.fn(),
  onCancelEdit: vi.fn(),
  onVote: vi.fn(),
  onAccept: vi.fn(),
  onDelete: vi.fn(),
  showVoteTypes: true,
  anonymous: false
};

const progressButton = () => screen.getByRole('button', { name: /^1\/2 voted, show who voted$/ });

afterEach(() => {
  vi.clearAllMocks();
});

describe('who voted on a proposal, from the keyboard and by touch', () => {
  it('is a button that opens and closes the list, and says whether it is open', () => {
    render(<ProposalActionRow {...props} proposal={proposal()} />);
    const button = progressButton();

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('group', { name: 'Who voted' })).toBeNull();

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const list = screen.getByRole('group', { name: 'Who voted' });
    expect(button).toHaveAttribute('aria-controls', list.closest('[id]')!.id);
    expect(list.textContent).toContain('Alice');
    expect(list.textContent).toContain('Bob');

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('group', { name: 'Who voted' })).toBeNull();
  });

  it('closes on Escape and gives the focus back to the button from inside the list', () => {
    render(<ProposalActionRow {...props} proposal={proposal()} />);
    fireEvent.click(progressButton());
    const list = screen.getByRole('group', { name: 'Who voted' });

    // The list scrolls when it is long, so the keyboard can reach it.
    expect(list).toHaveAttribute('tabIndex', '0');
    list.focus();
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('group', { name: 'Who voted' })).toBeNull();
    expect(progressButton()).toHaveFocus();
  });

  it('says each vote in words, never by the name of its icon', () => {
    // Reachable from the keyboard, the list is read: its icons read
    // "thumb_down" and "how_to_reg" until they are hidden and said in words.
    const { rerender } = render(
      <ProposalActionRow {...props} proposal={proposal({ proposalVotes: { p1: 'down', p2: 'up', fran: 'neutral' } })} />
    );
    fireEvent.click(screen.getByTestId('proposal-vote-progress'));
    let list = screen.getByRole('group', { name: 'Who voted' });
    const rowOf = (name: string) => within(list).getByText(name).closest('li')!;

    expect(within(rowOf('Alice')).getByText('against')).toBeTruthy();
    expect(within(rowOf('Bob')).getByText('for')).toBeTruthy();
    expect(within(rowOf('Fran')).getByText('neutral')).toBeTruthy();
    for (const icon of list.querySelectorAll('.material-symbols-outlined')) {
      expect(icon).toHaveAttribute('aria-hidden', 'true');
    }

    // With the vote types hidden, a voter's row says no more than "voted",
    // which its heading already says.
    rerender(
      <ProposalActionRow
        {...props}
        showVoteTypes={false}
        proposal={proposal({ proposalVotes: { p1: 'down', p2: 'up', fran: 'neutral' } })}
      />
    );
    list = screen.getByRole('group', { name: 'Who voted' });
    expect(within(list).queryByText('against')).toBeNull();
    for (const icon of list.querySelectorAll('.material-symbols-outlined')) {
      expect(icon).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('closes on a press anywhere else', () => {
    render(
      <div>
        <ProposalActionRow {...props} proposal={proposal()} />
        <p>Elsewhere</p>
      </div>
    );
    fireEvent.click(progressButton());
    fireEvent.mouseDown(within(screen.getByRole('group', { name: 'Who voted' })).getByText('Alice'));
    expect(screen.getByRole('group', { name: 'Who voted' })).toBeTruthy();

    fireEvent.touchStart(screen.getByText('Elsewhere'));
    expect(screen.queryByRole('group', { name: 'Who voted' })).toBeNull();
  });

  it('stays open after a tap, which a phone sends as a hover then a click', async () => {
    vi.useFakeTimers();
    try {
      render(<ProposalActionRow {...props} proposal={proposal()} />);
      const button = progressButton();
      const wrapper = button.parentElement!;

      fireEvent.mouseEnter(wrapper);
      expect(button).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(button);
      fireEvent.mouseLeave(wrapper);
      await act(async () => { vi.advanceTimersByTime(1000); });

      expect(button).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('group', { name: 'Who voted' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * The list is drawn fixed to the window, so the phase header never clips it,
 * and placed beside its count when it opens. Opened by a press, it stays open,
 * so it must not stay where the count was once the page moves under it: a
 * scroll, a resize or a live update (someone proposes above) left it floating
 * over other rows, and a keyboard user who tabbed on could land on a control
 * hidden under it.
 */
describe('who voted, while the page moves under the list', () => {
  const rectAt = (top: number): DOMRect => ({
    top, bottom: top + 24, left: 500, right: 600, width: 100, height: 24, x: 500, y: top, toJSON: () => ({})
  });

  it('closes when the page scrolls under it, and stays open while its own list scrolls', () => {
    render(
      <div data-testid="scroller">
        <ProposalActionRow {...props} proposal={proposal()} />
      </div>
    );
    fireEvent.click(progressButton());
    const list = screen.getByRole('group', { name: 'Who voted' });
    // A long list keeps its scroll to itself, never running on into the page.
    expect(list).toHaveClass('overscroll-contain');

    fireEvent.scroll(list);
    expect(screen.getByRole('group', { name: 'Who voted' })).toBeTruthy();

    fireEvent.scroll(screen.getByTestId('scroller'));
    expect(screen.queryByRole('group', { name: 'Who voted' })).toBeNull();
    expect(progressButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes when the window changes size', () => {
    render(<ProposalActionRow {...props} proposal={proposal()} />);
    fireEvent.click(progressButton());

    fireEvent(window, new Event('resize'));
    expect(screen.queryByRole('group', { name: 'Who voted' })).toBeNull();
  });

  it('closes when the focus moves on past it, and stays open while the focus is in it', () => {
    render(
      <div>
        <ProposalActionRow {...props} proposal={proposal()} />
        <button type="button">Next control</button>
      </div>
    );
    const button = progressButton();
    button.focus();
    fireEvent.click(button);

    act(() => { screen.getByRole('group', { name: 'Who voted' }).focus(); });
    expect(screen.getByRole('group', { name: 'Who voted' })).toBeTruthy();

    act(() => { screen.getByRole('button', { name: 'Next control' }).focus(); });
    expect(screen.queryByRole('group', { name: 'Who voted' })).toBeNull();
  });

  it('follows its count when a live update moves the row, and stays open', () => {
    const { rerender } = render(<ProposalActionRow {...props} proposal={proposal()} />);
    const wrapper = progressButton().parentElement!;
    wrapper.getBoundingClientRect = () => rectAt(100);
    fireEvent.click(progressButton());
    const placed = () => screen.getByRole('group', { name: 'Who voted' }).closest('[id]') as HTMLElement;
    expect(placed().style.top).toBe('132px');

    // Bob votes, and a proposal made above pushes this row 200px down.
    wrapper.getBoundingClientRect = () => rectAt(300);
    rerender(<ProposalActionRow {...props} proposal={proposal({ proposalVotes: { p1: 'down', p2: 'up' } })} />);

    expect(placed().style.top).toBe('332px');
    expect(screen.getByRole('button', { name: '2/2 voted, show who voted' })).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('who voted, in an anonymous session', () => {
  it('shows the count and no list, no name, no way to open one', async () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<ProposalActionRow {...props} anonymous proposal={proposal()} />);
      const progress = screen.getByTestId('proposal-vote-progress');

      expect(progress.textContent).toContain('1/2 voted');
      expect(progress.tagName).not.toBe('BUTTON');
      expect(screen.queryByRole('button', { name: /voted/ })).toBeNull();

      fireEvent.mouseEnter(progress.parentElement!);
      fireEvent.click(progress);
      await act(async () => { vi.advanceTimersByTime(300); });

      expect(screen.queryByRole('group', { name: 'Who voted' })).toBeNull();
      for (const name of ['Alice', 'Bob', 'Fran']) expect(container.textContent).not.toContain(name);
    } finally {
      vi.useRealTimers();
    }
  });

  it('names no one in the ROTI follow-ups of an anonymous session either', () => {
    const followUp = proposal({ id: 'roti-p', linkedTicketId: ROTI_FOLLOW_UP_LINK_ID });
    const { container } = render(
      <RotiFollowUpActions
        actions={[followUp]}
        participants={[fran, alice, bob]}
        currentUserId={fran.id}
        isFacilitator
        assignableMembers={[]}
        showVoteTypes
        anonymous
        proposalText=""
        onProposalTextChange={vi.fn()}
        onVoteProposal={vi.fn()}
        onAcceptProposal={vi.fn()}
        onDeleteProposal={vi.fn()}
        onAddProposal={vi.fn()}
        onDirectAddAction={vi.fn()}
        onAssignAction={vi.fn()}
      />
    );

    const progress = screen.getByTestId('proposal-vote-progress');
    expect(progress.textContent).toContain('1/2 voted');
    expect(screen.queryByRole('button', { name: /voted/ })).toBeNull();
    fireEvent.mouseEnter(progress.parentElement!);
    for (const name of ['Alice', 'Bob']) expect(container.textContent).not.toContain(name);
  });
});

describe('the proposal text, for the facilitator', () => {
  it('is a button that starts the edit, its visible words first in its name', () => {
    render(<ProposalActionRow {...props} proposal={proposal()} />);
    const text = screen.getByRole('button', { name: 'Fix the build, edit the proposal' });

    fireEvent.click(text);
    expect(props.onStartEdit).toHaveBeenCalledTimes(1);
    // The double-gesture guard keys the text and the field that replaces it alike.
    expect(text).toHaveAttribute('data-press-key', 'proposal-text:a1');
  });

  it('is plain text for a participant, and where nothing can edit it (the ROTI follow-ups)', () => {
    const { rerender } = render(<ProposalActionRow {...props} isFacilitator={false} currentUserId={alice.id} proposal={proposal()} />);
    expect(screen.queryByRole('button', { name: /edit the proposal/ })).toBeNull();
    expect(screen.getByText('Fix the build').tagName).toBe('SPAN');

    rerender(<ProposalActionRow {...props} onStartEdit={undefined} proposal={proposal()} />);
    expect(screen.queryByRole('button', { name: /edit the proposal/ })).toBeNull();
    expect(screen.getByText('Fix the build')).not.toHaveAttribute('title');
  });

  it('takes the focus back when the edit closes with the focus nowhere', () => {
    const { rerender } = render(<ProposalActionRow {...props} isEditing editText="Fix the build" proposal={proposal()} />);
    const field = screen.getByRole('textbox');
    expect(field).toHaveFocus();

    // Saved with Enter: the field goes, and the focus with it.
    field.blur();
    rerender(<ProposalActionRow {...props} isEditing={false} proposal={proposal({ text: 'Fix the build today' })} />);
    expect(screen.getByRole('button', { name: 'Fix the build today, edit the proposal' })).toHaveFocus();
  });

  it('leaves the focus where it went when it went somewhere', () => {
    const { rerender } = render(
      <div>
        <ProposalActionRow {...props} isEditing editText="Fix the build" proposal={proposal()} />
        <button type="button">Elsewhere</button>
      </div>
    );
    screen.getByRole('button', { name: 'Elsewhere' }).focus();
    rerender(
      <div>
        <ProposalActionRow {...props} isEditing={false} proposal={proposal()} />
        <button type="button">Elsewhere</button>
      </div>
    );
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
  });
});

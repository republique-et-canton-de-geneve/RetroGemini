import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import ProposalActionRow from '../components/session/ProposalActionRow';
import { ActionItem, User } from '../types';

const facilitator: User = { id: 'fac-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };
const alice: User = { id: 'p1', name: 'Alice', color: 'bg-red-500', role: 'participant' };
const bob: User = { id: 'p2', name: 'Bob', color: 'bg-blue-500', role: 'participant' };

const buildProposal = (proposalVotes: ActionItem['proposalVotes']): ActionItem => ({
  id: 'a1',
  text: 'Fix the build',
  assigneeId: null,
  done: false,
  type: 'proposal',
  linkedTicketId: 't1',
  proposalVotes
});

const defaultProps = {
  participants: [facilitator, alice, bob],
  currentUserId: facilitator.id,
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
  showVoteTypes: false,
  anonymous: false
};

describe('ProposalActionRow - vote progress (facilitator excluded)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows voted count over expected voters, excluding the facilitator', () => {
    const { getByTestId } = render(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({ p1: 'up' })} />
    );

    const badge = getByTestId('proposal-vote-progress');
    expect(badge.textContent).toContain('1/2 voted');
    expect(badge.getAttribute('data-vote-progress')).toBe('pending');
  });

  it('does not count the facilitator vote toward progress', () => {
    const { getByTestId } = render(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({ 'fac-1': 'up', p1: 'up' })} />
    );

    const badge = getByTestId('proposal-vote-progress');
    expect(badge.textContent).toContain('1/2 voted');
  });

  it('switches to an all-voted state when every non-facilitator participant voted', () => {
    const { getByTestId } = render(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({ p1: 'up', p2: 'down' })} />
    );

    const badge = getByTestId('proposal-vote-progress');
    expect(badge.textContent).toContain('2/2 voted');
    expect(badge.getAttribute('data-vote-progress')).toBe('complete');
  });

  it('never reports all-voted when there are no non-facilitator participants', () => {
    const { getByTestId } = render(
      <ProposalActionRow
        {...defaultProps}
        participants={[facilitator]}
        proposal={buildProposal({ 'fac-1': 'up' })}
      />
    );

    const badge = getByTestId('proposal-vote-progress');
    expect(badge.getAttribute('data-vote-progress')).toBe('pending');
  });

  it('excludes the facilitator from the not-voted tooltip list', async () => {
    const { getByTestId, container } = render(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({ p1: 'up' })} />
    );

    fireEvent.mouseEnter(getByTestId('proposal-vote-progress').parentElement!);

    await waitFor(() => {
      expect(container.querySelector('.shadow-lg')).toBeTruthy();
    });

    const tooltipText = container.querySelector('.shadow-lg')?.textContent || '';
    expect(tooltipText).toContain('Voted (1)');
    expect(tooltipText).toContain('Not voted (1)');
    // The facilitator must not appear as a pending voter. "Not voted" renders
    // first in the tooltip, so it is the first list.
    const pendingNames = Array.from(container.querySelectorAll('.shadow-lg ul')[0]?.querySelectorAll('li') || [])
      .map((item) => item.textContent || '');
    expect(pendingNames).toHaveLength(1);
    expect(pendingNames[0]).toContain('Bob');
    expect(pendingNames[0]).not.toContain('Facilitator');
  });

  it('labels the facilitator in the voted tooltip list when they voted', async () => {
    const { getByTestId, container } = render(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({ 'fac-1': 'up', p1: 'up' })} />
    );

    fireEvent.mouseEnter(getByTestId('proposal-vote-progress').parentElement!);

    await waitFor(() => {
      expect(container.querySelector('.shadow-lg')).toBeTruthy();
    });

    const tooltipText = container.querySelector('.shadow-lg')?.textContent || '';
    expect(tooltipText).toContain('Voted (2)');
    expect(tooltipText).toContain('(facilitator)');
  });

  it('opens the tooltip downward when the badge sits near the top of the screen', async () => {
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 40, bottom: 64, left: 700, right: 800, width: 100, height: 24, x: 700, y: 40, toJSON: () => ({})
    } as DOMRect);

    const { getByTestId, container } = render(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({ p1: 'up' })} />
    );

    fireEvent.mouseEnter(getByTestId('proposal-vote-progress').parentElement!);

    await waitFor(() => {
      expect(container.querySelector('.shadow-lg')).toBeTruthy();
    });

    const tooltip = container.querySelector('.shadow-lg') as HTMLElement;
    expect(tooltip.className).toContain('fixed');
    expect(tooltip.style.top).not.toBe('');
    expect(tooltip.style.bottom).toBe('');

    rectSpy.mockRestore();
  });

  it('opens the tooltip upward when there is enough room above', async () => {
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 600, bottom: 624, left: 700, right: 800, width: 100, height: 24, x: 700, y: 600, toJSON: () => ({})
    } as DOMRect);

    const { getByTestId, container } = render(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({ p1: 'up' })} />
    );

    fireEvent.mouseEnter(getByTestId('proposal-vote-progress').parentElement!);

    await waitFor(() => {
      expect(container.querySelector('.shadow-lg')).toBeTruthy();
    });

    const tooltip = container.querySelector('.shadow-lg') as HTMLElement;
    expect(tooltip.style.bottom).not.toBe('');
    expect(tooltip.style.top).toBe('');

    rectSpy.mockRestore();
  });

  it('keeps the tooltip open while the pointer travels onto it (grace period)', async () => {
    const { getByTestId, container } = render(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({ p1: 'up' })} />
    );

    const wrapper = getByTestId('proposal-vote-progress').parentElement!;
    fireEvent.mouseEnter(wrapper);
    await waitFor(() => expect(container.querySelector('.shadow-lg')).toBeTruthy());

    const popup = container.querySelector('.shadow-lg') as HTMLElement;
    // Leaving the badge must NOT hide the tooltip instantly - that is the bug
    // that made the long voter list impossible to reach and scroll.
    fireEvent.mouseLeave(wrapper);
    expect(container.querySelector('.shadow-lg')).toBeTruthy();

    // Reaching the popup cancels the pending hide so it can be scrolled.
    fireEvent.mouseEnter(popup);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(container.querySelector('.shadow-lg')).toBeTruthy();
  });

  it('hides the tooltip once the pointer leaves both the badge and the popup', async () => {
    const { getByTestId, container } = render(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({ p1: 'up' })} />
    );

    const wrapper = getByTestId('proposal-vote-progress').parentElement!;
    fireEvent.mouseEnter(wrapper);
    await waitFor(() => expect(container.querySelector('.shadow-lg')).toBeTruthy());

    const popup = container.querySelector('.shadow-lg') as HTMLElement;
    fireEvent.mouseEnter(popup);
    fireEvent.mouseLeave(popup);

    await waitFor(() => expect(container.querySelector('.shadow-lg')).toBeFalsy());
  });

  it('excludes participants marked as having left from the expected voters', () => {
    const { getByTestId } = render(
      <ProposalActionRow
        {...defaultProps}
        leftUserIds={['p2']}
        proposal={buildProposal({ p1: 'up' })}
      />
    );

    // Bob left: Alice is the only expected voter and she voted -> complete
    const badge = getByTestId('proposal-vote-progress');
    expect(badge.textContent).toContain('1/1 voted');
    expect(badge.getAttribute('data-vote-progress')).toBe('complete');
  });

  it('still lists a departed participant vote in the voted tooltip with a (left) note', async () => {
    const { getByTestId, container } = render(
      <ProposalActionRow
        {...defaultProps}
        leftUserIds={['p2']}
        proposal={buildProposal({ p1: 'up', p2: 'down' })}
      />
    );

    fireEvent.mouseEnter(getByTestId('proposal-vote-progress').parentElement!);

    await waitFor(() => {
      expect(container.querySelector('.shadow-lg')).toBeTruthy();
    });

    const tooltipText = container.querySelector('.shadow-lg')?.textContent || '';
    expect(tooltipText).toContain('Voted (2)');
    expect(tooltipText).toContain('(left)');
    // Bob must not be waited on
    expect(tooltipText).toContain('Not voted (0)');
  });

  it('shows a reject button only when an onReject handler is provided', () => {
    const onReject = vi.fn();
    const { queryByTitle, rerender, getByTitle } = render(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({})} />
    );

    expect(queryByTitle('Reject proposal (can be undone)')).toBeNull();

    rerender(
      <ProposalActionRow {...defaultProps} proposal={buildProposal({})} onReject={onReject} />
    );

    fireEvent.click(getByTitle('Reject proposal (can be undone)'));
    expect(onReject).toHaveBeenCalled();
  });
});

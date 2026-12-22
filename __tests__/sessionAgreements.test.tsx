import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ProposalActionRow from '../components/session/ProposalActionRow';
import { AgreementsAcceptedHere, AgreementsReminder } from '../components/session/agreements/SessionAgreementLists';
import LanguageProvider from '../i18n/LanguageProvider';
import { dataService } from '../services/dataService';
import type { TeamAgreement } from '../types';
import { ToolsHarness, type HarnessSession as Session } from './helpers/sessionToolsHarness';
import { effectivePair } from './helpers/tailwindTheme';

/**
 * Team agreements in a session, one component for both session types
 * (docs/agents/agreements.md): everyone reads them among the session tools
 * (docs/agents/session-tools.md), proposes one and gives a straw vote; the
 * facilitator adds directly, accepts through the route and rejects in the
 * session. A proposal someone else makes is said in the screen's live region.
 */

vi.mock('../services/dataService', () => ({
  dataService: { writeAgreements: vi.fn() }
}));
const write = vi.mocked(dataService.writeAgreements);

const agreement = (id: string, extra: Partial<TeamAgreement> = {}): TeamAgreement => ({ id, text: `Rule ${id}`, createdAt: 1, ...extra });
const people = [{ id: 'fac', name: 'Fatima' }, { id: 'ana', name: 'Ana' }];

// The viewer's copy of the team's list holds one agreement, for a session
// that holds no copy of its own.
const Harness: React.FC<Omit<React.ComponentProps<typeof ToolsHarness>, 'people' | 'teamAgreements'> & { facilitator: boolean }> = (props) => (
  <ToolsHarness people={people} teamAgreements={[agreement('team-copy')]} {...props} />
);

const open = () => {
  fireEvent.click(screen.getByTestId('session-agreements-button'));
  return screen.getByRole('dialog', { name: 'Session tools' });
};

describe('team agreements in a session', () => {
  beforeEach(() => write.mockReset());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('opens the session tools every participant reads on the team agreements’ tab, beside polls and kudos', () => {
    render(<Harness initial={{ id: 's1', name: 'Sprint 12', teamAgreements: [agreement('a1'), agreement('a2', { archivedAt: 3 })] }} userId="ana" facilitator={false} sent={[]} />);
    const dialog = open();
    expect(within(dialog).getByText('Rule a1')).toBeInTheDocument();
    expect(within(dialog).queryByText('Rule a2')).not.toBeInTheDocument();
    const tabs = within(within(dialog).getByRole('tablist')).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent?.replace(/^[a-z_]+/, ''))).toEqual(['Agreements', 'Polls', 'Kudos']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says a proposal someone else makes in the live region, naming them outside an anonymous session', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    for (const anonymous of [false, true]) {
      vi.setSystemTime(10_000);
      let setSession: (session: Session) => void = () => undefined;
      const initial: Session = { id: 's1', name: 'Sprint 12', settings: { isAnonymous: anonymous } };
      const { unmount } = render(<Harness initial={initial} userId="fac" facilitator onSession={(set) => { setSession = set; }} />);
      vi.setSystemTime(20_000);
      act(() => setSession({ ...initial, agreementProposals: [{ id: 'p1', text: 'Cameras on', authorId: 'ana', createdAt: 2 }] }));
      expect(screen.getByTestId('session-tools-announcer')).toHaveTextContent(
        anonymous ? /^New agreement proposal: Cameras on$/ : /^Ana proposed an agreement: Cameras on$/
      );
      unmount();
    }
  });

  // The straw vote is the action proposal's vote control, not a copy of it
  // that drifts: the copy drew its icons at 14px where the action proposal's
  // are 24px. Only the group's name, which a list of proposals needs, is its own.
  it("draws the action proposal's vote control for the straw vote", () => {
    const votes = { fac: 'up', ana: 'down' } as const;
    render(<Harness initial={{ id: 's1', name: 'Sprint 12', agreementProposals: [{ id: 'p1', text: 'Cameras on', authorId: 'ana', createdAt: 1, votes }] }} userId="ana" facilitator={false} sent={[]} />);
    const straw = within(open()).getByRole('group', { name: 'Straw vote on “Cameras on”' }).cloneNode(true) as HTMLElement;
    straw.removeAttribute('role');
    straw.removeAttribute('aria-label');
    const { container } = render(
      <ProposalActionRow
        proposal={{ id: 'a1', text: 'Cameras on', assigneeId: null, done: false, type: 'proposal', proposalVotes: votes }}
        participants={[{ id: 'fac', name: 'Fatima', color: 'bg-indigo-500', role: 'facilitator' }, { id: 'ana', name: 'Ana', color: 'bg-rose-500', role: 'participant' }]}
        currentUserId="ana"
        isFacilitator={false}
        isEditing={false}
        editText=""
        onEditTextChange={vi.fn()}
        onStartEdit={vi.fn()}
        onSaveEdit={vi.fn()}
        onCancelEdit={vi.fn()}
        onVote={vi.fn()}
        onAccept={vi.fn()}
        onDelete={vi.fn()}
        showVoteTypes={false}
        anonymous={false}
      />
    );
    const actionBox = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('thumb_up'))!.parentElement!;
    expect(straw.outerHTML).toBe(actionBox.outerHTML);
  });

  it('lets a participant propose an agreement and vote on it, the same choice again taking the vote back', () => {
    const sent: Session[] = [];
    render(<Harness initial={{ id: 's1', name: 'Sprint 12' }} userId="ana" facilitator={false} sent={sent} />);
    const dialog = open();
    // A session without a copy of its own shows the viewer's team list.
    expect(within(dialog).getByText('Rule team-copy')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Propose an agreement'), { target: { value: '  Cameras   on ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Propose' }));
    const proposal = sent.at(-1)!.agreementProposals![0];
    expect(proposal).toMatchObject({ text: 'Cameras on', authorId: 'ana' });
    expect(within(dialog).getByText('Proposed by Ana')).toBeInTheDocument();
    expect(within(dialog).getByText('Waiting for the facilitator')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Accept/ })).not.toBeInTheDocument();

    const support = within(dialog).getByRole('button', { name: 'Vote for' });
    fireEvent.click(support);
    expect(sent.at(-1)!.agreementProposals![0].votes).toEqual({ ana: 'up' });
    expect(within(dialog).getByRole('button', { name: '1 vote for' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(dialog).getByRole('button', { name: '1 vote for' }));
    expect(sent.at(-1)!.agreementProposals![0].votes).toEqual({});
  });

  // An anonymous session stays anonymous on screen (docs/agents/agreements.md):
  // nobody, the facilitator included, reads who proposed an agreement, in a
  // retrospective as in a health check.
  it.each(['retrospective', 'healthcheck'] as const)('never says who proposed an agreement in an anonymous %s', (kind) => {
    const initial: Session = {
      id: 's1',
      name: 'Sprint 12',
      settings: { isAnonymous: true },
      agreementProposals: [{ id: 'p1', text: 'Cameras on', authorId: 'ana', createdAt: 2 }]
    };
    for (const facilitator of [true, false]) {
      const { unmount } = render(<Harness initial={initial} kind={kind} userId={facilitator ? 'fac' : 'ana'} facilitator={facilitator} sent={[]} />);
      const dialog = open();
      expect(within(dialog).getByText('Cameras on')).toBeInTheDocument();
      expect(within(dialog).queryByText(/Proposed by/)).not.toBeInTheDocument();
      expect(within(dialog).queryByText(/Ana/)).not.toBeInTheDocument();
      unmount();
    }
    // The same proposal names its author once the session is not anonymous.
    render(<Harness initial={{ ...initial, settings: { isAnonymous: false } }} kind={kind} userId="fac" facilitator sent={[]} />);
    expect(within(open()).getByText('Proposed by Ana')).toBeInTheDocument();
  });

  it('lets the facilitator accept a proposal through the route, which joins the team list and records the decision', async () => {
    const accepted = agreement('agr_9', { text: 'Cameras on', source: { kind: 'retrospective', id: 's1', name: 'Sprint 12', proposalId: 'p1' } });
    write.mockResolvedValue({ ok: true, agreements: [agreement('a1'), accepted], agreement: accepted });
    const sent: Session[] = [];
    render(<Harness initial={{ id: 's1', name: 'Sprint 12', teamAgreements: [agreement('a1')], agreementProposals: [{ id: 'p1', text: 'Cameras on', authorId: 'ana', createdAt: 2 }] }} userId="fac" facilitator sent={sent} />);
    const dialog = open();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accept the proposal “Cameras on”' }));
    await waitFor(() => expect(within(dialog).getByText('Accepted')).toBeInTheDocument());
    expect(write).toHaveBeenCalledWith('add', { text: 'Cameras on', actorId: 'fac', sessionId: 's1', sessionKind: 'retrospective', sessionName: 'Sprint 12', proposalId: 'p1' });
    expect(sent.at(-1)!.agreementDecisions).toEqual({ p1: { status: 'accepted', agreementId: 'agr_9' } });
    expect(sent.at(-1)!.teamAgreements?.map((entry) => entry.id)).toEqual(['a1', 'agr_9']);
  });

  it('lets the facilitator reject a proposal, which stays struck through and said in words, and reconsider it', () => {
    const sent: Session[] = [];
    render(<Harness initial={{ id: 's1', name: 'Sprint 12', agreementProposals: [{ id: 'p1', text: 'No laptops', authorId: 'ana', createdAt: 2 }] }} userId="fac" facilitator sent={sent} />);
    const dialog = open();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject the proposal “No laptops”' }));
    expect(sent.at(-1)!.agreementDecisions).toEqual({ p1: { status: 'rejected' } });
    expect(within(dialog).getByText('Rejected')).toBeInTheDocument();
    expect(within(dialog).getByText('No laptops')).toHaveClass('line-through');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reconsider the proposal “No laptops”' }));
    expect(sent.at(-1)!.agreementDecisions).toEqual({});
  });

  it('lets the facilitator add an agreement directly, and says when the route refused it', async () => {
    write.mockResolvedValueOnce({ ok: false, error: 'forbidden' });
    render(<Harness initial={{ id: 's1', name: 'Sprint 12' }} userId="fac" facilitator sent={[]} />);
    const dialog = open();
    fireEvent.change(within(dialog).getByLabelText('Add an agreement'), { target: { value: 'Timebox' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Only the facilitator');
  });
});

describe('the agreements a session lists', () => {
  // Each row as it is read: the digit drawn, the words a screen reader gets
  // instead of it, and the agreement's text.
  const numbered = (list: HTMLElement) =>
    within(list).getAllByRole('listitem').map((row) => {
      const number = within(row).queryByTestId('agreement-number');
      return [
        number?.querySelector('[aria-hidden="true"]')?.textContent ?? null,
        number?.querySelector('.sr-only')?.textContent ?? null,
        within(row).getByText(/^Rule/).textContent
      ];
    });
  const session = { id: 's1', teamAgreements: [agreement('a1'), agreement('a2', { archivedAt: 4, source: { kind: 'retrospective' as const, id: 's1', name: 'Sprint 12' } }), agreement('a3', { source: { kind: 'retrospective' as const, id: 's1', name: 'Sprint 12' } })] };

  it('reminds the team of the agreements in force, numbered', () => {
    render(<AgreementsReminder session={session} teamAgreements={[]} />);
    const reminder = screen.getByRole('region', { name: 'Team agreements' });
    expect(numbered(reminder)).toEqual([['1', 'Agreement 1', 'Rule a1'], ['2', 'Agreement 2', 'Rule a3']]);
  });

  // The number is the team's, not a count of what this list shows: "accord 2"
  // is the same one on the Dashboard, in the reminder and here. Archived
  // since, an agreement this session accepted has none.
  it('lists the ones this session accepted, each with the team’s number, and nothing when there are none', () => {
    const { container, rerender } = render(<AgreementsAcceptedHere session={session} teamAgreements={[]} />);
    expect(numbered(screen.getByRole('region', { name: 'Agreements accepted in this session' }))).toEqual([
      [null, null, 'Rule a2'],
      ['2', 'Agreement 2', 'Rule a3']
    ]);
    rerender(<AgreementsAcceptedHere session={{ id: 'other' }} teamAgreements={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('numbers the agreements in force among the session tools the same way, and no proposal', () => {
    const proposal = { id: 'p1', text: 'Cameras on', authorId: 'ana', createdAt: 2 };
    render(<Harness initial={{ ...session, name: 'Sprint 12', agreementProposals: [proposal] }} userId="ana" facilitator={false} sent={[]} />);
    const dialog = open();
    expect(numbered(within(dialog).getByTestId('session-agreements'))).toEqual([['1', 'Agreement 1', 'Rule a1'], ['2', 'Agreement 2', 'Rule a3']]);
    expect(within(within(dialog).getByTestId('agreement-proposals')).queryByTestId('agreement-number')).not.toBeInTheDocument();
  });

  it('says the number in French too, and paints it at 4.5:1 or more', () => {
    render(<LanguageProvider initialLanguage="fr"><AgreementsReminder session={session} teamAgreements={[]} /></LanguageProvider>);
    const reminder = screen.getByRole('region', { name: 'Accords d’équipe' });
    expect(numbered(reminder)).toEqual([['1', 'Accord 1', 'Rule a1'], ['2', 'Accord 2', 'Rule a3']]);
    for (const number of within(reminder).getAllByTestId('agreement-number')) {
      expect(number).toHaveAttribute('title', number.querySelector('.sr-only')!.textContent);
      expect(effectivePair(number.querySelector<HTMLElement>('[aria-hidden="true"]')!).ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
});

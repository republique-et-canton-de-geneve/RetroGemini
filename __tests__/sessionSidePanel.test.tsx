import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import SessionParticipantsPanel from '../components/session/SessionParticipantsPanel';
import LanguageProvider from '../i18n/LanguageProvider';
import type { SessionKudos, SessionPoll, TeamAgreement, User } from '../types';
import { prefersMotion, restoreMotionPreference } from './helpers/motionPreference';
import { effectivePair } from './helpers/tailwindTheme';
import { ToolsHarness as Harness, type HarnessSession as Session } from './helpers/sessionToolsHarness';

/**
 * The side panel of both session types (docs/agents/session-tools.md,
 * docs/agents/session-shared.md): from lg, a rail at its right edge, always
 * drawn, with one button per section (the participants, then each session
 * tool), and a drawer to its left showing the section chosen. A tool's news
 * is a badge on its rail button and words in its name, and a section on
 * screen sees what it holds.
 */

vi.mock('../services/dataService', () => ({
  dataService: { writeAgreements: vi.fn() }
}));

const agreement = (id: string, extra: Partial<TeamAgreement> = {}): TeamAgreement => ({ id, text: `Rule ${id}`, createdAt: 1, ...extra });
const kudos = (id: string, fromId: string, toId: string): SessionKudos => ({ id, kind: 'greatJob', fromId, toId, createdAt: 1 });
const poll = (id: string, extra: Partial<SessionPoll> = {}): SessionPoll => ({
  id,
  authorId: 'ben',
  question: `Ship on Friday ${id}?`,
  preset: 'yesNo',
  options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
  createdAt: 1,
  ...extra
});
const base = (extra: Partial<Session> = {}): Session => ({ id: 's1', name: 'Sprint 12', settings: { isAnonymous: false }, ...extra });

const rail = () => screen.getByRole('group', { name: 'Side panel' });
const railButton = (name: RegExp) => within(rail()).getByRole('button', { name });
// Each button's word, and which one is pressed: the section shown.
const railNames = () => within(rail()).getAllByRole('button').map((button) =>
  `${button.querySelector('[data-rail-label]')?.textContent}${button.getAttribute('aria-pressed') === 'true' ? ' (shown)' : ''}`);
const drawer = () => screen.queryByTestId('session-tool-drawer');

// A control's visible text as axe-core 4.14's `label-content-name-mismatch`
// takes it: every text node on screen, `aria-hidden` ones included, joined
// with nothing between boxes, an icon's ligature left out.
const visibleText = (element: Element): string => {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement?.closest('.material-symbols-outlined')) text += node.nodeValue ?? '';
  }
  return text;
};
// Its words (no parenthetical, no punctuation, any case), which must be a
// run of the name's words (__tests__/labelInName.test.tsx).
const words = (text: string) =>
  text.normalize('NFKD').replace(/\([^()]*\)/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
const holdsLabel = (visible: string, name: string) => {
  const label = words(visible);
  const haystack = words(name);
  return haystack.some((_, start) => label.every((word, offset) => haystack[start + offset] === word));
};

afterEach(() => {
  vi.useRealTimers();
  restoreMotionPreference();
  localStorage.clear();
});

describe('the side panel', () => {
  it('opens on the participants for everyone, its rail naming each section and pressing the one shown', () => {
    render(<Harness panel initial={base()} userId="ana" />);
    expect(screen.getByTestId('participants-panel')).toBeInTheDocument();
    expect(railNames()).toEqual(['Participants (shown)', 'Agreements', 'Polls', 'Kudos']);
    expect(within(rail()).getAllByRole('button').map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    expect(screen.getByRole('button', { name: 'Collapse panel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Expand panel' })).not.toBeInTheDocument();
    // Below lg the side panel is not drawn: the header's button opens the tools there.
    expect(screen.getByTestId('session-side-panel').className.split(/\s+/)).toEqual(expect.arrayContaining(['hidden', 'lg:flex']));
  });

  it('shows a tool in the drawer, closes it from the button shown, and opens it again on the section shown last', () => {
    render(<Harness panel initial={base()} teamAgreements={[agreement('a1')]} userId="ana" />);
    fireEvent.click(railButton(/^Agreements/));
    expect(screen.queryByTestId('participants-panel')).not.toBeInTheDocument();
    const section = screen.getByRole('region', { name: 'Agreements' });
    expect(section).toBe(drawer());
    expect(within(section).getByText('Rule a1')).toBeInTheDocument();
    expect(within(section).getByLabelText('Propose an agreement')).toBeInTheDocument();
    expect(railNames()).toEqual(['Participants', 'Agreements (shown)', 'Polls', 'Kudos']);

    // Another button switches; the one shown closes the drawer.
    fireEvent.click(railButton(/^Polls/));
    expect(drawer()).toHaveAttribute('data-tool', 'polls');
    fireEvent.click(railButton(/^Polls/));
    expect(drawer()).not.toBeInTheDocument();
    expect(screen.queryByTestId('participants-panel')).not.toBeInTheDocument();
    expect(railNames()).toEqual(['Participants', 'Agreements', 'Polls', 'Kudos']);

    // "Expand panel" opens it again where it was; the drawer's "Collapse panel" closes it.
    fireEvent.click(screen.getByRole('button', { name: 'Expand panel' }));
    expect(drawer()).toHaveAttribute('data-tool', 'polls');
    fireEvent.click(within(drawer()!).getByRole('button', { name: 'Collapse panel' }));
    expect(drawer()).not.toBeInTheDocument();
    fireEvent.click(railButton(/^Participants/));
    expect(screen.getByTestId('participants-panel')).toBeInTheDocument();
  });

  it('keeps the keyboard on the toggle: collapsing focuses "Expand panel", expanding the drawer’s "Collapse panel"', () => {
    render(<Harness panel initial={base()} userId="ana" />);
    // The participants' "Collapse panel" goes with the drawer: the rail's "Expand panel" takes the focus.
    const participantsCollapse = within(screen.getByTestId('participants-panel')).getByRole('button', { name: 'Collapse panel' });
    participantsCollapse.focus();
    fireEvent.click(participantsCollapse);
    expect(screen.getByRole('button', { name: 'Expand panel' })).toHaveFocus();
    // "Expand panel" goes in turn: the drawer's "Collapse panel" takes it.
    fireEvent.click(screen.getByRole('button', { name: 'Expand panel' }));
    expect(within(screen.getByTestId('participants-panel')).getByRole('button', { name: 'Collapse panel' })).toHaveFocus();
    // The same from a tool's drawer.
    fireEvent.click(railButton(/^Kudos/));
    railButton(/^Kudos/).focus();
    fireEvent.click(within(drawer()!).getByRole('button', { name: 'Collapse panel' }));
    expect(screen.getByRole('button', { name: 'Expand panel' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Expand panel' }));
    expect(within(drawer()!).getByRole('button', { name: 'Collapse panel' })).toHaveFocus();
    // A rail button stays where it is: the focus stays on it.
    railButton(/^Kudos/).focus();
    fireEvent.click(railButton(/^Kudos/));
    expect(railButton(/^Kudos/)).toHaveFocus();
  });

  it('counts what is new on each tool’s button, said in words, and clears it once its section is on screen', () => {
    const proposals = [{ id: 'p1', text: 'Cameras on', authorId: 'ben', createdAt: 2 }];
    render(<Harness panel initial={base({ agreementProposals: proposals, kudos: [kudos('k1', 'ben', 'fac')] })} teamAgreements={[agreement('a1')]} userId="ana" />);
    // A proposal waiting for votes; a kudos someone gave. The agreement was there before the viewer came: no news.
    expect(railButton(/^Agreements/)).toHaveAccessibleName('Agreements, 1 new');
    expect(railButton(/^Kudos/)).toHaveAccessibleName('Kudos, 1 new');
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls');
    const badges = within(rail()).getAllByTestId('rail-badge');
    expect(badges.map((badge) => badge.textContent)).toEqual(['1', '1']);
    expect(badges.every((badge) => badge.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(screen.getByTestId('session-agreements-button')).toHaveAccessibleName('Session tools: team agreements, polls and kudos. 2 new');

    fireEvent.click(railButton(/^Agreements/));
    expect(railButton(/^Agreements/)).toHaveAccessibleName('Agreements');
    expect(screen.getByTestId('session-agreements-button')).toHaveAccessibleName('Session tools: team agreements, polls and kudos. 1 new');
    // Seen, and still seen once the drawer shows something else.
    fireEvent.click(railButton(/^Participants/));
    expect(railButton(/^Agreements/)).toHaveAccessibleName('Agreements');
    expect(within(rail()).getAllByTestId('rail-badge').map((badge) => badge.textContent)).toEqual(['1']);
  });

  it.each([['a participant', 'ana', false], ['the facilitator', 'fac', true]] as const)('counts no agreement the team already had when %s opens a session, and counts what changes from then on', (_who, userId, facilitator) => {
    let setSession: (session: Session) => void = () => undefined;
    const had = [agreement('a1'), agreement('a2')];
    // An old session: a proposal decided in it, and the agreement it became.
    const old = {
      agreementProposals: [{ id: 'p1', text: 'Cameras on', authorId: 'ben', createdAt: 2 }, { id: 'p2', text: 'No calls', authorId: 'ben', createdAt: 2 }],
      agreementDecisions: { p1: { status: 'rejected' as const }, p2: { status: 'rejected' as const } }
    };
    const screenOf = (ready: boolean) => (
      <Harness panel initial={base(old)} teamAgreements={had} userId={userId} facilitator={facilitator} ready={ready} onSession={(set) => { setSession = set; }} />
    );
    // Not even before the server's first state.
    const { rerender, unmount } = render(screenOf(false));
    expect(railButton(/^Agreements/)).toHaveAccessibleName('Agreements');
    rerender(screenOf(true));
    expect(railButton(/^Agreements/)).toHaveAccessibleName('Agreements');
    expect(screen.queryByTestId('rail-badge')).not.toBeInTheDocument();

    // One added while they are there is news, and still is after a reload.
    const changed = base({ ...old, teamAgreements: [...had, agreement('a3')] });
    act(() => setSession(changed));
    expect(railButton(/^Agreements/)).toHaveAccessibleName('Agreements, 1 new');
    unmount();
    render(<Harness panel initial={changed} teamAgreements={had} userId={userId} facilitator={facilitator} />);
    expect(railButton(/^Agreements/)).toHaveAccessibleName('Agreements, 1 new');
  });

  it('counts the first agreement of a team that had none', () => {
    const { unmount } = render(<Harness panel initial={base()} userId="ana" />);
    unmount();
    render(<Harness panel initial={base()} teamAgreements={[agreement('a1')]} userId="ana" />);
    expect(railButton(/^Agreements/)).toHaveAccessibleName('Agreements, 1 new');
  });

  it.each(['en', 'fr'] as const)('holds its word and its badge’s figure in its name, as axe reads them (WCAG 2.5.3, %s)', (language) => {
    const proposals = [{ id: 'p1', text: 'Cameras on', authorId: 'ben', createdAt: 2 }];
    render(
      <LanguageProvider initialLanguage={language}>
        <Harness panel initial={base({ agreementProposals: proposals, kudos: [kudos('k1', 'ben', 'fac')] })} teamAgreements={[agreement('a1')]} userId="ana" />
      </LanguageProvider>
    );
    // A button with news is named whole; the badge's figure, though hidden
    // from the name, is text on screen, read right after the word: "Accords2"
    // would be one word that the name "Accords, 2 nouveautés" lacks.
    const named = within(screen.getByRole('group', { name: language === 'en' ? 'Side panel' : 'Panneau latéral' }))
      .getAllByRole('button')
      .filter((button) => button.hasAttribute('aria-label'));
    expect(named).toHaveLength(2);
    for (const button of named) {
      expect(visibleText(button)).toMatch(/\d$/);
      expect(holdsLabel(visibleText(button), button.getAttribute('aria-label')!), `${visibleText(button)} → ${button.getAttribute('aria-label')}`).toBe(true);
    }
  });

  it('counts what changes later, and keeps a poll that awaits the viewer as news while the polls are shown', () => {
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness panel initial={base()} userId="ana" onSession={(set) => { setSession = set; }} />);
    fireEvent.click(railButton(/^Polls/));
    act(() => setSession(base({ polls: [poll('p1')] })));
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls, 1 new');
    fireEvent.click(within(drawer()!).getByRole('radio', { name: 'Yes' }));
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls');

    // Shown and closed by the facilitator while the viewer looks elsewhere: news again.
    fireEvent.click(railButton(/^Participants/));
    act(() => setSession(base({ polls: [poll('p1', { answers: { ana: 'yes' }, revealed: true })] })));
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls, 1 new');
    act(() => setSession(base({ polls: [poll('p1', { answers: { ana: 'yes' }, revealed: true, closed: true })] })));
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls, 1 new');
  });

  it('rings a tool’s button when its news grows, never while its section is on screen', () => {
    prefersMotion('no-preference');
    // The motion preference's stand-in answers no to the side panel's
    // breakpoint: drawn as from lg, the drawer is on screen.
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...matchMedia(query), matches: query.includes('min-width: 64rem') || matchMedia(query).matches })) as typeof window.matchMedia;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness panel initial={base()} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    act(() => setSession(base({ kudos: [kudos('k1', 'ben', 'fac')] })));
    expect(railButton(/^Kudos/)).toHaveClass('fx-ring');
    expect(railButton(/^Agreements/)).not.toHaveClass('fx-ring');
    railButton(/^Kudos/).classList.remove('fx-ring');
    fireEvent.click(railButton(/^Kudos/));
    act(() => setSession(base({ kudos: [kudos('k1', 'ben', 'fac'), kudos('k2', 'fac', 'ben')] })));
    expect(railButton(/^Kudos/)).not.toHaveClass('fx-ring');
    expect(railButton(/^Kudos/)).toHaveAccessibleName('Kudos');
  });

  // An item rings once as it becomes news; seen, then news again because
  // something changed about it (a poll's results shown, its close, a decision
  // on a proposal), it rings again, as its count comes back.
  it('rings again for what changes about an item once seen: a poll’s results, its close, a decision', () => {
    prefersMotion('no-preference');
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...matchMedia(query), matches: query.includes('min-width: 64rem') || matchMedia(query).matches })) as typeof window.matchMedia;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness panel initial={base()} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    const rings = (name: RegExp) => {
      const rang = railButton(name).classList.contains('fx-ring');
      railButton(name).classList.remove('fx-ring');
      return rang;
    };
    const look = (name: RegExp) => {
      fireEvent.click(railButton(name));
      fireEvent.click(railButton(/^Participants/));
      expect(railButton(name)).not.toHaveAttribute('aria-label');
    };

    act(() => setSession(base({ polls: [poll('p1')] })));
    expect(rings(/^Polls/)).toBe(true);
    fireEvent.click(railButton(/^Polls/));
    fireEvent.click(within(drawer()!).getByRole('radio', { name: 'Yes' }));
    fireEvent.click(railButton(/^Participants/));
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls');

    const answered = poll('p1', { answers: { ana: 'yes' } });
    act(() => setSession(base({ polls: [{ ...answered, revealed: true }] })));
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls, 1 new');
    expect(rings(/^Polls/)).toBe(true);
    look(/^Polls/);
    act(() => setSession(base({ polls: [{ ...answered, revealed: true, closed: true }] })));
    expect(rings(/^Polls/)).toBe(true);
    look(/^Polls/);

    const proposal = { id: 'x1', text: 'Cameras on', authorId: 'ben', createdAt: 2 };
    act(() => setSession(base({ agreementProposals: [proposal] })));
    expect(rings(/^Agreements/)).toBe(true);
    look(/^Agreements/);
    act(() => setSession(base({ agreementProposals: [proposal], agreementDecisions: { x1: { status: 'rejected' } } })));
    expect(railButton(/^Agreements/)).toHaveAccessibleName('Agreements, 1 new');
    expect(rings(/^Agreements/)).toBe(true);
    // The same state again, nothing new: no ring.
    act(() => setSession(base({ agreementProposals: [proposal], agreementDecisions: { x1: { status: 'rejected' } } })));
    expect(rings(/^Agreements/)).toBe(false);
  });

  // A poll shows its results from the start, so a room that votes blind hides
  // them first and shows them at the end: that end is news and rings, for who
  // saw the poll before they were hidden as for who did not. Hiding them says
  // nothing new, and never rings.
  it.each([true, false])('counts and rings the results shown at the end of a blind vote, the poll seen before they were hidden: %s', (seenBefore) => {
    prefersMotion('no-preference');
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...matchMedia(query), matches: query.includes('min-width: 64rem') || matchMedia(query).matches })) as typeof window.matchMedia;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness panel initial={base()} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    const rings = () => {
      const rang = railButton(/^Polls/).classList.contains('fx-ring');
      railButton(/^Polls/).classList.remove('fx-ring');
      return rang;
    };
    const answerIt = () => {
      fireEvent.click(railButton(/^Polls/));
      fireEvent.click(within(drawer()!).getByRole('radio', { name: 'Yes' }));
      fireEvent.click(railButton(/^Participants/));
      expect(railButton(/^Polls/)).toHaveAccessibleName('Polls');
    };
    const answers = { ana: 'yes' };

    act(() => setSession(base({ polls: [poll('p1', { revealed: true })] })));
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls, 1 new');
    expect(rings()).toBe(true);
    if (seenBefore) answerIt();
    act(() => setSession(base({ polls: [poll('p1', { revealed: false, ...(seenBefore ? { answers } : {}) })] })));
    expect(rings()).toBe(false);
    if (!seenBefore) answerIt();
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls');
    act(() => setSession(base({ polls: [poll('p1', { revealed: true, answers })] })));
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls, 1 new');
    expect(rings()).toBe(true);
  });

  // From a card no tool is on screen: whoever shows the results there reads
  // them on the card, and their own press is no news to them, their answer
  // given or not, after a reload either.
  it.each([
    ['answered', { ana: 'yes' }, 'Polls'],
    ['not answered', undefined, 'Polls, 1 new']
  ])('neither counts nor rings the results the viewer shows from a card, the poll %s', (_case, answers, name) => {
    prefersMotion('no-preference');
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...matchMedia(query), matches: query.includes('min-width: 64rem') || matchMedia(query).matches })) as typeof window.matchMedia;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    const sent: Session[] = [];
    const card = { text: 'Deploys on Friday', authorId: 'ben', ticketId: 't-1' };
    const asked = poll('p1', { authorId: 'ana', revealed: true, ticketId: 't-1', ...(answers ? { answers } : {}) });
    const screenOf = (session: Session) => <Harness panel cardPolls cards={[card]} initial={session} sent={sent} userId="ana" />;
    const { unmount } = render(screenOf(base({ polls: [asked], tickets: [{ id: 't-1' }] })));
    vi.setSystemTime(20_000);
    fireEvent.click(railButton(/^Polls/));
    fireEvent.click(railButton(/^Participants/));
    expect(railButton(/^Polls/)).toHaveAccessibleName(name);
    railButton(/^Polls/).classList.remove('fx-ring');

    const onCard = within(screen.getByRole('article', { name: card.text }));
    fireEvent.click(onCard.getByRole('button', { name: /^Hide results/ }));
    fireEvent.click(onCard.getByRole('button', { name: /^Show results/ }));
    expect(sent.map((session) => session.polls?.[0].revealed)).toEqual([false, true]);
    expect(railButton(/^Polls/)).toHaveAccessibleName(name);
    expect(railButton(/^Polls/)).not.toHaveClass('fx-ring');

    unmount();
    render(screenOf(sent.at(-1)!));
    expect(railButton(/^Polls/)).toHaveAccessibleName(name);
  });

  // Two tabs of one browser share what it remembers, and each reads it once,
  // as it opens: the tab that hears of the hidden results last takes them
  // back, and forgets nothing the other tab has seen since.
  it('takes back the results hidden without forgetting what another tab has seen since', () => {
    const answers = { ana: 'yes' };
    const first = poll('p1', { revealed: true, answers });
    const second = poll('p2', { revealed: true, answers });
    const openTab = (session: Session) => {
      let deliver: (next: Session) => void = () => undefined;
      const { container, unmount } = render(<Harness panel initial={session} userId="ana" onSession={(set) => { deliver = set; }} />);
      const button = (name: RegExp) => within(within(container).getByRole('group', { name: 'Side panel' })).getByRole('button', { name });
      return {
        polls: () => button(/^Polls/),
        readPolls: () => { fireEvent.click(button(/^Polls/)); fireEvent.click(button(/^Participants/)); },
        receive: (next: Session) => act(() => deliver(next)),
        close: unmount
      };
    };
    const one = openTab(base({ polls: [first] }));
    one.readPolls();
    const two = openTab(base({ polls: [first] }));
    for (const tab of [one, two]) tab.receive(base({ polls: [first, second] }));
    two.readPolls();
    const hidden = base({ polls: [{ ...first, revealed: false }, second] });
    for (const tab of [two, one]) tab.receive(hidden);
    for (const tab of [one, two]) tab.close();

    const reloaded = openTab(hidden);
    expect(reloaded.polls()).toHaveAccessibleName('Polls');
    // Shown at the end of the vote, the first poll's results are news again.
    reloaded.receive(base({ polls: [first, second] }));
    expect(reloaded.polls()).toHaveAccessibleName('Polls, 1 new');
  });

  // Several pods: a broadcast older than the screen's state lacks what the
  // next one brings back. Seen before, it is no news again.
  it('does not count again what was seen, gone from one broadcast and back in the next', () => {
    let setSession: (session: Session) => void = () => undefined;
    const answered = poll('p1', { revealed: true, answers: { ana: 'yes' } });
    render(<Harness panel initial={base({ polls: [answered], kudos: [kudos('k1', 'ben', 'ana')] })} userId="ana" onSession={(set) => { setSession = set; }} />);
    for (const tool of [/^Polls/, /^Kudos/, /^Participants/]) fireEvent.click(railButton(tool));
    expect(railNames()).toEqual(['Participants (shown)', 'Agreements', 'Polls', 'Kudos']);

    act(() => setSession(base()));
    act(() => setSession(base({ polls: [answered], kudos: [kudos('k1', 'ben', 'ana')] })));
    expect(railButton(/^Polls/)).toHaveAccessibleName('Polls');
    expect(railButton(/^Kudos/)).toHaveAccessibleName('Kudos');
  });

  it('paints each word of the rail, the one shown, a badge and a drawer’s heading at 4.5:1 or more', () => {
    render(<Harness panel initial={base({ kudos: [kudos('k1', 'ben', 'fac')] })} userId="ana" />);
    fireEvent.click(railButton(/^Polls/));
    // Polls shown, on its tint; the others on the rail's white.
    const words = [...rail().querySelectorAll<HTMLElement>('[data-rail-label]')];
    expect(words).toHaveLength(4);
    for (const word of words) expect(effectivePair(word).ratio).toBeGreaterThanOrEqual(4.5);
    expect(effectivePair(within(rail()).getByTestId('rail-badge')).ratio).toBeGreaterThanOrEqual(4.5);
    // The drawer's own heading, the one that names its region.
    const heading = document.getElementById(drawer()!.getAttribute('aria-labelledby')!)!;
    expect(heading).toHaveTextContent('Polls');
    expect(effectivePair(heading).ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('names its rail in French too, each word short enough for the rail', () => {
    render(<LanguageProvider initialLanguage="fr"><Harness panel initial={base()} userId="ana" /></LanguageProvider>);
    const group = screen.getByRole('group', { name: 'Panneau latéral' });
    expect([...group.querySelectorAll('[data-rail-label]')].map((label) => label.textContent)).toEqual(['Participants', 'Accords', 'Sondages', 'Kudos']);
    expect(screen.getByRole('button', { name: 'Réduire le panneau' })).toBeInTheDocument();
  });
});

describe('the side panel drawn without the session tools', () => {
  const fran: User = { id: 'fac', name: 'Fran', color: 'bg-indigo-500', role: 'facilitator' };
  const panel = (isCollapsed: boolean, onToggleCollapse = vi.fn()) => (
    <SessionParticipantsPanel
      participants={[fran]}
      connectedUsers={new Set(['fac'])}
      currentUser={fran}
      isFacilitator
      isCollapsed={isCollapsed}
      memberStatus={() => null}
      footer="footer"
      onToggleCollapse={onToggleCollapse}
      onInvite={vi.fn()}
      getMemberDisplay={(member) => ({ displayName: member.name, initials: member.name.slice(0, 2) })}
    />
  );

  it('offers the participants alone, shown and hidden through its own props', () => {
    const toggle = vi.fn();
    const { rerender } = render(panel(false, toggle));
    expect(screen.getByTestId('participants-panel')).toBeInTheDocument();
    expect(railNames()).toEqual(['Participants (shown)']);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse panel' }));
    expect(toggle).toHaveBeenCalledTimes(1);
    rerender(panel(true, toggle));
    expect(screen.queryByTestId('participants-panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand panel' }));
    fireEvent.click(railButton(/^Participants/));
    expect(toggle).toHaveBeenCalledTimes(3);
  });
});

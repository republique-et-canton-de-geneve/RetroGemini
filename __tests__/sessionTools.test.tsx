import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import type { SessionKudos, SessionPoll } from '../types';
import { KUDOS_PER_SESSION_MAX } from '../utils/kudos.js';
import LanguageProvider from '../i18n/LanguageProvider';
import { formatPercent } from '../components/dashboard/insights/insightsFormat';
import { COUNT_ROOM } from '../components/session/polls/pollLook';
import { SEEN_STORAGE_KEY } from '../components/session/tools/sessionToolsNews';
import { breakStorage } from './helpers/brokenStorage';
import { prefersMotion, restoreMotionPreference } from './helpers/motionPreference';
import { ToolsHarness as Harness, type HarnessSession as Session } from './helpers/sessionToolsHarness';

/**
 * Kudos and quick polls, two of the session tools (docs/agents/session-tools.md),
 * held once per session screen for a retrospective and a health check
 * (`useSessionTools`): the header's button says what is new in every tool and
 * opens the tools dialog there; a kudos thanks someone else (never oneself,
 * three times at most), a poll is answered once and changed until closed, its
 * results shown from the start unless its author or the facilitator hides
 * them, and never by person, and an anonymous session never says who sent a
 * kudos or asked a poll. The one live region says what arrived, never for a
 * tool on screen.
 */

vi.mock('../services/dataService', () => ({
  dataService: { writeAgreements: vi.fn() }
}));

const poll = (id: string, extra: Partial<SessionPoll> = {}): SessionPoll => ({
  id,
  authorId: 'ben',
  question: `Ship on Friday ${id}?`,
  preset: 'yesNo',
  options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
  createdAt: 1,
  ...extra
});

const kudos = (id: string, fromId: string, toId: string, extra: Partial<SessionKudos> = {}): SessionKudos => ({
  id, kind: 'greatJob', fromId, toId, createdAt: 1, ...extra
});

const base = (extra: Partial<Session> = {}): Session => ({ id: 's1', name: 'Sprint 12', settings: { isAnonymous: false }, leftUsers: ['gone'], ...extra });

const BUTTON_NAME = 'Session tools: team agreements, polls and kudos';
const headerButton = () => screen.getByTestId('session-agreements-button');
const openTools = () => {
  fireEvent.click(headerButton());
  return screen.getByRole('dialog', { name: 'Session tools' });
};
const openTab = (name: 'Polls' | 'Kudos' | 'Agreements') => {
  const dialog = openTools();
  fireEvent.click(within(dialog).getByRole('tab', { name: new RegExp(`${name}$`) }));
  return dialog;
};
const selectedTab = (dialog: HTMLElement) => within(dialog).getByRole('tab', { selected: true }).textContent?.replace(/^[a-z_]+/, '');
const announcer = () => screen.getByTestId('session-tools-announcer');

afterEach(() => {
  vi.useRealTimers();
  restoreMotionPreference();
  localStorage.clear();
});

describe('the session tools button', () => {
  it('says in its name, and on a badge, how much is new in every tool', () => {
    // A poll that awaits the viewer and a kudos someone else gave: two news.
    render(<Harness initial={base({ polls: [poll('p1')], kudos: [kudos('k1', 'ben', 'fac')] })} userId="ana" />);
    expect(headerButton()).toHaveAccessibleName(`${BUTTON_NAME}. 2 new`);
    const badge = screen.getByTestId('session-tools-badge');
    expect(badge).toHaveTextContent('2');
    expect(badge).toHaveAttribute('aria-hidden', 'true');
    expect(headerButton()).toHaveAttribute('aria-haspopup', 'dialog');
  });

  it('opens on a poll that awaits the viewer first, and a tool on screen is seen', () => {
    const sent: Session[] = [];
    const polls = [poll('p1'), poll('p2', { closed: true }), poll('p3', { answers: { ana: 'yes' } })];
    render(<Harness initial={base({ polls, kudos: [kudos('k1', 'ben', 'fac')] })} userId="ana" sent={sent} />);
    const dialog = openTools();
    expect(selectedTab(dialog)).toBe('Polls');
    // On screen, the polls are seen; the one awaiting the viewer stays news
    // until it is answered.
    expect(headerButton()).toHaveAccessibleName(`${BUTTON_NAME}. 2 new`);
    const group = within(dialog).getByRole('group', { name: 'Your answer to “Ship on Friday p1?”' });
    fireEvent.click(within(group).getByRole('radio', { name: 'No' }));
    expect(sent.at(-1)!.polls![0].answers).toEqual({ ana: 'no' });
    expect(headerButton()).toHaveAccessibleName(`${BUTTON_NAME}. 1 new`);
    fireEvent.click(within(dialog).getByRole('tab', { name: /Kudos$/ }));
    expect(headerButton()).toHaveAccessibleName(BUTTON_NAME);
    expect(screen.queryByTestId('session-tools-badge')).not.toBeInTheDocument();
  });

  it('opens on the tool with news, else on the tool viewed last', () => {
    render(<Harness initial={base({ kudos: [kudos('k1', 'ben', 'fac')] })} userId="ana" />);
    let dialog = openTools();
    expect(selectedTab(dialog)).toBe('Kudos');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    dialog = openTools();
    expect(selectedTab(dialog)).toBe('Kudos');
    fireEvent.click(within(dialog).getByRole('tab', { name: /Agreements$/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(selectedTab(openTools())).toBe('Agreements');
  });

  // From lg the side panel's rail opens each tool, and the header's width
  // goes to the phase bar (e2e/i18n.spec.ts). Below lg it is everyone's way
  // to the tools: the facilitator's count and avatar give way below 360px
  // and 440px instead (SessionHeader).
  it.each([true, false])('is drawn below lg only, at every width under it, facilitator %s', (facilitator) => {
    render(<Harness initial={base()} userId={facilitator ? 'fac' : 'ana'} facilitator={facilitator} />);
    const tokens = headerButton().className.split(/\s+/);
    expect(tokens).toContain('flex');
    expect(tokens).toContain('lg:hidden');
    expect(tokens).not.toContain('hidden');
    expect(tokens.filter((token) => /^min-\[\d+px\]:/.test(token))).toEqual([]);
  });

  it('steps aside from md to lg while the sync chip says the viewer is not live', () => {
    // The chip's label takes its room there (e2e/i18n.spec.ts measures it).
    const { unmount } = render(<Harness initial={base()} userId="fac" facilitator live={false} />);
    expect(headerButton().className).toContain('md:max-lg:hidden');
    unmount();
    render(<Harness initial={base()} userId="fac" facilitator />);
    expect(headerButton().className).not.toContain('md:max-lg:hidden');
  });

  it('remembers what the viewer saw in this browser, per session and per viewer', () => {
    const session = base({ kudos: [kudos('k1', 'ben', 'fac')] });
    const first = render(<Harness initial={session} userId="ana" />);
    expect(headerButton()).toHaveAccessibleName(`${BUTTON_NAME}. 1 new`);
    fireEvent.click(within(openTools()).getByRole('button', { name: 'Close' }));
    expect(headerButton()).toHaveAccessibleName(BUTTON_NAME);
    first.unmount();

    // A reload: still seen.
    const again = render(<Harness initial={session} userId="ana" />);
    expect(headerButton()).toHaveAccessibleName(BUTTON_NAME);
    again.unmount();
    // Another viewer of this browser, or another session, has seen nothing.
    const other = render(<Harness initial={session} userId="zoe" />);
    expect(headerButton()).toHaveAccessibleName(`${BUTTON_NAME}. 1 new`);
    other.unmount();
    render(<Harness initial={{ ...session, id: 's2' }} userId="ana" />);
    expect(headerButton()).toHaveAccessibleName(`${BUTTON_NAME}. 1 new`);
  });

  it('shows the news again after a reload where the browser keeps nothing, and never fails', () => {
    const restore = breakStorage();
    try {
      const session = base({ kudos: [kudos('k1', 'ben', 'fac')] });
      const first = render(<Harness initial={session} userId="ana" />);
      fireEvent.click(within(openTools()).getByRole('button', { name: 'Close' }));
      // Seen for as long as the page lives.
      expect(headerButton()).toHaveAccessibleName(BUTTON_NAME);
      first.unmount();
      render(<Harness initial={session} userId="ana" />);
      expect(headerButton()).toHaveAccessibleName(`${BUTTON_NAME}. 1 new`);
    } finally {
      restore();
    }
  });

  it('writes nothing seen before the server’s first state is drawn', () => {
    const session = base({ kudos: [kudos('k1', 'ben', 'fac')] });
    const { rerender } = render(<Harness initial={session} userId="ana" ready={false} />);
    openTools();
    expect(localStorage.getItem(SEEN_STORAGE_KEY)).toBeNull();
    rerender(<Harness initial={session} userId="ana" ready />);
    expect(JSON.parse(localStorage.getItem(SEEN_STORAGE_KEY)!)).toEqual([expect.objectContaining({ s: 's1', u: 'ana', kudos: ['k:k1'] })]);
  });

  it('plays a short ring on the header’s button when a tool’s news grows, never for a tool on screen', () => {
    prefersMotion('no-preference');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness initial={base()} userId="ana" onSession={(set) => { setSession = set; }} />);
    // What the first state holds, and what arrives in the quiet seconds after it, plays nothing.
    act(() => setSession(base({ kudos: [kudos('k1', 'ben', 'fac')] })));
    expect(headerButton()).not.toHaveClass('fx-ring');
    vi.setSystemTime(20_000);
    act(() => setSession(base({ kudos: [kudos('k1', 'ben', 'fac'), kudos('k2', 'fac', 'ben')] })));
    expect(headerButton()).toHaveClass('fx-ring');
    headerButton().classList.remove('fx-ring');
    // With the kudos on screen, a new one is seen as it comes: no ring.
    openTab('Kudos');
    act(() => setSession(base({ kudos: [kudos('k1', 'ben', 'fac'), kudos('k2', 'fac', 'ben'), kudos('k3', 'ben', 'ana')] })));
    expect(headerButton()).not.toHaveClass('fx-ring');
  });

  it('plays no ring for a poll the viewer asks themselves, though it waits for their answer', () => {
    prefersMotion('no-preference');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness initial={base()} userId="ana" onSession={(set) => { setSession = set; }} />);
    act(() => setSession(base({ polls: [] })));
    vi.setSystemTime(20_000);
    act(() => setSession(base({ polls: [poll('p1', { authorId: 'ana' })] })));
    expect(headerButton()).toHaveAccessibleName(`${BUTTON_NAME}. 1 new`);
    expect(headerButton()).not.toHaveClass('fx-ring');
    act(() => setSession(base({ polls: [poll('p1', { authorId: 'ana' }), poll('p2')] })));
    expect(headerButton()).toHaveClass('fx-ring');
  });
});

// The recipient list's groups, each named by its label, and the options
// outside any group: what a screen reader announces with each option.
const recipientGroups = (select: HTMLElement) =>
  within(select).queryAllByRole('group').map((group) => ({
    label: group.getAttribute('label'),
    options: within(group).getAllByRole('option').map((option) => option.textContent)
  }));

describe('kudos', () => {
  it('offers everyone still in the room, then the team’s other members, never oneself nor a guest who left', () => {
    render(<Harness initial={base()} userId="ana" />);
    const recipient = within(openTab('Kudos')).getByLabelText('Recipient');
    const offered = within(recipient).getAllByRole('option').map((option) => option.textContent);
    // Zoé is a member who is not in the session; Gaston, a guest who left.
    expect(offered).toEqual(['Choose a person', 'Ben', 'Fatima', 'Zoé']);
    expect(recipientGroups(recipient)).toEqual([
      { label: 'In this session', options: ['Ben', 'Fatima'] },
      { label: 'Other team members', options: ['Zoé'] }
    ]);
  });

  it('offers a guest still in the room who is not a member, and a member who left among the other members', () => {
    const people = [{ id: 'fac', name: 'Fatima' }, { id: 'ana', name: 'Ana' }, { id: 'ben', name: 'Ben' }, { id: 'gus', name: 'Gus' }];
    render(<Harness initial={base({ leftUsers: ['ben'] })} people={people} userId="ana" />);
    const recipient = within(openTab('Kudos')).getByLabelText('Recipient');
    expect(recipientGroups(recipient)).toEqual([
      { label: 'In this session', options: ['Fatima', 'Gus'] },
      { label: 'Other team members', options: ['Ben', 'Zoé'] }
    ]);
  });

  it('draws one plain list while every member is in the room', () => {
    const members = [{ id: 'fac', name: 'Fatima' }, { id: 'ana', name: 'Ana' }, { id: 'ben', name: 'Ben' }];
    render(<Harness initial={base()} members={members} userId="ana" />);
    const recipient = within(openTab('Kudos')).getByLabelText('Recipient');
    expect(within(recipient).getAllByRole('option').map((option) => option.textContent)).toEqual(['Choose a person', 'Ben', 'Fatima']);
    expect(recipientGroups(recipient)).toEqual([]);
  });

  it('sends a kudos to a member who is not in the session, and lists it with their name', () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} />);
    const dialog = openTab('Kudos');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Proud of you' }));
    fireEvent.change(within(dialog).getByLabelText('Recipient'), { target: { value: 'zoe' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send kudos' }));
    expect(sent.at(-1)!.kudos).toEqual([expect.objectContaining({ kind: 'proud', fromId: 'ana', toId: 'zoe' })]);
    expect(within(dialog).getByRole('status')).toHaveTextContent('Kudos sent to Zoé.');
    expect(within(within(dialog).getByTestId('session-kudos')).getByRole('listitem')).toHaveTextContent('Proud of you for Zoé');
  });

  it('names a kudos to a member who never joined and has since left the team, as the export does, and never offers them', () => {
    // Zoé was thanked while a member and never joined; she has been removed
    // from the team since, so she is one of its former members.
    const members = [{ id: 'fac', name: 'Fatima' }, { id: 'ana', name: 'Ana' }, { id: 'ben', name: 'Ben' }];
    render(<Harness initial={base({ kudos: [kudos('k1', 'ben', 'zoe')] })} members={members} formerMembers={[{ id: 'zoe', name: 'Zoé' }]} userId="ana" />);
    const dialog = openTab('Kudos');
    expect(within(within(dialog).getByTestId('session-kudos')).getByRole('listitem')).toHaveTextContent('Great job for Zoé');
    expect(within(within(dialog).getByLabelText('Recipient')).queryByRole('option', { name: 'Zoé' })).toBeNull();
  });

  it('thanks someone else, and lists it newest first', () => {
    const sent: Session[] = [];
    render(<Harness initial={base({ kudos: [kudos('k0', 'ben', 'fac', { createdAt: 0 })] })} userId="ana" sent={sent} />);
    const dialog = openTab('Kudos');
    const recipient = within(dialog).getByLabelText('Recipient');

    fireEvent.click(within(dialog).getByRole('radio', { name: 'Impressive' }));
    expect(within(dialog).getByRole('radio', { name: 'Impressive' })).toBeChecked();
    fireEvent.change(recipient, { target: { value: 'ben' } });
    fireEvent.change(within(dialog).getByLabelText('Message (optional)'), { target: { value: '  Great   demo ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send kudos' }));

    const given = sent.at(-1)!.kudos!;
    expect(given).toHaveLength(2);
    expect(given[1]).toMatchObject({ kind: 'impressive', fromId: 'ana', toId: 'ben', message: 'Great demo' });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Kudos sent to Ben.');
    const items = within(within(dialog).getByTestId('session-kudos')).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Impressive for Ben');
    expect(items[0]).toHaveTextContent('Great demo');
    expect(items[0]).toHaveTextContent('From you');
    expect(items[1]).toHaveTextContent('Great job for Fatima');
    expect(items[1]).toHaveTextContent('From Ben');
  });

  it('says in words when the viewer gave someone three kudos, and sends no fourth', () => {
    const sent: Session[] = [];
    const three = [kudos('k1', 'ana', 'ben'), kudos('k2', 'ana', 'ben'), kudos('k3', 'ana', 'ben')];
    render(<Harness initial={base({ kudos: three })} userId="ana" sent={sent} />);
    const dialog = openTab('Kudos');
    fireEvent.change(within(dialog).getByLabelText('Recipient'), { target: { value: 'ben' } });
    expect(within(dialog).getByTestId('kudos-limit')).toHaveTextContent('You have given Ben three kudos in this session');
    expect(within(dialog).getByRole('button', { name: 'Send kudos' })).toBeDisabled();
    // Someone else still can be thanked.
    fireEvent.change(within(dialog).getByLabelText('Recipient'), { target: { value: 'fac' } });
    expect(within(dialog).queryByTestId('kudos-limit')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Send kudos' })).toBeEnabled();
    expect(sent).toHaveLength(0);
  });

  it.each(['retrospective', 'healthcheck'] as const)('never says who sent a kudos in an anonymous %s, and thanks the team rather than the room', (kind) => {
    render(<Harness kind={kind} initial={base({ settings: { isAnonymous: true }, kudos: [kudos('k1', 'ben', 'fac')] })} userId="fac" facilitator />);
    const dialog = openTab('Kudos');
    expect(within(dialog).getByText(/This session is anonymous/)).toBeInTheDocument();
    const item = within(within(dialog).getByTestId('session-kudos')).getByRole('listitem');
    expect(item).toHaveTextContent('Great job for you');
    expect(item).not.toHaveTextContent('Ben');
    expect(item).not.toHaveTextContent(/From/);
    // The team's members, in one plain list: a group of those in the room
    // would say who is behind each "Participant n".
    const recipient = within(dialog).getByLabelText('Recipient');
    const offered = within(recipient).getAllByRole('option').map((option) => option.textContent);
    expect(offered).toEqual(['Choose a person', 'Ana', 'Ben', 'Zoé']);
    expect(recipientGroups(recipient)).toEqual([]);
  });

  // Words a French-speaking team writes on a kudos card, not a translation of
  // the English ones ("Quelle fierté", "Quel bonheur"), and a line that reads
  // as a card addressed to someone ("Merci pour Zoé" said thanks for Zoé).
  it('speaks French as a team writes it: its kinds, its groups and its lines', () => {
    const sent: Session[] = [];
    render(<LanguageProvider initialLanguage="fr"><Harness initial={base()} userId="ana" sent={sent} /></LanguageProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^Outils de la session/ }));
    const dialog = screen.getByRole('dialog', { name: 'Outils de la session' });
    fireEvent.click(within(dialog).getByRole('tab', { name: /Kudos$/ }));
    expect(within(dialog).getAllByRole('radio').map((radio) => radio.closest('label')!.querySelector('[data-kudos-kind-word]')!.textContent)).toEqual([
      'Merci', 'Bravo', 'Chapeau', 'Félicitations', 'Impressionnant', 'Un vrai plaisir'
    ]);
    const recipient = within(dialog).getByLabelText('Destinataire');
    expect(recipientGroups(recipient)).toEqual([
      { label: 'Dans cette session', options: ['Ben', 'Fatima'] },
      { label: 'Autres membres de l’équipe', options: ['Zoé'] }
    ]);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Chapeau' }));
    fireEvent.change(recipient, { target: { value: 'zoe' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Envoyer des kudos' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('Kudos envoyés à Zoé.');
    const line = within(within(dialog).getByTestId('session-kudos')).getByRole('listitem');
    // U+00A0 before the colon: the mark never wraps onto a line of its own.
    expect(line.querySelector('p')!.textContent).toBe('Pour Zoé\u00a0: Chapeau');
    expect(line).toHaveTextContent('De votre part');
  });

  // "Une fois désactivés, plus personne…" hung its participle on "personne":
  // the sentence names what is turned off.
  it('says in French what turning kudos off does, the kudos named', () => {
    render(<LanguageProvider initialLanguage="fr"><Harness initial={base()} userId="fac" facilitator /></LanguageProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^Outils de la session/ }));
    const dialog = screen.getByRole('dialog', { name: 'Outils de la session' });
    fireEvent.click(within(dialog).getByRole('tab', { name: /Kudos$/ }));
    expect(within(dialog).getByRole('switch', { name: 'Kudos dans cette session' })).toHaveAccessibleDescription(
      'Une fois les kudos désactivés, plus personne ne peut en envoyer\u202f; ceux déjà donnés restent visibles.'
    );
  });

  it('lets the facilitator turn kudos off, after which everyone reads the kudos given and nobody sends one', () => {
    const sent: Session[] = [];
    const { unmount } = render(<Harness initial={base({ kudos: [kudos('k1', 'ben', 'ana')] })} userId="fac" facilitator sent={sent} />);
    let dialog = openTab('Kudos');
    const toggle = within(dialog).getByRole('switch', { name: 'Kudos in this session' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    expect(sent.at(-1)!.settings!.kudosDisabled).toBe(true);
    expect(within(dialog).getByRole('switch', { name: 'Kudos in this session' })).toHaveAttribute('aria-checked', 'false');
    unmount();

    render(<Harness initial={sent.at(-1)!} userId="ana" />);
    dialog = openTab('Kudos');
    expect(within(dialog).getByTestId('kudos-off')).toHaveTextContent('The facilitator turned kudos off for this session.');
    expect(within(dialog).queryByRole('button', { name: 'Send kudos' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('switch')).not.toBeInTheDocument();
    expect(within(dialog).getByTestId('session-kudos')).toHaveTextContent('Great job for you');
  });

  it('says a kudos the viewer receives in a polite live region, once the session is live and past its quiet seconds', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness initial={base({ kudos: [kudos('k0', 'ben', 'ana')] })} userId="ana" onSession={(set) => { setSession = set; }} />);
    const region = announcer();
    expect(region).toHaveAttribute('aria-live', 'polite');
    // What the first state holds is no news.
    expect(region).toBeEmptyDOMElement();
    // Nor what arrives in the quiet seconds after it.
    act(() => setSession(base({ kudos: [kudos('k0', 'ben', 'ana'), kudos('k1', 'fac', 'ana')] })));
    expect(region).toBeEmptyDOMElement();
    vi.setSystemTime(20_000);
    act(() => setSession(base({ kudos: [kudos('k0', 'ben', 'ana'), kudos('k1', 'fac', 'ana'), kudos('k2', 'ben', 'ana', { kind: 'thanks' }), kudos('k3', 'ana', 'ben')] })));
    expect(region).toHaveTextContent('Ben sent you kudos: Thank you');
  });

  // A live region speaks when its content changes, and the same words set
  // again change nothing: in an anonymous session two kudos of one kind read
  // alike, as do a sender's repeats. Each kudos replaces the line instead.
  it('says a kudos that reads like the one before it again: the line is replaced, not left as it was', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    const anonymous = { settings: { isAnonymous: true } };
    render(<Harness initial={base(anonymous)} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    const region = announcer();
    act(() => setSession(base({ ...anonymous, kudos: [kudos('k1', 'ben', 'ana')] })));
    expect(region).toHaveTextContent('You received kudos: Great job');
    const first = region.firstChild;
    act(() => setSession(base({ ...anonymous, kudos: [kudos('k1', 'ben', 'ana'), kudos('k2', 'fac', 'ana')] })));
    expect(region).toHaveTextContent(/^You received kudos: Great job$/);
    expect(region.firstChild).not.toBe(first);
  });

  it('says again that the session holds as many kudos as it can when the viewer tries again', () => {
    const full = Array.from({ length: KUDOS_PER_SESSION_MAX }, (_, index) => kudos(`k${index}`, 'ben', 'fac'));
    const sent: Session[] = [];
    render(<Harness initial={base({ kudos: full })} userId="ana" sent={sent} />);
    const dialog = openTab('Kudos');
    fireEvent.change(within(dialog).getByLabelText('Recipient'), { target: { value: 'ben' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send kudos' }));
    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent('This session holds as many kudos as it can.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send kudos' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('This session holds as many kudos as it can.');
    expect(within(dialog).getByRole('alert')).not.toBe(alert);
    expect(sent).toHaveLength(0);
  });

  it('keeps the sender out of the announcement in an anonymous session', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    const anonymous = { settings: { isAnonymous: true } };
    render(<Harness initial={base(anonymous)} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    act(() => setSession(base({ ...anonymous, kudos: [kudos('k1', 'ben', 'ana')] })));
    expect(announcer()).toHaveTextContent('You received kudos: Great job');
    expect(announcer()).not.toHaveTextContent('Ben');
  });

  // The kudos on screen show it as it comes: the live region would say it twice.
  it('says nothing of a kudos the viewer receives while the kudos are on screen', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness initial={base()} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    const dialog = openTab('Kudos');
    act(() => setSession(base({ kudos: [kudos('k1', 'ben', 'ana')] })));
    expect(within(dialog).getByTestId('session-kudos')).toHaveTextContent('Great job for you');
    expect(announcer()).toBeEmptyDOMElement();
  });
});

describe('quick polls', () => {
  it('says a poll someone else asks in the live region, naming them, and nothing of the viewer’s own', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness initial={base()} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    act(() => setSession(base({ polls: [poll('p1')] })));
    expect(announcer()).toHaveTextContent(/^Ben asked a poll: Ship on Friday p1\?$/);
    const line = announcer().firstChild;
    act(() => setSession(base({ polls: [poll('p1'), poll('p2', { authorId: 'ana' })] })));
    expect(announcer().firstChild).toBe(line);
  });

  // With several pods, a broadcast can be older than the state on screen. The
  // rail's ring follows what comes back; the live region says a thing once.
  it('does not say again a poll gone from one broadcast and back in the next', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness initial={base()} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    act(() => setSession(base({ polls: [poll('p1')] })));
    const line = announcer().firstChild;
    expect(line).toHaveTextContent(/^Ben asked a poll: Ship on Friday p1\?$/);
    act(() => setSession(base()));
    act(() => setSession(base({ polls: [poll('p1')] })));
    expect(announcer().firstChild).toBe(line);
  });

  // One state can bring arrivals in several tools (two broadcasts drawn at
  // once, as Socket.IO's polling fallback can deliver them): the newest is
  // said, whichever tool it is in, not the last tool's.
  it('says the newest of what arrives in several tools at once', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness initial={base()} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    const proposal = { id: 'x1', text: 'Cameras on', authorId: 'ben', createdAt: 2 };
    const first = { kudos: [kudos('k1', 'ben', 'ana', { createdAt: 19_999 })], polls: [poll('p1')], agreementProposals: [proposal] };
    act(() => setSession(base(first)));
    expect(announcer()).toHaveTextContent(/^Ben sent you kudos: Great job$/);
    act(() => setSession(base({ ...first, kudos: [...first.kudos, kudos('k2', 'fac', 'ana', { createdAt: 3 })], polls: [poll('p1'), poll('p2', { createdAt: 19_999 })] })));
    expect(announcer()).toHaveTextContent(/^Ben asked a poll: Ship on Friday p2\?$/);
  });

  it('never says who asked a poll in an anonymous session', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    const anonymous = { settings: { isAnonymous: true } };
    render(<Harness initial={base(anonymous)} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    act(() => setSession(base({ ...anonymous, polls: [poll('p1')] })));
    expect(announcer()).toHaveTextContent(/^New poll: Ship on Friday p1\?$/);
  });

  it('writes a preset’s options in the session’s template language, whatever the viewer reads', () => {
    const sent: Session[] = [];
    render(<Harness initial={base({ templateLanguage: 'fr' })} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    expect(within(dialog).getByLabelText('Question')).toHaveFocus();
    fireEvent.change(within(dialog).getByLabelText('Question'), { target: { value: '  Ship   on Friday? ' } });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Strongly agree to strongly disagree' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    const created = sent.at(-1)!.polls![0];
    expect(created).toMatchObject({ authorId: 'ana', question: 'Ship on Friday?', preset: 'agreement' });
    expect(created.options.map((option) => option.label)).toEqual([
      'Tout à fait d’accord', 'D’accord', 'Ni d’accord ni pas d’accord', 'Pas d’accord', 'Pas du tout d’accord'
    ]);
    expect(within(dialog).getByRole('button', { name: 'New poll' })).toHaveFocus();
  });

  // All in view, one press each, in the order the column's field lists them
  // (PollPicker): a closed list said nothing of what a poll can offer.
  it('lists every set of answers a poll can offer, options of one’s own first, “Yes / No” chosen', () => {
    render(<Harness initial={base()} userId="ana" />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    const answers = within(dialog).getByRole('group', { name: 'Answers' });
    const radios = within(answers).getAllByRole('radio');
    expect(radios.map((radio) => radio.closest('label')!.textContent)).toEqual([
      'Options of my own', 'Yes / No', 'Agree / Disagree', 'Strongly agree to strongly disagree', 'Very likely to very unlikely',
      'Very satisfied to very dissatisfied', 'T-shirt sizes, XS to XL', '0 to 5'
    ]);
    expect(within(answers).getByRole('radio', { checked: true })).toHaveAccessibleName('Yes / No');
    expect(within(dialog).queryByRole('textbox', { name: 'Option 1' })).not.toBeInTheDocument();
    // Chosen, their fields open right under them.
    fireEvent.click(radios[0]);
    const first = within(answers).getByRole('textbox', { name: 'Option 1' });
    expect(radios[0].compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(first.compareDocumentPosition(radios[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('writes a health check’s preset in its built-in model’s language', () => {
    const sent: Session[] = [];
    render(<Harness kind="healthcheck" initial={base({ templateId: 'team_health_fr' })} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    fireEvent.change(within(dialog).getByLabelText('Question'), { target: { value: 'Ready?' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(sent.at(-1)!.polls![0].options.map((option) => option.label)).toEqual(['Oui', 'Non']);
  });

  it('takes options of one’s own, and says what is wrong with them', () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Write a question.');
    fireEvent.change(within(dialog).getByLabelText('Question'), { target: { value: 'Lunch?' } });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Options of my own' }));
    fireEvent.change(within(dialog).getByLabelText('Option 1'), { target: { value: 'Pizza' } });
    fireEvent.change(within(dialog).getByLabelText('Option 2'), { target: { value: 'pizza' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Two options say the same thing.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add an option' }));
    fireEvent.change(within(dialog).getByLabelText('Option 2'), { target: { value: 'Sushi' } });
    fireEvent.change(within(dialog).getByLabelText('Option 3'), { target: { value: 'Salad' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove option 3' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(sent.at(-1)!.polls![0]).toMatchObject({ preset: 'custom', options: [{ id: 'o1', label: 'Pizza' }, { id: 'o2', label: 'Sushi' }] });
    expect(sent).toHaveLength(1);
  });

  // The product owner's default: a poll is read as its answers come in. The
  // poll says it when it is asked; nothing is read into its absence, so a poll
  // asked before, or by an older client, stays hidden as it was asked.
  it('shows the results of a new poll from the start, as the answers come in, its author free to hide them', () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    fireEvent.change(within(dialog).getByLabelText('Question'), { target: { value: 'Ready?' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(sent.at(-1)!.polls![0].revealed).toBe(true);
    const rows = () =>
      within(within(dialog).getByRole('list', { name: 'Results of “Ready?”' })).getAllByRole('listitem').map((row) => row.textContent);
    expect(within(dialog).getByText('Results shown')).toBeInTheDocument();
    expect(rows()).toEqual(['Yes0 answers, 0%', 'No0 answers, 0%']);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Yes' }));
    expect(rows()).toEqual(['Yes1 answer, 100%', 'No0 answers, 0%']);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Hide results of the poll “Ready?”' }));
    expect(sent.at(-1)!.polls![0].revealed).toBe(false);
    expect(within(dialog).getByText('Results hidden')).toBeInTheDocument();
    expect(within(dialog).queryByTestId('poll-results')).not.toBeInTheDocument();
  });

  // Shown from the start, the figures change under the eyes of whoever is
  // about to press Hide, Close or Delete below them: each count keeps the room
  // of the widest it can be, everyone still here on one answer, so the words
  // beside it never rewrap and nothing below moves. The reserve is not text.
  it('keeps the room of the widest count on every result, in both languages', () => {
    const answers = { ben: 'yes', gone: 'yes' };
    for (const [language, widest] of [['en', '3 answers, 100%'], ['fr', `3 réponses, ${formatPercent(1, 'fr-CH')}`]] as const) {
      const { unmount } = render(
        <LanguageProvider initialLanguage={language}>
          <Harness initial={base({ polls: [poll('p1', { revealed: true, answers })] })} userId="ana" />
        </LanguageProvider>
      );
      fireEvent.click(headerButton());
      const results = within(screen.getByRole('dialog')).getByTestId('poll-results');
      const counts = [...results.querySelectorAll<HTMLElement>('[data-widest]')];
      expect(counts.map((count) => count.dataset.widest)).toEqual([widest, widest]);
      for (const count of counts) expect(count.className.split(/\s+/)).toEqual(expect.arrayContaining(COUNT_ROOM.split(/\s+/)));
      expect(results).not.toHaveTextContent(widest);
      unmount();
    }
  });

  it('counts who answered among the participants still here, and keeps the results hidden until revealed', () => {
    const answers = { fac: 'yes', ben: 'no', gone: 'yes' };
    render(<Harness initial={base({ polls: [poll('p1', { answers })] })} userId="ana" />);
    const dialog = openTab('Polls');
    // Gaston left: neither his answer nor his place counts.
    expect(within(dialog).getByTestId('poll-answered')).toHaveTextContent('2 of 3 participants answered');
    expect(within(dialog).getByText('Results hidden')).toBeInTheDocument();
    expect(within(dialog).queryByTestId('poll-results')).not.toBeInTheDocument();
    // Not the author, nor the facilitator: no control.
    expect(within(dialog).queryByRole('button', { name: /Show results/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
  });

  it('lets the author reveal the results, said in words and never by person, then close and delete the poll', () => {
    const sent: Session[] = [];
    render(<Harness initial={base({ polls: [poll('p1', { authorId: 'ana', answers: { fac: 'yes', ben: 'yes', ana: 'no' } })] })} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show results of the poll “Ship on Friday p1?”' }));
    expect(sent.at(-1)!.polls![0].revealed).toBe(true);
    const results = within(dialog).getByRole('list', { name: 'Results of “Ship on Friday p1?”' });
    const rows = within(results).getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toEqual(['Yes2 answers, 67%', 'No1 answer, 33%']);
    expect(results).not.toHaveTextContent(/Fatima|Ben|Ana/);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close poll “Ship on Friday p1?”' }));
    expect(sent.at(-1)!.polls![0].closed).toBe(true);
    expect(within(dialog).getByText('Closed')).toBeInTheDocument();
    // Closed, it takes no answer, its answers still in the tab order.
    const written = sent.length;
    const yes = within(dialog).getByRole('radio', { name: 'Yes' });
    expect(yes).toHaveAttribute('aria-disabled', 'true');
    expect(yes).not.toBeDisabled();
    fireEvent.click(yes);
    expect(sent).toHaveLength(written);
    expect(within(dialog).getByRole('radio', { name: 'No' })).toBeChecked();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete the poll “Ship on Friday p1?”' }));
    const confirm = screen.getByRole('dialog', { name: 'Delete this poll?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(sent.at(-1)!.polls).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete the poll “Ship on Friday p1?”' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this poll?' })).getByRole('button', { name: 'Delete' }));
    expect(sent.at(-1)!.polls).toEqual([]);
    expect(within(dialog).getByText('No polls yet.')).toBeInTheDocument();
  });

  // French: "répondre" takes "à", so a poll is never "répondu"; the reader is
  // addressed as "vous" (docs/agents/i18n.md).
  it('says offline, in both languages, that polls can be asked and answered again once back online', () => {
    const { unmount } = render(<Harness initial={base()} userId="ana" live={false} />);
    let dialog = openTab('Polls');
    expect(within(dialog).getByText('Polls can be asked and answered again once the session is back online.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'New poll' })).toBeDisabled();
    unmount();

    render(<LanguageProvider initialLanguage="fr"><Harness initial={base()} userId="ana" live={false} /></LanguageProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^Outils de la session/ }));
    dialog = screen.getByRole('dialog', { name: 'Outils de la session' });
    fireEvent.click(within(dialog).getByRole('tab', { name: /Sondages$/ }));
    expect(within(dialog).getByText('Vous pourrez de nouveau lancer des sondages et y répondre dès que la session sera de retour en ligne.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Nouveau sondage' })).toBeDisabled();
  });

  // "Close poll" goes once the poll is closed, and the newest of two open
  // polls moves below the other: either drops the focus to the page unless it
  // is put back once the closed poll is drawn (docs/agents/accessibility.md).
  it('keeps the focus on a poll it closes, on that poll’s results button, never on the page', () => {
    const polls = [poll('p1', { authorId: 'ana', createdAt: 1 }), poll('p2', { authorId: 'ana', createdAt: 2 })];
    render(<Harness initial={base({ polls })} userId="ana" />);
    const dialog = openTab('Polls');
    const close = within(dialog).getByRole('button', { name: 'Close poll “Ship on Friday p2?”' });
    close.focus();
    fireEvent.click(close);
    expect(within(dialog).getAllByRole('article').map((card) => card.getAttribute('data-poll-id'))).toEqual(['p1', 'p2']);
    expect(within(dialog).getByRole('button', { name: 'Show results of the poll “Ship on Friday p2?”' })).toHaveFocus();
  });

  // A control that locks while it holds the keyboard keeps it: `aria-disabled`,
  // never `disabled`, which drops the focus to the page
  // (docs/agents/accessibility.md, "A button that waits says why, and keeps
  // its place"). The poll on a card does the same (cardPolls.test.tsx).
  it('keeps the keyboard on a poll that locks: on an answer once it is closed, on its controls once offline', () => {
    let deliver: (session: Session) => void = () => undefined;
    const sent: Session[] = [];
    const props = { userId: 'ana', sent, onSession: (set: (session: Session) => void) => { deliver = set; } };
    const { rerender } = render(<Harness initial={base({ polls: [poll('p1', { authorId: 'ana' })] })} {...props} />);
    const dialog = openTab('Polls');
    const yes = within(dialog).getByRole('radio', { name: 'Yes' });
    yes.focus();
    // Closed by someone else.
    act(() => deliver(base({ polls: [poll('p1', { authorId: 'ana', closed: true })] })));
    expect(yes).toHaveFocus();
    expect(yes).not.toBeDisabled();
    expect(yes).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(yes);
    expect(sent).toHaveLength(0);
    expect(yes).not.toBeChecked();

    act(() => deliver(base({ polls: [poll('p1', { authorId: 'ana' })] })));
    const close = within(dialog).getByRole('button', { name: 'Close poll “Ship on Friday p1?”' });
    close.focus();
    rerender(<Harness initial={base()} {...props} live={false} />);
    expect(close).toHaveFocus();
    for (const name of ['Show results of the poll “Ship on Friday p1?”', 'Close poll “Ship on Friday p1?”', 'Delete the poll “Ship on Friday p1?”']) {
      const control = within(dialog).getByRole('button', { name });
      expect(control).not.toBeDisabled();
      expect(control).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(control);
    }
    expect(sent).toHaveLength(0);
    expect(screen.queryByRole('dialog', { name: 'Delete this poll?' })).not.toBeInTheDocument();
    // Offline, an answer is not taken either.
    fireEvent.click(within(dialog).getByRole('radio', { name: 'No' }));
    expect(sent).toHaveLength(0);
  });

  it('lets the facilitator control a poll someone else asked, and names its author outside an anonymous session', () => {
    const { unmount } = render(<Harness initial={base({ polls: [poll('p1')] })} userId="fac" facilitator />);
    let dialog = openTab('Polls');
    expect(within(dialog).getByText(/Asked by Ben/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Show results/ })).toBeInTheDocument();
    unmount();
    render(<Harness initial={base({ settings: { isAnonymous: true }, polls: [poll('p1')] })} userId="fac" facilitator />);
    dialog = openTab('Polls');
    expect(within(dialog).queryByText(/Asked by/)).not.toBeInTheDocument();
  });

  it('keeps an entry this release cannot read when it writes the list', () => {
    const sent: Session[] = [];
    const future = { id: 'p9', kind: 'ranking', question: 'Order these' } as unknown as SessionPoll;
    render(<Harness initial={base({ polls: [future, poll('p1')] })} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Yes' }));
    expect(sent.at(-1)!.polls![0]).toEqual(future);
    expect(sent.at(-1)!.polls![1].answers).toEqual({ ana: 'yes' });
  });
});

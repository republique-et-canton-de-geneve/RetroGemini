import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { cardDraftTexts, cardKudosRecipient, cardStillShown } from '../components/session/tools/cardTools';
import CardToolsButton from '../components/session/tools/CardToolsButton';
import LanguageProvider from '../i18n/LanguageProvider';
import { dataService } from '../services/dataService';
import type { SessionPoll } from '../types';
import { AGREEMENT_TEXT_MAX_LENGTH } from '../utils/agreements.js';
import { cardTones } from '../utils/cardTones';
import { POLLS_PER_SESSION_MAX, POLL_QUESTION_MAX_LENGTH } from '../utils/polls.js';
import { effectivePair } from './helpers/tailwindTheme';
import { ToolsHarness as Harness, type HarnessSession as Session } from './helpers/sessionToolsHarness';

/**
 * The tools of one card (docs/agents/session-tools.md, *Tools from a card*):
 * a readable card's button opens the tools dialog in card mode, its words
 * quoted, prefilled into a new poll and an agreement, and its author chosen
 * for kudos where the viewer may thank them. What a tab sends stays on it.
 */

vi.mock('../services/dataService', () => ({
  dataService: { writeAgreements: vi.fn() }
}));
const write = vi.mocked(dataService.writeAgreements);

const base = (extra: Partial<Session> = {}): Session => ({ id: 's1', name: 'Sprint 12', settings: { isAnonymous: false }, leftUsers: ['gone'], ...extra });
const CARD = { text: 'Deploys on Friday\n  keep breaking   the weekend', authorId: 'ben' };
const WORDS = 'Deploys on Friday keep breaking the weekend';
const poll = (id: string): SessionPoll => ({
  id, authorId: 'ben', question: `Question ${id}?`, preset: 'yesNo', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }], createdAt: 1, closed: true
});

// A card is found by its words, as an accessible name reads them: on one line.
const cardOf = (text: string) => screen.getByRole('article', { name: text.replace(/\s+/g, ' ').trim() });
const cardButton = (text = CARD.text) => within(cardOf(text)).getByRole('button', { name: 'Card tools' });
const openCard = (text = CARD.text) => {
  fireEvent.click(cardButton(text));
  return screen.getByRole('dialog', { name: 'Card tools' });
};
const tabsOf = (dialog: HTMLElement) => within(within(dialog).getByRole('tablist')).getAllByRole('tab').map((tab) => tab.textContent?.replace(/^[a-z_]+/, ''));

afterEach(() => {
  write.mockReset();
  localStorage.clear();
});

describe('cardDraftTexts', () => {
  it('puts the card’s words on one line, cut to each field’s length', () => {
    expect(cardDraftTexts(CARD.text)).toEqual({ question: WORDS, agreement: WORDS });
    const long = `${'word '.repeat(80)}end`;
    const { question, agreement } = cardDraftTexts(long);
    expect(question.length).toBeLessThanOrEqual(POLL_QUESTION_MAX_LENGTH);
    expect(agreement.length).toBeLessThanOrEqual(AGREEMENT_TEXT_MAX_LENGTH);
    expect(question).toBe(question.trimEnd());
    expect(long.startsWith(agreement)).toBe(true);
    // An emoji across the limit is left out whole, never halved.
    const emoji = cardDraftTexts(`${'a'.repeat(POLL_QUESTION_MAX_LENGTH - 1)}🎉`).question;
    expect(emoji).toBe('a'.repeat(POLL_QUESTION_MAX_LENGTH - 1));
    expect(cardDraftTexts(undefined)).toEqual({ question: '', agreement: '' });
  });
});

describe('cardKudosRecipient', () => {
  const rule = { authorId: 'ben', viewerId: 'ana', anonymous: false, kudosOff: false, recipientIds: new Set(['ben', 'fac']) };
  it('is the card’s named author, someone else the viewer may thank', () => {
    expect(cardKudosRecipient(rule)).toBe('ben');
  });
  it.each([
    ['the viewer’s own card', { authorId: 'ana' }],
    ['a group, which has no author', { authorId: null }],
    ['an anonymous session', { anonymous: true }],
    ['kudos turned off', { kudosOff: true }],
    ['an author the viewer may not thank (a guest who left)', { recipientIds: new Set(['fac']) }]
  ])('is nobody for %s', (_case, change) => {
    expect(cardKudosRecipient({ ...rule, ...change })).toBeNull();
  });
});

describe('cardStillShown', () => {
  type Board = Parameters<typeof cardStillShown>[0];
  // Ben's card on its own, and a group holding one of Ana's cards and one of Ben's.
  const board = (phase: string, revealBrainstorm: boolean, change: Partial<Board> = {}): Board => ({
    phase,
    settings: { revealBrainstorm },
    tickets: [
      { id: 't-ben', authorId: 'ben', groupId: null },
      { id: 't-ana', authorId: 'ana', groupId: 'g-1' },
      { id: 't-ben2', authorId: 'ben', groupId: 'g-1' }
    ],
    groups: [{ id: 'g-1' }],
    ...change
  } as unknown as Board);
  const card = { text: 'Deploys on Friday', authorId: 'ben', ticketId: 't-ben' };
  const group = { text: 'Tooling', groupId: 'g-1' };

  it.each(['GROUP', 'VOTE', 'DISCUSS', 'REVIEW', 'CLOSE'])('keeps a card and a group shown in %s, which shows every card', (phase) => {
    expect(cardStillShown(board(phase, false), card, 'ana')).toBe(true);
    expect(cardStillShown(board(phase, false), group, 'ana')).toBe(true);
  });
  // Not in the earlier steps either, which draw no card: the side panel is there all along.
  it.each(['ICEBREAKER', 'WELCOME', 'OPEN_ACTIONS', 'BRAINSTORM', 'OPEN_BOARD'])('hides from its reader, in %s, a card or a group the cards hidden keep from them', (phase) => {
    expect(cardStillShown(board(phase, false), card, 'ana')).toBe(false);
    expect(cardStillShown(board(phase, false), group, 'ana')).toBe(false);
    // Their author reads them still, and everyone once the cards are shown.
    expect(cardStillShown(board(phase, false), card, 'ben')).toBe(true);
    expect(cardStillShown(board(phase, false, { tickets: board(phase, false).tickets.filter((t) => t.id !== 't-ben2') }), group, 'ana')).toBe(true);
    expect(cardStillShown(board(phase, true), card, 'ana')).toBe(true);
    expect(cardStillShown(board(phase, true), group, 'ana')).toBe(true);
  });
  it('no longer shows a deleted card, nor a topic whose group is gone', () => {
    expect(cardStillShown(board('DISCUSS', true, { tickets: [] }), card, 'ana')).toBe(false);
    expect(cardStillShown(board('DISCUSS', true, { groups: [] }), group, 'ana')).toBe(false);
  });
  it('keeps a card that names neither', () => {
    expect(cardStillShown(board('BRAINSTORM', false, { tickets: [], groups: [] }), { text: 'Words' }, 'ana')).toBe(true);
  });
});

describe('a card’s tools button', () => {
  it('says what it offers in its title, and opens the dialog', () => {
    render(<Harness initial={base()} userId="ana" cards={[CARD, { text: 'My own card', authorId: 'ana' }]} />);
    expect(cardButton()).toHaveAttribute('title', 'Poll the room, send kudos or propose an agreement');
    expect(cardButton()).toHaveAttribute('aria-haspopup', 'dialog');
    expect(cardButton('My own card')).toHaveAttribute('title', 'Poll the room or propose an agreement');
    // Shown on hover and focus where something hovers, always on a phone.
    expect(cardButton().parentElement!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['[@media(hover:hover)]:opacity-0', 'group-hover:opacity-100', 'focus-within:opacity-100'])
    );
  });

  it('is seen on a white card, at 4.5:1, and takes the hue’s ink on a tinted one', () => {
    const { unmount } = render(<Harness initial={base()} userId="ana" cards={[CARD]} />);
    expect(effectivePair(cardButton()).ratio).toBeGreaterThanOrEqual(4.5);
    unmount();
    // The ink is measured on its tint by utils/cardTones.ts: here, painted inline.
    const { ink } = cardTones('#10b981')!;
    render(<Harness initial={base()} userId="ana" cards={[{ ...CARD, ink }]} />);
    expect(cardButton()).toHaveStyle({ color: ink });
  });

  it('says the facilitator adds the agreement rather than proposing it', () => {
    render(<Harness initial={base()} userId="fac" facilitator cards={[CARD]} />);
    expect(cardButton()).toHaveAttribute('title', 'Poll the room, send kudos or add an agreement');
  });

  it('draws nothing without the session tools', () => {
    const { container } = render(<CardToolsButton card={CARD} />);
    expect(container).toBeEmptyDOMElement();
  });

  // "Sonder la salle" said "poll the room" word for word.
  it('is named in French too, as a French speaker says it', () => {
    render(<LanguageProvider initialLanguage="fr"><Harness initial={base()} userId="ana" cards={[CARD, { text: 'Ma carte', authorId: 'ana' }]} /></LanguageProvider>);
    const button = within(cardOf(CARD.text)).getByRole('button', { name: 'Outils de la carte' });
    expect(button).toHaveAttribute('title', 'Lancer un sondage, envoyer des kudos ou proposer un accord');
    expect(within(cardOf('Ma carte')).getByRole('button', { name: 'Outils de la carte' })).toHaveAttribute('title', 'Lancer un sondage ou proposer un accord');
  });

  it('says in French that the facilitator adds the agreement', () => {
    render(<LanguageProvider initialLanguage="fr"><Harness initial={base()} userId="fac" facilitator cards={[CARD, { text: 'Ma carte', authorId: 'fac' }]} /></LanguageProvider>);
    expect(within(cardOf(CARD.text)).getByRole('button', { name: 'Outils de la carte' })).toHaveAttribute('title', 'Lancer un sondage, envoyer des kudos ou ajouter un accord');
    expect(within(cardOf('Ma carte')).getByRole('button', { name: 'Outils de la carte' })).toHaveAttribute('title', 'Lancer un sondage ou ajouter un accord');
  });
});

describe('the card’s dialog', () => {
  it('quotes the card, and offers a poll on its words, kudos to its author and an agreement', () => {
    render(<Harness initial={base()} userId="ana" cards={[CARD]} />);
    const dialog = openCard();
    expect(within(dialog).getByTestId('card-tools-quote')).toHaveTextContent(WORDS);
    expect(tabsOf(dialog)).toEqual(['Poll', 'Kudos', 'Agreement']);
    expect(within(dialog).getByRole('tab', { name: /Poll$/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByLabelText('Question')).toHaveValue(WORDS);
    expect(within(dialog).getByLabelText('Question')).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('tab', { name: /Kudos$/ }));
    expect(within(dialog).getByLabelText('Recipient')).toHaveValue('ben');
    fireEvent.click(within(dialog).getByRole('tab', { name: /Agreement$/ }));
    expect(within(dialog).getByLabelText('Propose an agreement')).toHaveValue(WORDS);
  });

  it.each([
    ['the viewer’s own card', base(), { text: 'Mine', authorId: 'ana' }],
    ['a group', base(), { text: 'A group title', authorId: null }],
    ['an anonymous session', base({ settings: { isAnonymous: true } }), { text: 'Hidden author', authorId: 'ben' }],
    ['a session with kudos off', base({ settings: { isAnonymous: false, kudosDisabled: true } }), { text: 'Kudos off', authorId: 'ben' }],
    // Gaston is not a member of the team: once gone, nobody can thank him.
    ['a guest who left', base(), { text: 'Gone author', authorId: 'gone' }]
  ])('offers no kudos for %s', (_case, session, card) => {
    render(<Harness initial={session} userId="ana" cards={[card]} />);
    expect(tabsOf(openCard(card.text))).toEqual(['Poll', 'Agreement']);
  });

  // Kudos go to any member of the team, in the room or not.
  it('offers kudos to a member who wrote the card and has left the room, already chosen', () => {
    const sent: Session[] = [];
    render(<Harness initial={base({ leftUsers: ['gone', 'ben'] })} userId="ana" sent={sent} cards={[CARD]} />);
    expect(cardButton()).toHaveAttribute('title', 'Poll the room, send kudos or propose an agreement');
    const dialog = openCard();
    expect(tabsOf(dialog)).toEqual(['Poll', 'Kudos', 'Agreement']);
    fireEvent.click(within(dialog).getByRole('tab', { name: /Kudos$/ }));
    expect(within(dialog).getByLabelText('Recipient')).toHaveValue('ben');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send kudos' }));
    expect(sent.at(-1)!.kudos![0]).toMatchObject({ fromId: 'ana', toId: 'ben' });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Kudos sent to Ben.');
  });

  it('asks the poll, and stays on its tab with the poll shown', () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} cards={[CARD]} />);
    const dialog = openCard();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(sent.at(-1)!.polls![0]).toMatchObject({ authorId: 'ana', question: WORDS, preset: 'yesNo', revealed: true });
    expect(screen.getByRole('dialog', { name: 'Card tools' })).toBe(dialog);
    expect(within(dialog).getByRole('tab', { name: /Poll$/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('article', { name: WORDS })).toBeInTheDocument();
    // The card's words went into that poll: a new one starts blank.
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    expect(within(dialog).getByLabelText('Question')).toHaveValue('');
  });

  // The poll belongs to the card it was asked from, and is drawn on it
  // (CardPolls): every poll its Poll tab asks stores the card, or the Discuss
  // topic's group, the second one too, once the card's words were used.
  it('stores on the poll the card it was asked from, every poll its tab asks', () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} cards={[{ ...CARD, ticketId: 't-1' }]} />);
    const dialog = openCard();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(sent.at(-1)!.polls![0]).toMatchObject({ question: WORDS, ticketId: 't-1' });
    expect(sent.at(-1)!.polls![0]).not.toHaveProperty('groupId');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    fireEvent.change(within(dialog).getByLabelText('Question'), { target: { value: 'And on Monday?' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(sent.at(-1)!.polls![1]).toMatchObject({ question: 'And on Monday?', ticketId: 't-1' });
  });

  it('stores a Discuss topic’s group on the poll its tools ask', () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} cards={[{ text: 'Tooling', groupId: 'g-1' }]} />);
    fireEvent.click(within(openCard('Tooling')).getByRole('button', { name: 'Create the poll' }));
    expect(sent.at(-1)!.polls![0]).toMatchObject({ question: 'Tooling', groupId: 'g-1' });
    expect(sent.at(-1)!.polls![0]).not.toHaveProperty('ticketId');
  });

  it('stores no place on a poll asked from the session tools, nor from a card that names none', () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} cards={[CARD]} />);
    fireEvent.click(screen.getByTestId('session-agreements-button'));
    const tools = screen.getByRole('dialog', { name: 'Session tools' });
    fireEvent.click(within(tools).getByRole('tab', { name: /Polls$/ }));
    fireEvent.click(within(tools).getByRole('button', { name: 'New poll' }));
    fireEvent.change(within(tools).getByLabelText('Question'), { target: { value: 'Lunch?' } });
    fireEvent.click(within(tools).getByRole('button', { name: 'Create the poll' }));
    fireEvent.click(within(tools).getByRole('button', { name: 'Close' }));
    fireEvent.click(within(openCard()).getByRole('button', { name: 'Create the poll' }));
    expect(sent.at(-1)!.polls).toHaveLength(2);
    for (const asked of sent.at(-1)!.polls!) {
      expect(asked).not.toHaveProperty('ticketId');
      expect(asked).not.toHaveProperty('groupId');
    }
  });

  it('sends kudos to the card’s author, and stays on the tab', () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} cards={[CARD]} />);
    const dialog = openCard();
    fireEvent.click(within(dialog).getByRole('tab', { name: /Kudos$/ }));
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Great job' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send kudos' }));
    expect(sent.at(-1)!.kudos![0]).toMatchObject({ kind: 'greatJob', fromId: 'ana', toId: 'ben' });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Kudos sent to Ben.');
    expect(within(dialog).getByRole('tab', { name: /Kudos$/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('proposes the agreement, and stays on the tab with the proposal shown', async () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} cards={[CARD]} />);
    const dialog = openCard();
    fireEvent.click(within(dialog).getByRole('tab', { name: /Agreement$/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Propose' }));
    expect(sent.at(-1)!.agreementProposals![0]).toMatchObject({ text: WORDS, authorId: 'ana' });
    expect(within(dialog).getByText('Waiting for the facilitator')).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByLabelText('Propose an agreement')).toHaveValue(''));
    expect(within(dialog).getByRole('tab', { name: /Agreement$/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('lets the facilitator add the agreement through the route', async () => {
    const added = { id: 'agr_1', text: WORDS, createdAt: 2 };
    write.mockResolvedValue({ ok: true, agreements: [added], agreement: added });
    render(<Harness initial={base()} userId="fac" facilitator cards={[CARD]} />);
    const dialog = openCard();
    fireEvent.click(within(dialog).getByRole('tab', { name: /Agreement$/ }));
    expect(within(dialog).getByLabelText('Add an agreement')).toHaveValue(WORDS);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(write).toHaveBeenCalledWith('add', expect.objectContaining({ text: WORDS, actorId: 'fac', sessionId: 's1' })));
    await waitFor(() => expect(within(dialog).getByLabelText('Add an agreement')).toHaveValue(''));
  });

  // The Poll tab opens on its form: why it cannot be sent is said there, as
  // beside "New poll", and the other two tabs say theirs.
  it('says why the poll cannot be asked while the session is offline', () => {
    render(<Harness initial={base()} userId="ana" live={false} cards={[CARD]} />);
    const dialog = openCard();
    expect(within(dialog).getByLabelText('Question')).toHaveValue(WORDS);
    expect(within(dialog).getByRole('button', { name: 'Create the poll' })).toBeDisabled();
    expect(within(dialog).getByText('Polls can be asked and answered again once the session is back online.')).toBeInTheDocument();
  });

  it('opens on the polls, not on a form that cannot be sent, while the session holds as many polls as it can', () => {
    const polls = Array.from({ length: POLLS_PER_SESSION_MAX }, (_, index) => poll(`p${index}`));
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness initial={base({ polls })} userId="ana" cards={[CARD]} onSession={(set) => { setSession = set; }} />);
    let dialog = openCard();
    expect(within(dialog).queryByLabelText('Question')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'New poll' })).toBeDisabled();
    expect(within(dialog).getByText(`This session holds ${POLLS_PER_SESSION_MAX} polls, the most it can.`)).toBeInTheDocument();
    // A poll deleted makes room: the card's words are still on offer.
    act(() => setSession(base({ polls: polls.slice(1) })));
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    expect(within(dialog).getByLabelText('Question')).toHaveValue(WORDS);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));

    // Full while the form is open (someone else asked the last one): it says so there.
    dialog = openCard();
    act(() => setSession(base({ polls })));
    expect(within(dialog).getByRole('button', { name: 'Create the poll' })).toBeDisabled();
    expect(within(dialog).getByText(`This session holds ${POLLS_PER_SESSION_MAX} polls, the most it can.`)).toBeInTheDocument();
  });

  it('writes nothing while the session is not live', () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} live={false} cards={[CARD]} />);
    const dialog = openCard();
    expect(within(dialog).getByRole('button', { name: 'Create the poll' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('tab', { name: /Agreement$/ }));
    expect(within(dialog).getByRole('button', { name: 'Propose' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('tab', { name: /Kudos$/ }));
    expect(within(dialog).getByLabelText('Recipient')).toHaveValue('ben');
    expect(within(dialog).getByRole('button', { name: 'Send kudos' })).toBeDisabled();
    expect(sent).toHaveLength(0);
  });
});

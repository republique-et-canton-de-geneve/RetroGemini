import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatPercent } from '../components/dashboard/insights/insightsFormat';
import CardPolls from '../components/session/polls/CardPolls';
import { inCardPolls } from '../components/session/polls/cardPollsArea';
import { COUNT_ROOM } from '../components/session/polls/pollLook';
import LanguageProvider from '../i18n/LanguageProvider';
import type { SessionPoll } from '../types';
import { classColor, effectivePair, tokenContrast } from './helpers/tailwindTheme';
import { ToolsHarness as Harness, type HarnessSession as Session } from './helpers/sessionToolsHarness';

/**
 * A poll asked from a card, drawn and answered on that card
 * (docs/agents/session-tools.md, *Tools from a card*), as TeamRetro draws one:
 * its options as full-width rows of one radio group, the share of each behind
 * its row once the results are shown, how many of the participants still in
 * the session answered, and the one control its author and the facilitator
 * have there, to show or hide the results. The views and the writes are the
 * Polls section's (usePollsTool), handed down by the session tools.
 */

vi.mock('../services/dataService', () => ({
  dataService: { writeAgreements: vi.fn() }
}));

const CARD = { text: 'Deploys on Friday\n  keep breaking   the weekend', authorId: 'ben', ticketId: 't-1' };
// The card's words as its tools prefill a poll's question: on one line.
const WORDS = 'Deploys on Friday keep breaking the weekend';
const OTHER = { text: 'Too many meetings', authorId: 'fac', ticketId: 't-2' };

const poll = (id: string, extra: Partial<SessionPoll> = {}): SessionPoll => ({
  id,
  authorId: 'ben',
  question: WORDS,
  preset: 'yesNo',
  options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
  createdAt: 1,
  ticketId: 't-1',
  ...extra
});
// Fatima facilitates; Gaston left the session, and his answer counts nowhere.
const base = (polls: SessionPoll[], extra: Partial<Session> = {}): Session => ({
  id: 's1',
  name: 'Sprint 12',
  settings: { isAnonymous: false },
  leftUsers: ['gone'],
  tickets: [{ id: 't-1' }, { id: 't-2' }],
  groups: [{ id: 'g-1' }],
  polls,
  ...extra
});

const cardOf = (text = CARD.text) => screen.getByRole('article', { name: text.replace(/\s+/g, ' ').trim() });
const answerGroups = (text = CARD.text) => within(cardOf(text)).queryAllByRole('group', { name: /^(Your answer to|Votre réponse à)/ });
const answerGroup = (question: string) => within(cardOf()).getByRole('group', { name: `Your answer to “${question}”` });
// A poll on the card: its frame, around its radio group.
const pollOf = (question: string) => answerGroup(question).closest<HTMLElement>('[data-poll-id]')!;
const rowOf = (radio: HTMLElement) => radio.closest('label')!;

const show = (polls: SessionPoll[], props: Partial<React.ComponentProps<typeof Harness>> = {}, extra: Partial<Session> = {}) => {
  const sent: Session[] = [];
  render(<Harness initial={base(polls, extra)} userId="ana" sent={sent} cards={[CARD, OTHER]} cardPolls {...props} />);
  return sent;
};

afterEach(() => {
  localStorage.clear();
});

describe('a poll on its card', () => {
  it('draws nothing without the session tools, nor on a card no poll was asked from', () => {
    const { container, unmount } = render(<CardPolls place={{ ticketId: 't-1' }} words={WORDS} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    show([poll('p1'), poll('p2', { ticketId: undefined }), poll('p3', { ticketId: 't-1', groupId: 'g-1' })]);
    expect(answerGroups()).toHaveLength(1);
    expect(answerGroups(OTHER.text)).toHaveLength(0);
  });

  it('draws each poll as one radio group of full-width rows, open ones first, its question only when it is not the card’s words', () => {
    show([
      poll('p1', { createdAt: 1 }),
      poll('p2', { createdAt: 2, question: 'Ship on Monday instead?' }),
      poll('p3', { createdAt: 3, question: 'Freeze on Thursdays?', closed: true })
    ]);
    expect(answerGroups().map((group) => group.getAttribute('aria-label') ?? group.querySelector('legend')?.textContent)).toEqual([
      'Your answer to “Ship on Monday instead?”',
      `Your answer to “${WORDS}”`,
      'Your answer to “Freeze on Thursdays?”'
    ]);
    const card = cardOf();
    // Said as a poll, each one: its title, never the card's words again.
    expect(within(card).getAllByText('Poll')).toHaveLength(3);
    expect(within(card).getByText('Ship on Monday instead?')).toBeInTheDocument();
    expect(within(card).queryByText(WORDS)).toBeNull();
    const radios = within(answerGroup('Ship on Monday instead?')).getAllByRole('radio');
    expect(radios.map((radio) => radio.getAttribute('name'))).toEqual([radios[0].getAttribute('name'), radios[0].getAttribute('name')]);
    expect(within(answerGroup('Ship on Monday instead?')).getByRole('radio', { name: 'Yes' })).toBeInTheDocument();
    expect(within(answerGroup('Ship on Monday instead?')).getByRole('radio', { name: 'No' })).toBeInTheDocument();
    // Never who asked it, nor who answered what.
    expect(card).not.toHaveTextContent(/Asked by|Ben|Ana|Fatima/);
  });

  // The tick has a corner of its own on every row, as the kudos tiles keep
  // theirs: drawn only beside the chosen answer, it took 24px from its words,
  // and choosing a long answer rewrapped it and pushed the rows below down.
  it('keeps the tick’s corner on every row, so that choosing an answer never moves its words', () => {
    show([poll('p1')]);
    const radios = within(answerGroup(WORDS)).getAllByRole('radio');
    const padding = (radio: HTMLElement) => rowOf(radio).className.split(/\s+/).filter((name) => /^p[lrxy]?-/.test(name)).sort();
    for (const radio of radios) expect(padding(radio)).toContain('pr-7');
    fireEvent.click(radios[1]);
    expect(radios[1]).toBeChecked();
    // The chosen row keeps the same room for its words as the others, the
    // tick placed in its corner, out of the words' way.
    expect(padding(radios[1])).toEqual(padding(radios[0]));
    const tick = within(rowOf(radios[1])).getByText('check');
    expect(tick.className.split(/\s+/)).toEqual(expect.arrayContaining(['absolute', 'right-2']));
  });

  it('answers on the card: the answer is checked, ticked and outlined, and written through the session', () => {
    const sent = show([poll('p1')]);
    const no = within(answerGroup(WORDS)).getByRole('radio', { name: 'No' });
    fireEvent.click(no);
    expect(sent.at(-1)!.polls![0]).toMatchObject({ id: 'p1', ticketId: 't-1', answers: { ana: 'no' } });
    expect(no).toBeChecked();
    const yes = within(answerGroup(WORDS)).getByRole('radio', { name: 'Yes' });
    expect(yes).not.toBeChecked();
    // Said by the radio's state and a tick, never by a colour alone.
    expect(within(rowOf(no)).getByText('check')).toHaveAttribute('aria-hidden', 'true');
    expect(within(rowOf(yes)).queryByText('check')).toBeNull();
    expect(rowOf(no).className).toMatch(/\bborder-indigo-600\b/);
    expect(rowOf(yes).className).not.toMatch(/\bborder-indigo-600\b/);
    // Answered again from the label's words, the answer changes.
    fireEvent.click(within(rowOf(yes)).getByText('Yes'));
    expect(sent.at(-1)!.polls![0].answers).toEqual({ ana: 'yes' });
  });

  it('shows no count while the results are hidden, and says so in one line', () => {
    show([poll('p1', { answers: { ben: 'yes', fac: 'no' } })]);
    const frame = pollOf(WORDS);
    expect(frame).toHaveTextContent('Results hidden for now.');
    expect(frame).not.toHaveTextContent(/·/);
    for (const radio of within(frame).getAllByRole('radio')) expect(radio).not.toHaveAttribute('aria-describedby');
    expect(frame.querySelector('[style]')).toBeNull();
  });

  it('writes each option’s count and share once the results are shown, a bar behind its row', () => {
    show([poll('p1', { revealed: true, answers: { ben: 'yes', fac: 'yes', ana: 'no', gone: 'no' } })]);
    const frame = pollOf(WORDS);
    const yes = within(frame).getByRole('radio', { name: 'Yes' });
    const no = within(frame).getByRole('radio', { name: 'No' });
    expect(yes).toHaveAccessibleDescription('2 answers, 67%');
    expect(no).toHaveAccessibleDescription('1 answer, 33%');
    expect(rowOf(yes)).toHaveTextContent('2 · 67%');
    expect(frame).not.toHaveTextContent('Results hidden for now.');
    // The bar is decoration: the share is written.
    const bar = rowOf(yes).querySelector<HTMLElement>('[style]')!;
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    expect(bar.style.width).toBe('67%');
    expect(rowOf(no).querySelector<HTMLElement>('[style]')!.style.width).toBe('33%');
  });

  // A poll shows its results from the start, so its figures change with every
  // answer, the viewer's and everyone else's, while the rows are pressed: from
  // "0 · 0%" to "1 · 100%" a count took 14px from the words beside it, and a
  // long answer rewrapped and moved the rows below. Each count keeps the room
  // of the widest it can be, everyone still here on one answer; the reserve is
  // drawn by the style sheet, never text (e2e/kudos-polls.spec.ts measures it).
  it('keeps the room of the widest count on every row, whatever the count says', () => {
    show([poll('p1', { revealed: true })]);
    const frame = pollOf(WORDS);
    const countOf = (name: string) => rowOf(within(frame).getByRole('radio', { name })).querySelector<HTMLElement>('[data-widest]')!;
    const rooms = () => ['Yes', 'No'].map((name) => ({ widest: countOf(name).dataset.widest, says: countOf(name).textContent, classes: countOf(name).className }));
    const before = rooms();
    expect(before.map((room) => [room.widest, room.says])).toEqual([['3 · 100%', '0 · 0%'], ['3 · 100%', '0 · 0%']]);
    for (const room of before) expect(room.classes.split(/\s+/)).toEqual(expect.arrayContaining(COUNT_ROOM.split(/\s+/)));
    fireEvent.click(within(frame).getByRole('radio', { name: 'No' }));
    const after = rooms();
    expect(after.map((room) => [room.widest, room.says])).toEqual([['3 · 100%', '0 · 0%'], ['3 · 100%', '1 · 100%']]);
    expect(after.map((room) => room.classes)).toEqual(before.map((room) => room.classes));
  });

  it('counts only the participants still in the session', () => {
    show([poll('p1', { answers: { ben: 'yes', gone: 'no' } })]);
    expect(pollOf(WORDS)).toHaveTextContent('1 of 3 participants answered');
  });

  it('offers to show and hide the results to the poll’s author, never to another participant', () => {
    const sent: Session[] = [];
    const { unmount } = render(<Harness initial={base([poll('p1')])} userId="ana" cards={[CARD]} cardPolls />);
    expect(within(pollOf(WORDS)).queryByRole('button')).toBeNull();
    unmount();
    render(<Harness initial={base([poll('p1')])} userId="ben" sent={sent} cards={[CARD]} cardPolls />);
    const reveal = within(pollOf(WORDS)).getByRole('button', { name: `Show results of the poll “${WORDS}”` });
    expect(reveal).toHaveTextContent('Show results');
    fireEvent.click(reveal);
    expect(sent.at(-1)!.polls![0].revealed).toBe(true);
    fireEvent.click(within(pollOf(WORDS)).getByRole('button', { name: `Hide results of the poll “${WORDS}”` }));
    expect(sent.at(-1)!.polls![0].revealed).toBe(false);
    // Closing and deleting stay in the side panel.
    expect(within(pollOf(WORDS)).getAllByRole('button')).toHaveLength(1);
  });

  // Under the line that says the results are hidden, the button jumped up by
  // that line once it was pressed (22px, 38px where the French line wraps),
  // and a second press at the same place missed it. In the poll's header
  // nothing above it changes, and its two words share one cell: it keeps its
  // place and its size whichever it says (e2e/kudos-polls.spec.ts measures it).
  it('puts its one button in the poll’s header, beside its title, its two words in one cell', () => {
    const sent: Session[] = [];
    render(<Harness initial={base([poll('p1', { closed: true })])} userId="ben" sent={sent} cards={[CARD]} cardPolls />);
    const frame = pollOf(WORDS);
    const reveal = within(frame).getByRole('button', { name: `Show results of the poll “${WORDS}”` });
    const header = reveal.parentElement!;
    expect(header).toContainElement(within(frame).getByText('Poll'));
    expect(header).toContainElement(within(frame).getByText('Closed'));
    // Above the answers and the line that says the results are hidden.
    expect(reveal.compareDocumentPosition(answerGroup(WORDS)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(reveal.compareDocumentPosition(within(frame).getByText('Results hidden for now.')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const words = (button: HTMLElement) => {
      const show = within(button).getByText('Show results');
      const hide = within(button).getByText('Hide results');
      expect(show.parentElement).toBe(hide.parentElement);
      expect(show.parentElement!.className.split(/\s+/)).toContain('grid');
      for (const word of [show, hide]) expect(word.className.split(/\s+/)).toEqual(expect.arrayContaining(['col-start-1', 'row-start-1']));
      const said = (word: HTMLElement) => !word.className.split(/\s+/).includes('invisible') && word.getAttribute('aria-hidden') !== 'true';
      return { show: said(show), hide: said(hide) };
    };
    expect(words(reveal)).toEqual({ show: true, hide: false });
    fireEvent.click(reveal);
    expect(sent.at(-1)!.polls![0].revealed).toBe(true);
    const hide = within(pollOf(WORDS)).getByRole('button', { name: `Hide results of the poll “${WORDS}”` });
    expect(hide.parentElement).toContainElement(within(pollOf(WORDS)).getByText('Poll'));
    expect(words(hide)).toEqual({ show: false, hide: true });
  });

  it('offers to show the results to the facilitator', () => {
    const sent: Session[] = [];
    render(<Harness initial={base([poll('p1')])} userId="fac" facilitator sent={sent} cards={[CARD]} cardPolls />);
    fireEvent.click(within(pollOf(WORDS)).getByRole('button', { name: `Show results of the poll “${WORDS}”` }));
    expect(sent.at(-1)!.polls![0].revealed).toBe(true);
  });

  // A locked control stays in the tab order, `aria-disabled`, never
  // `disabled`: disabled, the radio or the button holding the keyboard
  // dropped it to the page when the poll was closed from the side panel or
  // the connection went (docs/agents/accessibility.md, "A button that waits
  // says why, and keeps its place").
  it('says a closed poll is closed, in words, and takes no answer there, its answers still in the tab order', () => {
    const sent = show([poll('p1', { closed: true, answers: { ana: 'yes' } })]);
    const frame = pollOf(WORDS);
    expect(within(frame).getByText('Closed')).toBeInTheDocument();
    const [yes, no] = within(frame).getAllByRole('radio');
    for (const radio of [yes, no]) {
      expect(radio).not.toBeDisabled();
      expect(radio).toHaveAttribute('aria-disabled', 'true');
      expect(rowOf(radio).className.split(/\s+/)).toContain('cursor-not-allowed');
    }
    fireEvent.click(no);
    fireEvent.click(within(rowOf(no)).getByText('No'));
    expect(sent).toHaveLength(0);
    expect(yes).toBeChecked();
    expect(no).not.toBeChecked();
  });

  it('takes no answer and shows no result while the session is not live, its controls still in the tab order', () => {
    const sent: Session[] = [];
    render(<Harness initial={base([poll('p1')])} userId="ben" live={false} sent={sent} cards={[CARD]} cardPolls />);
    const frame = pollOf(WORDS);
    for (const radio of within(frame).getAllByRole('radio')) {
      expect(radio).not.toBeDisabled();
      expect(radio).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(radio);
      expect(radio).not.toBeChecked();
    }
    const reveal = within(frame).getByRole('button', { name: `Show results of the poll “${WORDS}”` });
    expect(reveal).not.toBeDisabled();
    expect(reveal).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(reveal);
    expect(sent).toHaveLength(0);
    expect(within(frame).getByText('Results hidden for now.')).toBeInTheDocument();
    // Its look written whole, not as a variant: what is painted is measured.
    expect(reveal.className.split(/\s+/)).toEqual(expect.arrayContaining(['cursor-not-allowed', 'bg-slate-100', 'text-slate-600']));
    expect(effectivePair(within(reveal).getByText('Show results')).ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the keyboard where it was when the poll locks: on an answer once it is closed, on its button once offline', () => {
    let deliver: (session: Session) => void = () => undefined;
    const props = { userId: 'ben', cards: [CARD], cardPolls: true, onSession: (set: (session: Session) => void) => { deliver = set; } };
    const { rerender } = render(<Harness initial={base([poll('p1')])} {...props} />);
    const yes = within(pollOf(WORDS)).getByRole('radio', { name: 'Yes' });
    yes.focus();
    // Closed from the side panel, or by someone else.
    act(() => deliver(base([poll('p1', { closed: true })])));
    expect(yes).toHaveFocus();
    expect(yes).not.toBeDisabled();
    expect(yes).toHaveAttribute('aria-disabled', 'true');

    act(() => deliver(base([poll('p1')])));
    const reveal = within(pollOf(WORDS)).getByRole('button', { name: `Show results of the poll “${WORDS}”` });
    reveal.focus();
    rerender(<Harness initial={base([poll('p1')])} {...props} live={false} />);
    expect(reveal).toHaveFocus();
    expect(reveal).not.toBeDisabled();
    expect(reveal).toHaveAttribute('aria-disabled', 'true');
    // Back online, it acts again.
    rerender(<Harness initial={base([poll('p1')])} {...props} live />);
    expect(reveal).not.toHaveAttribute('aria-disabled');
  });

  it('takes an answer someone else gives, and the count, as the session brings them', () => {
    let deliver: (session: Session) => void = () => undefined;
    render(<Harness initial={base([poll('p1', { revealed: true })])} userId="ana" cards={[CARD]} cardPolls onSession={(set) => { deliver = set; }} />);
    expect(pollOf(WORDS)).toHaveTextContent('0 of 3 participants answered');
    act(() => deliver(base([poll('p1', { revealed: true, answers: { ben: 'yes' } })])));
    expect(pollOf(WORDS)).toHaveTextContent('1 of 3 participants answered');
    expect(within(pollOf(WORDS)).getByRole('radio', { name: 'Yes' })).toHaveAccessibleDescription('1 answer, 100%');
  });

  it('reads in French', () => {
    render(
      <LanguageProvider initialLanguage="fr">
        <Harness initial={base([poll('p1', { answers: { ben: 'yes', fac: 'yes', ana: 'no' } })])} userId="ben" cards={[CARD]} cardPolls />
      </LanguageProvider>
    );
    const group = within(cardOf()).getByRole('group', { name: `Votre réponse à «\u00a0${WORDS}\u00a0»` });
    const frame = group.closest<HTMLElement>('[data-poll-id]')!;
    expect(within(frame).getByText('Sondage')).toBeInTheDocument();
    expect(frame).toHaveTextContent('Résultats masqués pour l’instant.');
    expect(frame).toHaveTextContent('3 participants sur 3 ont répondu');
    const reveal = within(frame).getByRole('button', { name: `Afficher les résultats du sondage «\u00a0${WORDS}\u00a0»` });
    fireEvent.click(reveal);
    // The share in the French locale's own way (fr-CH writes no space before %).
    expect(within(frame).getByRole('radio', { name: 'Yes' })).toHaveAccessibleDescription(`2 réponses, ${formatPercent(2 / 3, 'fr-CH')}`);
    // Both words stay in the button, to keep its box: the one it says is the
    // one neither hidden from sight nor from a screen reader.
    const hide = within(frame).getByRole('button', { name: `Masquer les résultats du sondage «\u00a0${WORDS}\u00a0»` });
    const words = Array.from(hide.querySelectorAll('.grid > span'));
    expect(words.filter((word) => word.getAttribute('aria-hidden') !== 'true' && !word.classList.contains('invisible')).map((word) => word.textContent))
      .toEqual(['Masquer les résultats']);
    expect(words.filter((word) => word.getAttribute('aria-hidden') === 'true' && word.classList.contains('invisible')).map((word) => word.textContent))
      .toEqual(['Afficher les résultats']);
  });

  it('takes the keyboard: Tab reaches the button, in the poll’s header, then the answers, the arrows move between the answers', async () => {
    const user = userEvent.setup();
    const sent: Session[] = [];
    render(<Harness initial={base([poll('p1')])} userId="ben" sent={sent} cards={[CARD]} cardPolls />);
    const reveal = within(pollOf(WORDS)).getByRole('button', { name: `Show results of the poll “${WORDS}”` });
    const yes = within(pollOf(WORDS)).getByRole('radio', { name: 'Yes' });
    const no = within(pollOf(WORDS)).getByRole('radio', { name: 'No' });
    for (let step = 0; step < 10 && document.activeElement !== reveal; step += 1) await user.tab();
    expect(reveal).toHaveFocus();
    await user.tab();
    expect(yes).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(no).toHaveFocus();
    expect(no).toBeChecked();
    expect(sent.at(-1)!.polls![0].answers).toEqual({ ben: 'no' });
  });

  it('writes nothing for the keys of a closed poll’s answers: the answer stays checked', async () => {
    const user = userEvent.setup();
    const sent: Session[] = [];
    render(<Harness initial={base([poll('p1', { closed: true, answers: { ben: 'yes' } })])} userId="ben" sent={sent} cards={[CARD]} cardPolls />);
    const yes = within(pollOf(WORDS)).getByRole('radio', { name: 'Yes' });
    const no = within(pollOf(WORDS)).getByRole('radio', { name: 'No' });
    yes.focus();
    await user.keyboard('{ArrowDown}');
    await user.keyboard(' ');
    expect(sent).toHaveLength(0);
    expect(yes).toBeChecked();
    expect(no).not.toBeChecked();
    // The keyboard is still in the poll, never on the page.
    expect(pollOf(WORDS)).toContainElement(document.activeElement as HTMLElement);
  });

  it('keeps a tap, a press and a drag that start in it to itself: the board reads where they start', () => {
    show([poll('p1')]);
    const label = within(rowOf(within(pollOf(WORDS)).getByRole('radio', { name: 'Yes' }))).getByText('Yes');
    expect(inCardPolls(label)).toBe(true);
    expect(inCardPolls(within(pollOf(WORDS)).getByText('Poll'))).toBe(true);
    expect(inCardPolls(cardOf())).toBe(false);
    expect(inCardPolls(within(cardOf()).getByRole('button', { name: 'Card tools' }))).toBe(false);
    expect(inCardPolls(null)).toBe(false);
  });

  it('draws every text at 4.5:1 at least, the counts over their bar too', () => {
    render(<Harness initial={base([poll('p1', { question: 'Ship on Monday instead?', revealed: true, closed: true, answers: { ben: 'yes' } })])} userId="ben" cards={[CARD]} cardPolls />);
    const frame = within(cardOf()).getByRole('group', { name: 'Your answer to “Ship on Monday instead?”' }).closest<HTMLElement>('[data-poll-id]')!;
    const yes = within(frame).getByRole('radio', { name: 'Yes' });
    const count = within(rowOf(yes)).getByText('1 · 100%');
    const texts = [
      within(frame).getByText('Poll'),
      within(frame).getByText('Closed'),
      within(frame).getByText('Ship on Monday instead?'),
      within(rowOf(yes)).getByText('Yes'),
      count,
      within(frame).getByText('1 of 3 participants answered'),
      within(frame).getByRole('button', { name: /^Hide results/ })
    ];
    for (const text of texts) expect(effectivePair(text).ratio).toBeGreaterThanOrEqual(4.5);
    const bar = rowOf(yes).querySelector<HTMLElement>('[style]')!;
    const barColor = classColor(bar.className, 'bg')!;
    for (const text of [within(rowOf(yes)).getByText('Yes'), count]) {
      expect(tokenContrast(effectivePair(text).fg, barColor)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('the Polls section', () => {
  it('says a poll lives on a card while its card, or its group, is still there, never quoting the card', () => {
    render(
      <Harness
        initial={base([
          poll('p1', { question: 'On the card?', createdAt: 4 }),
          poll('p2', { question: 'On a card deleted since?', ticketId: 't-9', createdAt: 3 }),
          poll('p3', { question: 'Asked from the side panel?', ticketId: undefined, createdAt: 2 }),
          poll('p4', { question: 'On a group?', ticketId: undefined, groupId: 'g-1', createdAt: 1 })
        ])}
        userId="ana"
        cards={[CARD]}
      />
    );
    fireEvent.click(screen.getByTestId('session-agreements-button'));
    const tools = screen.getByRole('dialog', { name: 'Session tools' });
    fireEvent.click(within(tools).getByRole('tab', { name: /Polls$/ }));
    const chipOf = (question: string) => within(within(tools).getByRole('article', { name: question })).queryByText('On a card');
    expect(chipOf('On the card?')).toBeInTheDocument();
    expect(chipOf('On a group?')).toBeInTheDocument();
    expect(chipOf('On a card deleted since?')).toBeNull();
    expect(chipOf('Asked from the side panel?')).toBeNull();
    expect(within(tools).getByTestId('session-polls')).not.toHaveTextContent(/Deploys|weekend/);
  });

  it('says it in French', () => {
    render(
      <LanguageProvider initialLanguage="fr">
        <Harness initial={base([poll('p1', { question: 'Sur la carte ?' })])} userId="ana" cards={[CARD]} />
      </LanguageProvider>
    );
    fireEvent.click(screen.getByTestId('session-agreements-button'));
    const tools = screen.getByRole('dialog', { name: 'Outils de la session' });
    fireEvent.click(within(tools).getByRole('tab', { name: /Sondages$/ }));
    expect(within(within(tools).getByRole('article', { name: 'Sur la carte ?' })).getByText('Sur une carte')).toBeInTheDocument();
  });
});

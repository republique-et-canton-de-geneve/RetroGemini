import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import LanguageProvider from '../i18n/LanguageProvider';
import WelcomePhase from '../components/session/WelcomePhase';
import type { RetroSession, User } from '../types';
import { effectivePair } from './helpers/tailwindTheme';

/**
 * The Welcome step's opening question (docs/agents/mood.md): the facilitator
 * chooses it from six, each with five choices named in words; the sprint
 * question, today's, stays the default and still writes `happiness`. An answer
 * belongs to the question it was given to.
 */

const facilitator: User = { id: 'fac', name: 'Claire', color: 'bg-indigo-500', role: 'facilitator' };
const lucas: User = { id: 'p-1', name: 'Lucas', color: 'bg-emerald-500', role: 'participant' };

const makeSession = (overrides: Partial<RetroSession> = {}, settings: Partial<RetroSession['settings']> = {}): RetroSession => ({
  id: 's1',
  teamId: 'team-1',
  name: 'Retro',
  date: '2026-12-20',
  status: 'IN_PROGRESS',
  phase: 'WELCOME',
  participants: [facilitator, lucas],
  icebreakerQuestion: 'q',
  columns: [],
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: false,
    revealHappiness: false,
    revealRoti: false,
    timerSeconds: 300,
    timerRunning: false,
    timerInitial: 300,
    ...settings
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides
});

/**
 * Renders the step with an `updateSession` that applies each updater, as
 * Session.tsx does: on the last write, or on `writeOn` (the session as it
 * stands when the write is built), or on the session shown. `show` draws the
 * step again with what another screen changed.
 */
const renderWelcome = (
  session: RetroSession,
  user: User = facilitator,
  { french = false, writeOn }: { french?: boolean; writeOn?: RetroSession } = {}
) => {
  const writes: RetroSession[] = [];
  const updateSession = vi.fn((updater: (draft: RetroSession) => void) => {
    const draft = JSON.parse(JSON.stringify(writes.at(-1) ?? writeOn ?? session)) as RetroSession;
    updater(draft);
    writes.push(draft);
  });
  const ui = (current: RetroSession, viewer: User) => {
    const step = (
      <WelcomePhase
        session={current}
        currentUser={viewer}
        participantsCount={3}
        isFacilitator={viewer.role === 'facilitator'}
        updateSession={updateSession}
        onNext={vi.fn()}
      />
    );
    return french ? <LanguageProvider initialLanguage="fr">{step}</LanguageProvider> : step;
  };
  const view = render(ui(session, user));
  const show = (next: RetroSession, viewer: User = user) => view.rerender(ui(next, viewer));
  return { ...view, writes, updateSession, show };
};

const choices = () => within(screen.getByRole('group', { name: /How|Comment|Votre|Quelle|À quel/ })).getAllByRole('button');

describe('the Welcome step’s choices', () => {
  it('names every choice of the sprint question in words, its place on the scale after them', () => {
    renderWelcome(makeSession(), lucas);
    expect(screen.getByRole('heading', { name: 'Happiness Check' })).toBeInTheDocument();
    expect(choices().map((choice) => choice.getAttribute('aria-label'))).toEqual([
      'Stormy, 1 of 5',
      'Rainy, 2 of 5',
      'Cloudy, 3 of 5',
      'Sunny spells, 4 of 5',
      'Sunny, 5 of 5'
    ]);
    // The words are on screen too, and the e2e flow still finds the five by their class.
    for (const word of ['Stormy', 'Rainy', 'Cloudy', 'Sunny spells', 'Sunny']) expect(screen.getByText(word)).toBeInTheDocument();
    expect(document.querySelectorAll('button.text-6xl')).toHaveLength(5);
  });

  it('writes the happiness vote for the sprint question, exactly as before', () => {
    const { writes } = renderWelcome(makeSession({ happiness: { 'p-2': 3 } }), lucas);
    fireEvent.click(screen.getByRole('button', { name: 'Sunny spells, 4 of 5' }));
    expect(writes.at(-1)?.happiness).toEqual({ 'p-2': 3, 'p-1': 4 });
    expect(writes.at(-1)).not.toHaveProperty('moodAnswers');
  });

  it('asks the question the facilitator chose, with its own words, and writes the answer beside the others', () => {
    const { writes } = renderWelcome(makeSession({}, { moodQuestion: 'energy' }), lucas);
    expect(screen.getByRole('heading', { name: 'Energy Level' })).toBeInTheDocument();
    expect(screen.getByText('How is your energy level today?')).toBeInTheDocument();
    expect(choices().map((choice) => choice.getAttribute('aria-label'))).toEqual([
      'Exhausted, 1 of 5',
      'Low energy, 2 of 5',
      'Okay, 3 of 5',
      'Good energy, 4 of 5',
      'Full of energy, 5 of 5'
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Okay, 3 of 5' }));
    expect(writes.at(-1)?.moodAnswers).toEqual({ 'p-1': { energy: 3 } });
    expect(writes.at(-1)?.happiness).toEqual({});
  });

  it('counts and marks only the answers given to the question in force', () => {
    // Lucas answered the sprint question before the facilitator chose another
    // one (or from an older release, which only knows that question).
    renderWelcome(
      makeSession({ happiness: { 'p-1': 4 }, moodAnswers: { 'p-2': { energy: 2 }, 'p-1': { safety: 5 } } }, { moodQuestion: 'energy' }),
      lucas
    );
    expect(screen.getByText('1 / 3 voted')).toBeInTheDocument();
    for (const choice of choices()) expect(choice).toHaveAttribute('aria-pressed', 'false');
  });

  it('marks the participant’s own answer to the question in force as pressed', () => {
    renderWelcome(makeSession({ moodAnswers: { 'p-1': { energy: 2 } } }, { moodQuestion: 'energy' }), lucas);
    expect(screen.getByRole('button', { name: 'Low energy, 2 of 5' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Okay, 3 of 5' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('says the new question to a screen reader when the facilitator changes it', () => {
    renderWelcome(makeSession({}, { moodQuestion: 'workload' }), lucas);
    expect(screen.getByText('How sustainable was your workload this sprint?')).toHaveAttribute('aria-live', 'polite');
  });
});

describe('the facilitator’s choice of question', () => {
  it('is offered to the facilitator only, and only until the results are revealed', () => {
    const { unmount } = renderWelcome(makeSession(), lucas);
    expect(screen.queryByRole('button', { name: 'Change question' })).toBeNull();
    unmount();
    const revealed = renderWelcome(makeSession({}, { revealHappiness: true }));
    expect(screen.queryByRole('button', { name: 'Change question' })).toBeNull();
    revealed.unmount();
    renderWelcome(makeSession());
    expect(screen.getByRole('button', { name: 'Change question' })).toBeInTheDocument();
  });

  it('lists the six questions with their wording, and asks the one chosen', () => {
    const { writes } = renderWelcome(makeSession());
    fireEvent.click(screen.getByRole('button', { name: 'Change question' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose the opening question' });
    const options = within(dialog).getAllByRole('radio');
    expect(options.map((option) => option.getAttribute('value'))).toEqual(['sprint', 'energy', 'safety', 'collaboration', 'workload', 'confidence']);
    expect(within(dialog).getByRole('radio', { name: 'Happiness check' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'Psychological safety' })).toHaveAccessibleDescription(
      'How safe does it feel to speak up in this team?'
    );
    // Nobody has answered: nothing to warn about.
    expect(within(dialog).queryByText(/already answered/)).toBeNull();

    fireEvent.click(within(dialog).getByRole('radio', { name: 'Psychological safety' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ask this question' }));

    expect(writes.at(-1)?.settings.moodQuestion).toBe('safety');
    expect(writes.at(-1)?.settings.revealHappiness).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says how many have already answered before the question changes, and keeps their answers', () => {
    const session = makeSession({ happiness: { 'p-1': 4, 'p-2': 2, gone: 5 }, leftUsers: ['gone'] });
    const { writes } = renderWelcome(session);
    fireEvent.click(screen.getByRole('button', { name: 'Change question' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose the opening question' });
    expect(within(dialog).getByText(/^2 people have already answered\./)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('radio', { name: 'Energy level' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ask this question' }));

    expect(writes.at(-1)?.settings.moodQuestion).toBe('energy');
    expect(writes.at(-1)?.happiness).toEqual(session.happiness);
  });

  it('writes nothing when cancelled, or when the question chosen is the one already asked', () => {
    const { updateSession } = renderWelcome(makeSession({}, { moodQuestion: 'confidence' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change question' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Workload' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Change question' }));
    expect(screen.getByRole('radio', { name: 'Confidence' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Ask this question' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(updateSession).not.toHaveBeenCalled();
  });

  it('comes back to the sprint question as no setting at all', () => {
    const { writes } = renderWelcome(makeSession({}, { moodQuestion: 'energy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change question' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Happiness check' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ask this question' }));
    expect(writes.at(-1)?.settings).not.toHaveProperty('moodQuestion');
  });

  it('closes, writing nothing, when the results are revealed from another screen while it is open', () => {
    // The facilitator has the dialog open on the laptop, and reveals the
    // results from the phone: the results shown are the sprint question's.
    const { show, updateSession } = renderWelcome(makeSession({ happiness: { 'p-1': 4 } }));
    fireEvent.click(screen.getByRole('button', { name: 'Change question' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('radio', { name: 'Energy level' }));

    show(makeSession({ happiness: { 'p-1': 4 } }, { revealHappiness: true }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ask this question' })).toBeNull();
    expect(updateSession).not.toHaveBeenCalled();
    // The link that opened it went with the reveal: the focus lands on the
    // step's heading rather than on the page's body.
    expect(screen.getByRole('heading', { name: 'Happiness Check' })).toHaveFocus();
  });

  it('closes when the facilitator’s role goes while it is open, and does not come back with it', () => {
    const session = makeSession();
    const { show } = renderWelcome(session);
    fireEvent.click(screen.getByRole('button', { name: 'Change question' }));

    show(session, { ...facilitator, role: 'participant' });
    expect(screen.queryByRole('dialog')).toBeNull();

    show(session, facilitator);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Change question' })).toBeInTheDocument();
  });

  it('keeps the question the results were revealed on, when the reveal reaches the session as the choice is written', () => {
    const { writes } = renderWelcome(makeSession(), facilitator, {
      writeOn: makeSession({}, { revealHappiness: true })
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change question' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Energy level' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ask this question' }));

    expect(writes.at(-1)?.settings).not.toHaveProperty('moodQuestion');
    expect(writes.at(-1)?.settings.revealHappiness).toBe(true);
  });
});

describe('the revealed results', () => {
  it('give each choice’s count in words, for the question in force', () => {
    renderWelcome(
      makeSession({ happiness: { 'p-1': 5 }, moodAnswers: { 'p-1': { energy: 2 }, 'p-2': { energy: 2 }, fac: { energy: 5 } } }, {
        moodQuestion: 'energy',
        revealHappiness: true
      })
    );
    const results = screen.getByRole('list', { name: 'Answers by choice' });
    expect(within(results).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Exhausted: 0 answers'),
      expect.stringContaining('Low energy: 2 answers'),
      expect.stringContaining('Okay: 0 answers'),
      expect.stringContaining('Good energy: 0 answers'),
      expect.stringContaining('Full of energy: 1 answer')
    ]);
    expect(screen.getByText(/3 \/ 3 participants voted/)).toBeInTheDocument();
  });
});

describe('the Welcome step in French', () => {
  it('names the choices and the questions in French', () => {
    renderWelcome(makeSession(), lucas, { french: true });
    expect(screen.getByRole('heading', { name: "Météo de l'humeur" })).toBeInTheDocument();
    expect(choices().map((choice) => choice.getAttribute('aria-label'))).toEqual([
      'Orageux, 1 sur 5',
      'Pluvieux, 2 sur 5',
      'Nuageux, 3 sur 5',
      'Éclaircies, 4 sur 5',
      'Ensoleillé, 5 sur 5'
    ]);
  });

  it('offers the facilitator the questions in French', () => {
    renderWelcome(makeSession({ happiness: { 'p-1': 4 } }, { moodQuestion: 'collaboration' }), facilitator, { french: true });
    expect(screen.getByRole('heading', { name: "Collaboration d'équipe" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Changer de question' }));
    const dialog = screen.getByRole('dialog', { name: "Choisir la question d'ouverture" });
    expect(within(dialog).getByRole('radio', { name: "Collaboration d'équipe" })).toBeChecked();
    // Lucas answered another question: nobody has answered this one yet.
    expect(within(dialog).queryByText(/déjà répondu/)).toBeNull();
  });
});

/**
 * The new words, measured with the colour engine the axe gate uses
 * (helpers/tailwindTheme): an answer's words on its white tile and on the
 * chosen tile's tint, the results' words, the facilitator's link and the
 * dialog's lines.
 */
describe('the opening question’s words, measured', () => {
  const expectText = (element: Element, what: string) => {
    const pair = effectivePair(element);
    expect(pair.ratio, `${what}: ${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(4.5);
  };

  it('reads the answers, chosen or not, the facilitator’s link and the results', () => {
    const { unmount } = renderWelcome(makeSession({ moodAnswers: { fac: { energy: 2 } } }, { moodQuestion: 'energy' }));
    expectText(screen.getByText('Exhausted'), 'an answer’s words on a white tile');
    expectText(screen.getByText('Low energy'), 'the chosen answer’s words on its tint');
    expectText(screen.getByRole('button', { name: 'Change question' }), 'the facilitator’s link');
    unmount();
    renderWelcome(makeSession({ moodAnswers: { fac: { energy: 2 } } }, { moodQuestion: 'energy', revealHappiness: true }));
    for (const word of ['Exhausted', 'Low energy', 'Okay', 'Good energy', 'Full of energy']) {
      expectText(screen.getAllByText(word).at(-1) as Element, `the results’ "${word}"`);
    }
  });

  it('reads the dialog’s names, wordings and warning, on white and on the chosen tint', () => {
    renderWelcome(makeSession({ happiness: { 'p-1': 3 } }));
    fireEvent.click(screen.getByRole('button', { name: 'Change question' }));
    const dialog = screen.getByRole('dialog');
    expectText(within(dialog).getByText('Happiness check'), 'the chosen question’s name');
    expectText(within(dialog).getByText('How are you feeling about the last sprint?'), 'the chosen question’s wording');
    expectText(within(dialog).getByText('Workload'), 'a question’s name');
    expectText(within(dialog).getByText('How sustainable was your workload this sprint?'), 'a question’s wording');
    expectText(within(dialog).getByText(/already answered/), 'the warning');
  });
});


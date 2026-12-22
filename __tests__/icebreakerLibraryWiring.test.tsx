import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import IcebreakerPhase, { type IcebreakerSpeakerDraw } from '../components/session/IcebreakerPhase';
import LanguageProvider from '../i18n/LanguageProvider';
import { ICEBREAKER_QUESTIONS } from '../i18n/content/icebreakers';
import type { RetroSession, SpeakerDraw } from '../types';

/**
 * Where the content library sits in the Icebreaker (docs/agents/content-library.md):
 * "Random" draws from the category chosen beside it; the line that names who
 * answers next is under the title on every screen; the facilitator's draw
 * buttons sit with the switch to an open board, at the bottom of the card.
 * e2e/content-library.spec.ts measures in a browser that nothing moves.
 */

const session = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Retro',
  date: '2026-12-20',
  status: 'IN_PROGRESS',
  phase: 'ICEBREAKER',
  participants: [],
  icebreakerQuestion: ICEBREAKER_QUESTIONS.en[0],
  columns: [],
  templateLanguage: 'en',
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: true,
    revealHappiness: false,
    revealRoti: false,
    timerSeconds: 0,
    timerRunning: false,
    timerInitial: 0
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides
});

const drawWiring = (overrides: Partial<IcebreakerSpeakerDraw> = {}): IcebreakerSpeakerDraw => ({
  participants: [{ id: 'fac', name: 'Fatima' }, { id: 'bob', name: 'Bob' }],
  eligibleIds: ['fac', 'bob'],
  currentUserId: 'fac',
  onDraw: vi.fn(),
  onStartOver: vi.fn(),
  ...overrides
});

const renderIcebreaker = ({
  isFacilitator = true,
  speakerDraw,
  draw,
  onRandom = vi.fn(),
  onSwitchToOpenBoard,
}: {
  isFacilitator?: boolean;
  speakerDraw?: IcebreakerSpeakerDraw;
  draw?: SpeakerDraw;
  onRandom?: (category: unknown) => void;
  onSwitchToOpenBoard?: () => void;
} = {}) =>
  render(
    <LanguageProvider initialLanguage="en">
      <IcebreakerPhase
        session={session({ speakerDraw: draw })}
        isFacilitator={isFacilitator}
        localIcebreakerQuestion={null}
        onQuestionChange={vi.fn()}
        onRandom={onRandom}
        onStart={vi.fn()}
        onSwitchToOpenBoard={onSwitchToOpenBoard}
        speakerDraw={speakerDraw}
      />
    </LanguageProvider>
  );

describe('the Icebreaker with the content library', () => {
  it('hands "Random" the category chosen beside it, or none', () => {
    const onRandom = vi.fn();
    renderIcebreaker({ onRandom });
    const random = screen.getByRole('button', { name: /Random/ });
    fireEvent.click(random);
    expect(onRandom).toHaveBeenLastCalledWith(null);
    fireEvent.change(screen.getByRole('combobox', { name: 'Question category' }), { target: { value: 'remote' } });
    fireEvent.click(random);
    expect(onRandom).toHaveBeenLastCalledWith('remote');
  });

  it('puts the category beside "Random", in the row of the facilitator\'s buttons', () => {
    renderIcebreaker();
    const select = screen.getByRole('combobox', { name: 'Question category' });
    expect(select.parentElement).toBe(screen.getByRole('button', { name: /Random/ }).parentElement);
  });

  it('says who answers next right under the title, and the facilitator draws beside the switch to an open board', () => {
    renderIcebreaker({ speakerDraw: drawWiring(), draw: { currentId: 'bob', drawnIds: ['bob'], round: 1 }, onSwitchToOpenBoard: vi.fn() });
    const title = screen.getByRole('heading', { name: 'Icebreaker' });
    const status = screen.getByRole('status');
    expect(title.nextElementSibling).toBe(status.parentElement);
    expect(status).toHaveTextContent('Next to answer: Bob. 1 person left to draw.');
    const draw = screen.getByRole('button', { name: 'Draw a name' });
    const toBoard = screen.getByRole('button', { name: /open board/i });
    expect(draw.closest('div.flex-wrap')).toBe(toBoard.parentElement);
  });

  it('gives the facilitator the draw even where the retro cannot switch to an open board', () => {
    const speakerDraw = drawWiring();
    renderIcebreaker({ speakerDraw });
    fireEvent.click(screen.getByRole('button', { name: 'Draw a name' }));
    expect(speakerDraw.onDraw).toHaveBeenCalledTimes(1);
  });

  it('shows a participant who answers next, and no button to draw', () => {
    renderIcebreaker({
      isFacilitator: false,
      speakerDraw: drawWiring({ currentUserId: 'bob' }),
      draw: { currentId: 'fac', drawnIds: ['fac'], round: 1 },
    });
    expect(screen.getByRole('status')).toHaveTextContent(/^Next to answer: Fatima\.$/);
    expect(screen.queryByRole('button', { name: 'Draw a name' })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('draws no one where the draw is not wired, and keeps the title where it was', () => {
    renderIcebreaker();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Draw a name' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Icebreaker' })).toHaveClass('mb-6');
  });

  it('names nobody in an anonymous retro', () => {
    render(
      <LanguageProvider initialLanguage="en">
        <IcebreakerPhase
          session={session({ speakerDraw: { currentId: 'bob', drawnIds: ['bob'], round: 1 }, settings: { ...session().settings, isAnonymous: true } })}
          isFacilitator
          localIcebreakerQuestion={null}
          onQuestionChange={vi.fn()}
          onRandom={vi.fn()}
          onStart={vi.fn()}
          speakerDraw={drawWiring()}
        />
      </LanguageProvider>
    );
    expect(screen.getByRole('status')).toHaveTextContent('Someone has been drawn: their own screen tells them.');
    expect(document.body).not.toHaveTextContent('Bob');
  });
});

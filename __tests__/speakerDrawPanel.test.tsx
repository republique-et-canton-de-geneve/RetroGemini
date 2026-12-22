import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SpeakerDrawControls, SpeakerDrawStatus } from '../components/library/SpeakerDrawPanel';
import LanguageProvider from '../i18n/LanguageProvider';
import type { Language } from '../i18n/languages';
import type { SpeakerDraw } from '../types';
import { clearSpeakerDraw } from '../utils/speakerDraw';

/**
 * The Icebreaker's draw of who answers next (docs/agents/content-library.md),
 * its two parts together as the facilitator's card holds them (a participant's
 * holds only the line). The facilitator draws; everybody sees who was drawn,
 * said in a status line a screen reader announces. In an anonymous retro no screen names anyone: the
 * person drawn reads that it is their turn, everyone else that someone was
 * drawn, so the draw never ties a pseudonym of the participants panel to a
 * voice in the room.
 */

const PEOPLE = [
  { id: 'fac', name: 'Fatima' },
  { id: 'bob', name: 'Bob' },
  { id: 'cy', name: 'Cyrielle' },
];

interface Options {
  draw?: SpeakerDraw | undefined;
  isFacilitator?: boolean;
  isAnonymous?: boolean;
  currentUserId?: string;
  eligibleIds?: string[];
  isLive?: boolean;
  pageLanguage?: Language;
}

const renderPanel = ({
  draw,
  isFacilitator = true,
  isAnonymous = false,
  currentUserId = 'fac',
  eligibleIds = ['fac', 'bob', 'cy'],
  isLive = true,
  pageLanguage = 'en',
}: Options = {}) => {
  const onDraw = vi.fn();
  const onStartOver = vi.fn();
  render(
    <LanguageProvider initialLanguage={pageLanguage}>
      <SpeakerDrawStatus
        draw={draw}
        isFacilitator={isFacilitator}
        isAnonymous={isAnonymous}
        participants={PEOPLE}
        eligibleIds={eligibleIds}
        currentUserId={currentUserId}
      />
      {isFacilitator && (
        <SpeakerDrawControls draw={draw} eligibleIds={eligibleIds} isLive={isLive} onDraw={onDraw} onStartOver={onStartOver} />
      )}
    </LanguageProvider>
  );
  return { onDraw, onStartOver };
};

const drawn = (currentId: string, drawnIds: string[], round = 1): SpeakerDraw => ({ currentId, drawnIds, round });

describe('the facilitator’s draw', () => {
  it('offers the first draw and says what it does', () => {
    const { onDraw } = renderPanel();
    expect(screen.getByRole('status')).toHaveTextContent('Draws someone connected who has not had a turn yet.');
    expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Draw a name' }));
    expect(onDraw).toHaveBeenCalledTimes(1);
  });

  it('names who was drawn and how many are left, and offers the next draw and a fresh start', () => {
    const { onDraw, onStartOver } = renderPanel({ draw: drawn('bob', ['bob']) });
    expect(screen.getByRole('status')).toHaveTextContent('Next to answer: Bob. 2 people left to draw.');
    fireEvent.click(screen.getByRole('button', { name: 'Draw a name' }));
    expect(onDraw).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(onStartOver).toHaveBeenCalledTimes(1);
  });

  it('says when everyone has had a turn, and keeps its buttons where they are', () => {
    renderPanel({ draw: drawn('cy', ['bob', 'fac', 'cy']) });
    expect(screen.getByRole('status')).toHaveTextContent('Everyone has had a turn: the next draw starts a new round.');
    expect(screen.getByRole('button', { name: 'Draw a name' })).toBeEnabled();
  });

  it('holds the place of "Start over" before the first draw, so the draw button never moves under the finger', () => {
    renderPanel();
    // Not offered (it would clear nothing), but its space is kept.
    const placeholder = screen.getByText('Start over', { selector: 'button' });
    expect(placeholder).toHaveClass('invisible');
  });

  it('cannot draw while offline, nor from nobody', () => {
    renderPanel({ isLive: false });
    expect(screen.getByRole('button', { name: 'Draw a name' })).toBeDisabled();
    cleanup();
    renderPanel({ eligibleIds: [] });
    expect(screen.getByRole('button', { name: 'Draw a name' })).toBeDisabled();
  });

  it('sizes its status on a phone with copies nobody sees or hears, of every line it can say', () => {
    renderPanel({ draw: drawn('bob', ['bob']) });
    const copies = screen.getByRole('status').parentElement!.querySelector('[aria-hidden="true"]');
    if (!copies) throw new Error('no sizing copies beside the status');
    // Drawn below sm only, where the card is centred and grows with what it holds.
    expect(copies).toHaveClass('hidden', 'max-sm:grid', 'invisible');
    const lines = [...copies.children].map(copy => copy.textContent);
    expect(lines).toContain('Draws someone connected who has not had a turn yet.');
    expect(lines).toContain('Next to answer: Cyrielle. 1 person left to draw.');
    expect(lines).toContain('Your turn to answer! Everyone has had a turn: the next draw starts a new round.');
  });

  it('marks the drawing icon as decoration', () => {
    renderPanel();
    const icon = screen.getByRole('button', { name: 'Draw a name' }).querySelector('.material-symbols-outlined');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
  });
});

/**
 * The facilitator's buttons over a draw that "Start over" really clears, as
 * Session.tsx writes it, so the button hides in the same render; and a control
 * after them, as the switch to an open board is in the Icebreaker.
 */
const StartOverHarness: React.FC<{ initial: SpeakerDraw; eligibleIds?: string[] }> = ({ initial, eligibleIds = ['fac', 'bob', 'cy'] }) => {
  const [draw, setDraw] = React.useState<SpeakerDraw>(initial);
  return (
    <LanguageProvider initialLanguage="en">
      <SpeakerDrawControls
        draw={draw}
        eligibleIds={eligibleIds}
        isLive
        onDraw={() => {}}
        onStartOver={() => setDraw(previous => clearSpeakerDraw(previous))}
      />
      <button type="button">Next control</button>
    </LanguageProvider>
  );
};

// "Start over" hides once it has cleared the name: the focus it held must not
// fall to the page with it (WCAG 2.4.3, docs/agents/accessibility.md).
describe('starting over from the keyboard', () => {
  it('hands the focus to "Draw a name" as "Start over" goes', () => {
    render(<StartOverHarness initial={drawn('bob', ['bob'])} />);
    const startOver = screen.getByRole('button', { name: 'Start over' });
    startOver.focus();
    fireEvent.click(startOver);
    expect(screen.getByText('Start over', { selector: 'button' })).toHaveClass('invisible');
    expect(screen.getByRole('button', { name: 'Draw a name' })).toHaveFocus();
  });

  it('hands it to the next control when nobody can be drawn', () => {
    render(<StartOverHarness initial={drawn('bob', ['bob'])} eligibleIds={[]} />);
    const startOver = screen.getByRole('button', { name: 'Start over' });
    startOver.focus();
    fireEvent.click(startOver);
    expect(screen.getByRole('button', { name: 'Next control' })).toHaveFocus();
  });

  it('leaves the focus where it was when "Start over" did not hold it (a tap in Safari)', () => {
    render(<StartOverHarness initial={drawn('bob', ['bob'])} />);
    const elsewhere = screen.getByRole('button', { name: 'Next control' });
    elsewhere.focus();
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(elsewhere).toHaveFocus();
  });
});

describe('what everyone else sees', () => {
  it('shows a participant who was drawn, and nothing to press', () => {
    renderPanel({ draw: drawn('cy', ['cy']), isFacilitator: false, currentUserId: 'bob' });
    expect(screen.getByRole('status')).toHaveTextContent(/^Next to answer: Cyrielle\.$/);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    // How many are left is the facilitator's business.
    expect(screen.getByRole('status')).not.toHaveTextContent('left to draw');
  });

  it('tells the person drawn that it is their turn', () => {
    renderPanel({ draw: drawn('bob', ['bob']), isFacilitator: false, currentUserId: 'bob' });
    expect(screen.getByRole('status')).toHaveTextContent('Your turn to answer!');
  });

  it('keeps an empty status line ready before anyone is drawn, so the first name is announced', () => {
    renderPanel({ isFacilitator: false, currentUserId: 'bob' });
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});

describe('an anonymous retro', () => {
  it('names nobody, to the facilitator or to anyone else', () => {
    renderPanel({ draw: drawn('bob', ['bob']), isAnonymous: true });
    expect(screen.getByRole('status')).toHaveTextContent('Someone has been drawn: their own screen tells them.');
    for (const person of PEOPLE) expect(document.body).not.toHaveTextContent(person.name);
  });

  it('still tells the person drawn, on their own screen only', () => {
    renderPanel({ draw: drawn('bob', ['bob']), isAnonymous: true, isFacilitator: false, currentUserId: 'bob' });
    expect(screen.getByRole('status')).toHaveTextContent('Your turn to answer!');
    renderPanel({ draw: drawn('bob', ['bob']), isAnonymous: true, isFacilitator: false, currentUserId: 'cy' });
    expect(screen.getAllByRole('status')[1]).toHaveTextContent('Someone has been drawn');
  });
});

describe('in French', () => {
  it('speaks French, with its typography', () => {
    renderPanel({ draw: drawn('bob', ['bob']), isFacilitator: false, currentUserId: 'bob', pageLanguage: 'fr' });
    // textContent, not toHaveTextContent: that one folds the narrow no-break space into a space.
    expect(screen.getByRole('status').textContent).toContain('À vous de répondre\u202f!');
  });

  it('names the person drawn in a French sentence', () => {
    renderPanel({ draw: drawn('cy', ['cy']), pageLanguage: 'fr' });
    expect(screen.getByRole('status')).toHaveTextContent('À Cyrielle de répondre');
    expect(screen.getByRole('status')).toHaveTextContent('Encore 2 personnes à tirer au sort.');
    expect(screen.getByRole('button', { name: 'Tirer un nom au sort' })).toBeEnabled();
  });
});

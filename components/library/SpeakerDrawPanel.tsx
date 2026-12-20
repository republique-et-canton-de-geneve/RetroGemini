import React, { useRef } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { readSpeakerDraw, remainingSpeakers } from '../../utils/speakerDraw';
import { nextFocusableAfter } from '../common/seenOnce';

/**
 * Who answers the icebreaker next (docs/agents/content-library.md), in two
 * parts the Icebreaker places apart: the line that says who was drawn, under
 * its title on every screen, and the facilitator's buttons, with its other
 * secondary buttons at the bottom of the card. The facilitator draws a name at
 * random among the people connected who have not had a turn in this round.
 *
 * The line is a status that is always there, so a screen reader announces each
 * new name; its content is keyed on the turn, so a name drawn again is
 * announced again. How many are left is the facilitator's to know.
 *
 * An anonymous retro names nobody, to the facilitator either: the person drawn
 * reads that it is their turn, everyone else that someone was drawn. The
 * participants panel shows pseudonyms beside what each one has done; a name
 * spoken in the room after "Participant 3" was drawn would tie the two.
 *
 * Nothing moves under the finger: the buttons keep one label and one place
 * ("Start over" holds its place, unseen, before the first draw), the line keeps
 * one height on a phone (below), and no motion follows a draw. "Start over"
 * hides once it has cleared the name: the focus it held goes to "Draw a name"
 * (or, when nobody can be drawn, to the next control), never to the page.
 */

interface StatusProps {
  /** `session.speakerDraw` as stored: read through `readSpeakerDraw`, whatever it holds. */
  draw: unknown;
  isFacilitator: boolean;
  isAnonymous: boolean;
  /** Who is listed in the session, for the name of the person drawn. */
  participants: ReadonlyArray<{ id: string; name: string }>;
  /** Who the next draw picks from: connected, and not marked as having left. */
  eligibleIds: readonly string[];
  currentUserId: string;
}

interface ControlsProps {
  draw: unknown;
  eligibleIds: readonly string[];
  isLive: boolean;
  onDraw: () => void;
  onStartOver: () => void;
}

// The Icebreaker's buttons, on its dark card, as tall as the switch to an open
// board beside them: "Random"'s look, and the switch's quieter outlined one.
const DRAW_BUTTON =
  'text-indigo-200 hover:text-white text-sm font-semibold flex items-center px-4 py-2 bg-slate-700 rounded-lg hover:bg-slate-600 transition disabled:opacity-50 disabled:cursor-not-allowed';
const QUIET_BUTTON =
  'text-indigo-200 hover:text-white text-sm font-semibold px-3 py-2 rounded-lg border border-slate-600 hover:bg-slate-700 transition disabled:opacity-50 disabled:cursor-not-allowed';

export const SpeakerDrawStatus: React.FC<StatusProps> = ({
  draw,
  isFacilitator,
  isAnonymous,
  participants,
  eligibleIds,
  currentUserId,
}) => {
  const { t, tp, tRich } = useTranslation();
  const state = readSpeakerDraw(draw);
  const current = state?.currentId ?? null;

  const you = <span className="font-semibold text-white">{t('library.draw.you')}</span>;
  const named = (name: string) => tRich('library.draw.current', { name: <strong className="font-semibold text-white">{name}</strong> });
  const someone = t('library.draw.someone');

  let who: React.ReactNode = null;
  if (current === currentUserId) {
    who = you;
  } else if (current) {
    const name = isAnonymous ? undefined : participants.find(person => person.id === current)?.name;
    who = name ? named(name) : someone;
  }

  const hint = t('library.draw.hint');
  const everyone = t('library.draw.everyone');
  const remaining = remainingSpeakers(state, eligibleIds).length;
  const progress = !isFacilitator
    ? ''
    : !current
      ? hint
      : remaining === 0
        ? everyone
        : tp('library.draw.left', remaining);
  const line = (whoPart: React.ReactNode, progressPart: string) => (
    <>
      {whoPart}
      {whoPart && progressPart && ' '}
      {progressPart}
    </>
  );

  // A new key per turn: the line is replaced, not edited, and announced again.
  const turn = state ? `${state.round}:${state.drawnIds.length}:${current ?? ''}` : 'none';

  // Below `sm` the card is as tall as what it holds, and centred while there
  // is room: a line shorter after a draw moved the card, and "Draw a name"
  // with it, half a line under the finger (e2e/content-library.spec.ts).
  // On the facilitator's screen, copies of every line it can say, never seen
  // nor read, share its grid cell, and the tallest gives the cell its height,
  // as the copies of the questions size the question field.
  const sizes = isFacilitator
    ? [
        line(null, hint),
        ...[you, someone, ...(isAnonymous ? [] : participants.map(person => named(person.name)))].flatMap(whoPart => [
          line(whoPart, tp('library.draw.left', 1)),
          line(whoPart, tp('library.draw.left', Math.max(2, participants.length))),
          line(whoPart, everyone),
        ]),
      ]
    : [];

  return (
    <div className="shrink-0 mb-3 grid">
      <p role="status" className="col-start-1 row-start-1 min-h-6 text-base text-slate-200">
        <span key={turn}>{line(who, progress)}</span>
      </p>
      {sizes.length > 0 && (
        <div aria-hidden="true" className="hidden max-sm:grid col-start-1 row-start-1 invisible">
          {sizes.map((size, index) => (
            <p key={index} className="col-start-1 row-start-1 text-base">{size}</p>
          ))}
        </div>
      )}
    </div>
  );
};

export const SpeakerDrawControls: React.FC<ControlsProps> = ({ draw, eligibleIds, isLive, onDraw, onStartOver }) => {
  const { t } = useTranslation();
  const groupRef = useRef<HTMLDivElement>(null);
  const drawRef = useRef<HTMLButtonElement>(null);
  const current = readSpeakerDraw(draw)?.currentId ?? null;

  // "Start over" is hidden and disabled by the render its own write causes,
  // which would drop the focus it holds to the page (WCAG 2.4.3,
  // *Accessibility*): the focus goes to "Draw a name" first, or to the next
  // control when nobody can be drawn. Only when it held the focus: a tap in
  // Safari focuses nothing, and the focus stays where it was.
  const startOver = (event: React.MouseEvent<HTMLButtonElement>) => {
    const heldFocus = document.activeElement === event.currentTarget;
    onStartOver();
    if (!heldFocus) return;
    const drawButton = drawRef.current;
    const next = drawButton && !drawButton.disabled ? drawButton : groupRef.current && nextFocusableAfter(groupRef.current);
    next?.focus();
  };

  return (
    // One group, so the pair wraps together.
    <div ref={groupRef} className="flex items-center gap-2">
      <button ref={drawRef} type="button" onClick={onDraw} disabled={!isLive || eligibleIds.length === 0} className={DRAW_BUTTON}>
        <span className="material-symbols-outlined mr-2" aria-hidden="true">casino</span>
        {t('library.draw.draw')}
      </button>
      {/* Before the first draw it would clear nothing: unseen, out of reach, but in its place. */}
      <button
        type="button"
        onClick={startOver}
        disabled={!isLive || !current}
        aria-hidden={current ? undefined : true}
        className={`${QUIET_BUTTON}${current ? '' : ' invisible'}`}
      >
        {t('library.draw.startOver')}
      </button>
    </div>
  );
};

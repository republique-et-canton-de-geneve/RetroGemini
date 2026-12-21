import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { User } from '../../types';
import { participantColorClass } from '../../utils/participantColors';

/**
 * How far a proposal's vote has come ("1/2 voted"), and who voted, as every
 * proposal row of both session types and the ROTI follow-ups draws it
 * (ProposalActionRow.tsx; docs/agents/session-shared.md, "One proposal row").
 *
 *  - The list of who voted and who has not is a toggletip, as the AI check's
 *    reason is (ProposalCheck.tsx): a press, Enter or Space opens it and keeps
 *    it open, Escape or a press elsewhere closes it, and the button says
 *    whether it is open. Fixed to the window, it also closes when the page
 *    moves under it or the focus moves past it (see the effect below). A
 *    mouse hover still previews it, with a short grace period so the pointer
 *    can reach a long list and scroll it; a click while it previews keeps it
 *    open, so the tap of a phone (a hover, then a click) opens it for good
 *    rather than for the length of the hover.
 *  - In an anonymous session there is no list: the count only. Names beside
 *    the vote counts said whose vote was whose (two voters, one vote against),
 *    and a list of pseudonyms would have linked one person's votes together.
 */

type Surface = 'light' | 'dark';
type Shown = 'closed' | 'preview' | 'open';
type Placement = { top?: number; bottom?: number; right: number; openUp: boolean };

interface Props {
  proposalVotes: Record<string, 'up' | 'down' | 'neutral'>;
  participants: User[];
  showVoteTypes: boolean;
  surface?: Surface;
  /** Participants marked as having left the session — no longer expected to vote */
  leftUserIds?: string[];
  /** An anonymous session: the count, and no list of who voted. */
  anonymous: boolean;
}

const HIDE_DELAY_MS = 220;

const ProposalVoterList: React.FC<Props> = ({
  proposalVotes,
  participants,
  showVoteTypes,
  surface = 'light',
  leftUserIds,
  anonymous
}) => {
  const { t, tp } = useTranslation();
  const [shown, setShown] = useState<Shown>('closed');
  // Rendered with position:fixed so the popup escapes the scroll container and
  // is never clipped by the phase header. Flips below the badge when the row
  // sits too close to the top of the viewport for the popup to fit above.
  const [pos, setPos] = useState<Placement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listId = useId();
  const isShown = shown !== 'closed';

  const cancelHide = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  useEffect(() => () => cancelHide(), []);

  // Escape closes the list, and gives the focus back to its button only from
  // inside it; a press anywhere else closes it (ProposalCheck.tsx does the same).
  // Fixed to the window, the list does not move with its count: it also closes
  // when anything but itself scrolls, when the window changes size, and when
  // the focus moves on past it, so it never floats over other rows nor hides
  // the control the keyboard reached.
  useEffect(() => {
    if (!isShown) return undefined;
    const close = () => {
      cancelHide();
      setShown('closed');
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const inside = !!wrapperRef.current?.contains(document.activeElement);
      close();
      if (inside) buttonRef.current?.focus();
    };
    const onOutside = (event: Event) => {
      if (event.target instanceof Node && wrapperRef.current?.contains(event.target)) return;
      close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside, { passive: true });
    document.addEventListener('focusin', onOutside);
    // A scroll does not bubble: caught on its way down, from any scroller.
    document.addEventListener('scroll', onOutside, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('focusin', onOutside);
      document.removeEventListener('scroll', onOutside, true);
      window.removeEventListener('resize', close);
    };
  }, [isShown]);

  // The same place is kept as the same state, so placing it again after every
  // render (below) draws nothing new while the row stays where it was.
  const place = () => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return;
    const openUp = rect.top > 320;
    const next: Placement = {
      openUp,
      right: Math.max(8, window.innerWidth - rect.right),
      ...(openUp ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 })
    };
    setPos((current) => (
      current && current.openUp === next.openUp && current.right === next.right
        && current.top === next.top && current.bottom === next.bottom ? current : next
    ));
  };

  // A live update can move the row while the list is open (a proposal made
  // above it, a vote that rewraps a line): the list follows its count.
  useLayoutEffect(() => {
    if (isShown) place();
  });

  const preview = () => {
    cancelHide();
    if (shown !== 'closed') return;
    place();
    setShown('preview');
  };

  // Only a preview goes with the pointer: a list opened by a press stays.
  const scheduleHide = () => {
    if (shown !== 'preview') return;
    cancelHide();
    hideTimerRef.current = setTimeout(() => setShown((current) => (current === 'preview' ? 'closed' : current)), HIDE_DELAY_MS);
  };

  const toggle = () => {
    cancelHide();
    if (shown === 'open') {
      setShown('closed');
      return;
    }
    if (shown === 'closed') place();
    setShown('open');
  };

  const voters = Object.keys(proposalVotes);
  const leftSet = new Set(leftUserIds ?? []);
  // The facilitator is not expected to vote, and neither is anyone marked as
  // having left the session: progress only tracks the remaining participants.
  // A departed participant's already-cast vote still shows in the voted list.
  const expectedVoters = participants.filter(
    (participant) => participant.role !== 'facilitator' && !leftSet.has(participant.id)
  );
  const votedParticipants = participants.filter((participant) => voters.includes(participant.id));
  const notVotedParticipants = expectedVoters.filter((participant) => !voters.includes(participant.id));
  const votedExpectedCount = expectedVoters.length - notVotedParticipants.length;
  const allVoted = expectedVoters.length > 0 && notVotedParticipants.length === 0;
  const hasFacilitator = participants.some((participant) => participant.role === 'facilitator');
  const pendingBadgeClass = surface === 'dark'
    ? 'text-slate-200 bg-slate-900 border border-slate-700'
    : 'text-slate-700 bg-slate-100 border border-slate-200';
  const completeBadgeClass = surface === 'dark'
    ? 'text-emerald-300 bg-emerald-900/40 border border-emerald-600/60'
    : 'text-emerald-800 bg-emerald-50 border border-emerald-300';
  const badgeClass = `flex items-center text-xs font-semibold tabular-nums px-2.5 py-1 rounded-full whitespace-nowrap ${allVoted ? completeBadgeClass : pendingBadgeClass}`;
  const progress = expectedVoters.length > 0
    ? t('phases.proposal.votedRatio', { voted: votedExpectedCount, total: expectedVoters.length })
    : tp('phases.proposal.votedCount', votedParticipants.length);
  const badgeContent = (
    <>
      <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">{allVoted ? 'task_alt' : 'group'}</span>
      {progress}
    </>
  );
  const progressData = { 'data-testid': 'proposal-vote-progress', 'data-vote-progress': allVoted ? 'complete' : 'pending' };

  if (anonymous) {
    return (
      <div>
        <span className={badgeClass} {...progressData}>{badgeContent}</span>
      </div>
    );
  }

  return (
    <div className="relative" ref={wrapperRef} onMouseEnter={preview} onMouseLeave={scheduleHide}>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-expanded={isShown}
        aria-controls={isShown ? listId : undefined}
        // The visible count first (WCAG 2.5.3), then what the button does.
        aria-label={t('phases.proposal.showVoters', { progress })}
        className={`${badgeClass} cursor-pointer transition`}
        {...progressData}
      >
        {badgeContent}
      </button>
      {isShown && (
        <div
          id={listId}
          className="fixed w-60 bg-white border border-slate-200 rounded-xl shadow-lg z-50"
          style={{ top: pos?.top, bottom: pos?.bottom, right: pos?.right ?? 8 }}
          onMouseEnter={cancelHide}
          onMouseLeave={scheduleHide}
        >
          {/* Invisible bridge over the 8px gap so moving from the badge to the
              popup never crosses a dead zone that would dismiss the tooltip. */}
          <div
            className="absolute left-0 right-0 h-3"
            style={pos?.openUp !== false ? { bottom: '-12px' } : { top: '-12px' }}
            aria-hidden="true"
          />
          {/* Focusable: a long list scrolls, and the keyboard scrolls only
              what it can reach (WCAG 2.1.1). Its scroll stays its own
              (overscroll-contain): one run on into the page would close it. */}
          <div
            role="group"
            aria-label={t('phases.proposal.votersLabel')}
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling list the keyboard must be able to scroll
            tabIndex={0}
            className="p-3 text-xs max-h-72 overflow-y-auto overscroll-contain rounded-xl"
          >
            {/* "Not voted" comes first: the names that still need chasing are the
                actionable ones, so they sit at the top and need no scrolling. */}
            <div className="mb-2">
              <div className="font-semibold text-amber-800 mb-1 flex items-center">
                <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">pending</span>
                {t('phases.proposal.notVoted', { count: notVotedParticipants.length })}
              </div>
              {notVotedParticipants.length > 0 ? (
                <ul className="ml-4 text-slate-600 space-y-1">
                  {notVotedParticipants.map((participant) => (
                    <li key={participant.id} className="flex items-center">
                      <span className={`w-2.5 h-2.5 rounded-full ${participantColorClass(participant.color)} mr-2 shrink-0`}></span>
                      <span className="truncate">{participant.name}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="ml-4 text-slate-500 italic">{t('phases.proposal.everyoneVoted')}</div>
              )}
            </div>
            <div>
              <div className="font-semibold text-emerald-700 mb-1 flex items-center">
                <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">check_circle</span>
                {t('phases.proposal.voted', { count: votedParticipants.length })}
              </div>
              {votedParticipants.length > 0 ? (
                <ul className="ml-4 text-slate-600 space-y-1">
                  {votedParticipants.map((participant) => (
                    <li key={participant.id} className="flex items-center">
                      <span className={`w-2.5 h-2.5 rounded-full ${participantColorClass(participant.color)} mr-2 shrink-0`}></span>
                      <span className="truncate">{participant.name}</span>
                      {participant.role === 'facilitator' && (
                        <span className="ml-1 text-[10px] text-slate-500 italic shrink-0">{t('phases.proposal.facilitatorTag')}</span>
                      )}
                      {leftSet.has(participant.id) && (
                        <span className="ml-1 text-[10px] text-slate-500 italic shrink-0">{t('phases.proposal.leftTag')}</span>
                      )}
                      {/* The list is read now that the keyboard reaches it:
                          each vote is said in words, its icon hidden (an icon
                          read aloud says its name, "thumb_down"). */}
                      {showVoteTypes ? (
                        <span className="ml-auto shrink-0">
                          {proposalVotes[participant.id] === 'up' && (
                            <>
                              <span className="material-symbols-outlined text-emerald-700 text-base" aria-hidden="true">thumb_up</span>
                              <span className="sr-only">{t('phases.proposal.voterFor')}</span>
                            </>
                          )}
                          {proposalVotes[participant.id] === 'down' && (
                            <>
                              <span className="material-symbols-outlined text-rose-600 text-base" aria-hidden="true">thumb_down</span>
                              <span className="sr-only">{t('phases.proposal.voterAgainst')}</span>
                            </>
                          )}
                          {proposalVotes[participant.id] === 'neutral' && (
                            <>
                              <span className="material-symbols-outlined text-slate-500 text-base" aria-hidden="true">remove</span>
                              <span className="sr-only">{t('phases.proposal.voterNeutral')}</span>
                            </>
                          )}
                        </span>
                      ) : (
                        <span className="ml-auto material-symbols-outlined text-emerald-600 text-base shrink-0" aria-hidden="true">how_to_reg</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="ml-4 text-slate-500 italic">{t('phases.proposal.noOneYet')}</div>
              )}
            </div>
            {hasFacilitator && (
              <div className="mt-2 pt-2 border-t border-slate-100 text-[10px] text-slate-500 italic">
                {t('phases.proposal.facilitatorNotCounted')}
              </div>
            )}
          </div>
          {pos?.openUp !== false ? (
            <div className="absolute bottom-0 right-4 translate-y-full w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[6px] border-t-slate-200"></div>
          ) : (
            <div className="absolute top-0 right-4 -translate-y-full w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-b-[6px] border-b-slate-200"></div>
          )}
        </div>
      )}
    </div>
  );
};

export default ProposalVoterList;

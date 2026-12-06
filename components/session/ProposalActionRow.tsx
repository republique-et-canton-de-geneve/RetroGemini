import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { ActionItem, User } from '../../types';
import ProposalNumber from './ProposalNumber';
import { participantColorClass } from '../../utils/participantColors';
import { PRESS_KEY_ATTRIBUTE } from './doubleGestureGuard';

/**
 * A colour of the look at `alpha` of its strength, over whatever lies behind.
 * The variable is named whole by the caller: Tailwind emits a theme variable
 * only where the sources name it, and a name built from parts is not found.
 */
const wash = (variable: string, alpha: number): string =>
  `color-mix(in srgb, var(${variable}) ${(alpha * 100).toFixed(1)}%, transparent)`;

const getProposalRowStyle = (upVotes: number, neutralVotes: number, downVotes: number): React.CSSProperties => {
  const total = upVotes + neutralVotes + downVotes;
  if (total === 0) return {};

  const upPct = upVotes / total;
  const neutralPct = neutralVotes / total;
  const downPct = downVotes / total;
  const upEnd = upPct * 100;
  const neutralEnd = upEnd + neutralPct * 100;
  const up = wash('--color-emerald-500', 0.08 + upPct * 0.14);
  const neutral = wash('--color-slate-400', 0.08 + neutralPct * 0.12);
  const down = wash('--color-red-500', 0.07 + downPct * 0.13);

  return {
    // Soft bands (the 45.0 look keeps colour for content, and calm): every
    // text of the row sits on a pale wash of green, grey or red, mixed from
    // the look's tokens so a retune moves them with the chips around them.
    // An image over the row's own fill (white on a light surface, none on a
    // dark one): the `background` shorthand set the colour too, to
    // transparent, and a row holding votes lost its white.
    backgroundImage: `linear-gradient(to right, ${up} 0%, ${up} ${upEnd}%, ${neutral} ${upEnd}%, ${neutral} ${neutralEnd}%, ${down} ${neutralEnd}%, ${down} 100%)`
  };
};

const VoteStatusTooltip: React.FC<{
  proposalVotes: Record<string, 'up' | 'down' | 'neutral'>;
  participants: User[];
  showVoteTypes: boolean;
  surface?: 'light' | 'dark';
  /** Participants marked as having left the retro — no longer expected to vote */
  leftUserIds?: string[];
}> = ({ proposalVotes, participants, showVoteTypes, surface = 'light', leftUserIds }) => {
  const { t, tp } = useTranslation();
  const [visible, setVisible] = useState(false);
  // Rendered with position:fixed so the popup escapes the scroll container and
  // is never clipped by the phase header. Flips below the badge when the row
  // sits too close to the top of the viewport for the popup to fit above.
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number; openUp: boolean } | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  // Short grace period before hiding so the pointer can travel across the small
  // gap from the badge onto the popup (and scroll a long voter list) without it
  // vanishing. Re-entering either the badge or the popup cancels the pending hide.
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelHide = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const scheduleHide = () => {
    cancelHide();
    hideTimerRef.current = setTimeout(() => setVisible(false), 220);
  };

  useEffect(() => () => cancelHide(), []);

  const showTooltip = () => {
    cancelHide();
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (rect) {
      const openUp = rect.top > 320;
      setPos({
        openUp,
        right: Math.max(8, window.innerWidth - rect.right),
        ...(openUp ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 })
      });
    }
    setVisible(true);
  };

  const voters = Object.keys(proposalVotes);
  const leftSet = new Set(leftUserIds ?? []);
  // The facilitator is not expected to vote, and neither is anyone marked as
  // having left the retro: progress only tracks the remaining participants.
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
  const totalBadgeClass = `flex items-center text-xs font-semibold tabular-nums px-2.5 py-1 rounded-full cursor-help whitespace-nowrap ${allVoted ? completeBadgeClass : pendingBadgeClass}`;

  return (
    <div className="relative" ref={wrapperRef} onMouseEnter={showTooltip} onMouseLeave={scheduleHide}>
      <div className={totalBadgeClass} data-testid="proposal-vote-progress" data-vote-progress={allVoted ? 'complete' : 'pending'}>
        <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">{allVoted ? 'task_alt' : 'group'}</span>
        {expectedVoters.length > 0
          ? t('phases.proposal.votedRatio', { voted: votedExpectedCount, total: expectedVoters.length })
          : tp('phases.proposal.votedCount', votedParticipants.length)}
      </div>
      {visible && (
        <div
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
          <div className="p-3 text-xs max-h-72 overflow-y-auto">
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
                      {showVoteTypes ? (
                        <span className="ml-auto shrink-0">
                          {proposalVotes[participant.id] === 'up' && (
                            <span className="material-symbols-outlined text-emerald-700 text-base">thumb_up</span>
                          )}
                          {proposalVotes[participant.id] === 'down' && (
                            <span className="material-symbols-outlined text-rose-600 text-base">thumb_down</span>
                          )}
                          {proposalVotes[participant.id] === 'neutral' && (
                            <span className="material-symbols-outlined text-slate-500 text-base">remove</span>
                          )}
                        </span>
                      ) : (
                        <span className="ml-auto material-symbols-outlined text-emerald-600 text-base shrink-0">how_to_reg</span>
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

interface Props {
  proposal: ActionItem;
  participants: User[];
  currentUserId: string;
  isFacilitator: boolean;
  isEditing: boolean;
  editText: string;
  onEditTextChange: (text: string) => void;
  onStartEdit: () => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onVote: (vote: 'up' | 'neutral' | 'down') => void;
  onAccept: () => void;
  onReject?: () => void;
  onDelete: () => void;
  showVoteTypes: boolean;
  surface?: 'light' | 'dark';
  /** Participants marked as having left the retro — excluded from expected voters */
  leftUserIds?: string[];
  /** Position among the discussed topic's proposals (`proposalNumbering.ts`); no badge when absent */
  number?: number;
  /** More facilitator controls, drawn before Reject and Accept (the Discuss AI review button). */
  facilitatorTools?: React.ReactNode;
  /** Drawn inside the card, under its controls (the Discuss AI review of this proposal). */
  children?: React.ReactNode;
}

const ProposalActionRow: React.FC<Props> = ({
  proposal,
  participants,
  currentUserId,
  isFacilitator,
  isEditing,
  editText,
  onEditTextChange,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onVote,
  onAccept,
  onReject,
  onDelete,
  showVoteTypes,
  surface = 'light',
  leftUserIds,
  number,
  facilitatorTools,
  children
}) => {
  const { t, tp } = useTranslation();
  const upVotes = Object.values(proposal.proposalVotes || {}).filter((vote) => vote === 'up').length;
  const neutralVotes = Object.values(proposal.proposalVotes || {}).filter((vote) => vote === 'neutral').length;
  const downVotes = Object.values(proposal.proposalVotes || {}).filter((vote) => vote === 'down').length;
  const myVote = proposal.proposalVotes?.[currentUserId];
  const hasVoted = myVote !== undefined;
  const rowStyle = getProposalRowStyle(upVotes, neutralVotes, downVotes);
  const isDark = surface === 'dark';
  const pendingRingClass = isDark
    ? 'ring-2 ring-amber-500/70 border-amber-500/60'
    : 'ring-2 ring-amber-400 border-amber-300';
  const containerClass = isDark
    ? `p-3 rounded-lg border mb-2 text-slate-100 ${hasVoted ? 'border-slate-600/80' : pendingRingClass}`
    : `p-3 rounded-lg border mb-2 bg-white ${hasVoted ? 'border-slate-200' : pendingRingClass}`;
  const inputClass = isDark
    ? 'grow min-w-0 border border-slate-500 rounded-lg px-3 py-2 text-sm outline-hidden focus:border-indigo-400 focus:ring-4 focus:ring-indigo-400/25 bg-slate-900 text-slate-50'
    : 'grow min-w-0 border border-slate-400 rounded-lg px-3 py-2 text-sm outline-hidden focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15 bg-white text-slate-900';
  const saveClass = isDark
    ? 'bg-indigo-600 text-white px-3 py-2 rounded-lg text-xs font-semibold hover:bg-indigo-700 transition'
    : 'bg-indigo-600 text-white px-3 py-2 rounded-lg text-xs font-semibold hover:bg-indigo-700 btn-brand-glow transition';
  const cancelClass = isDark
    ? 'bg-slate-700 text-slate-100 px-3 py-2 rounded-lg text-xs font-semibold hover:bg-slate-600 transition'
    : 'bg-white text-slate-700 border border-slate-200 px-3 py-2 rounded-lg text-xs font-semibold hover:border-slate-300 hover:bg-slate-50 transition';
  const proposalTextClass = isDark
    ? `text-slate-50 text-sm font-medium ${isFacilitator ? 'cursor-pointer hover:text-indigo-300' : ''}`
    : `text-slate-800 text-sm font-medium ${isFacilitator ? 'cursor-pointer hover:text-indigo-700' : ''}`;
  // slate-500 read 2.6:1 on the dark card: the icon is the control, so it
  // takes the dark screens' muted ink.
  const deleteButtonClass = isDark
    ? 'text-slate-300 hover:text-rose-300 rounded-md transition'
    : 'text-slate-500 hover:text-rose-700 rounded-md transition';
  // `bg-slate-100 rounded-lg` stays on the light box: the e2e flows find the
  // vote buttons inside it.
  const voteBoxClass = isDark
    ? 'flex bg-slate-900/80 border border-slate-700 rounded-lg p-1 space-x-1'
    : 'flex bg-slate-100 rounded-lg p-1 space-x-1';
  const upVoteClass = myVote === 'up'
    ? (isDark ? 'bg-emerald-900/70 text-emerald-300 shadow-xs' : 'bg-emerald-100 text-emerald-800 shadow-xs')
    : (isDark ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-white text-slate-600');
  // The chosen neutral needs a fill of its own: white, the hover of every
  // unchosen button, read 1.16:1 on the box and could not be told apart.
  const neutralVoteClass = myVote === 'neutral'
    ? (isDark ? 'bg-slate-700 text-slate-100 shadow-xs' : 'bg-slate-600 text-white shadow-xs')
    : (isDark ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-white text-slate-600');
  const downVoteClass = myVote === 'down'
    ? (isDark ? 'bg-rose-900/70 text-rose-300 shadow-xs' : 'bg-rose-100 text-rose-800 shadow-xs')
    : (isDark ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-white text-slate-600');
  const pendingBadgeClass = isDark
    ? 'bg-amber-900/40 text-amber-300 border border-amber-500/60'
    : 'bg-amber-50 text-amber-800 border border-amber-300';
  const votedBadgeClass = isDark
    ? 'bg-emerald-900/40 text-emerald-300 border border-emerald-600/60'
    : 'bg-emerald-50 text-emerald-800 border border-emerald-300';
  const rejectButtonClass = isDark
    ? 'border border-rose-500/60 text-rose-300 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-rose-900/40 transition'
    : 'bg-white border border-rose-200 text-rose-700 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-rose-50 hover:border-rose-300 transition';
  const acceptButtonClass = isDark
    ? 'bg-indigo-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-indigo-700 transition'
    : 'bg-indigo-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-indigo-700 btn-brand-glow transition';

  return (
    <div className={containerClass} style={rowStyle} data-proposal-row={proposal.id}>
      {isEditing ? (
        <div className="flex items-center space-x-2">
          {number !== undefined && <ProposalNumber number={number} surface={surface} />}
          <input
            type="text"
            value={editText}
            onChange={(event) => onEditTextChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onSaveEdit();
              if (event.key === 'Escape') onCancelEdit();
            }}
            className={inputClass}
            // The text this field replaced, to a double click (doubleGestureGuard).
            {...{ [PRESS_KEY_ATTRIBUTE]: `proposal-text:${proposal.id}` }}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the edit button it replaces is unmounted by this very click
            autoFocus
          />
          <button
            onClick={onSaveEdit}
            aria-label={t('phases.proposal.save')}
            className={saveClass}
          >
            <span className="material-symbols-outlined text-sm" aria-hidden="true">check</span>
          </button>
          <button
            onClick={onCancelEdit}
            aria-label={t('phases.proposal.cancelEdit')}
            className={cancelClass}
          >
            <span className="material-symbols-outlined text-sm" aria-hidden="true">close</span>
          </button>
        </div>
      ) : (
        <div>
          {/* Text gets the full row width; controls live on their own line below */}
          <div className="flex items-start justify-between mb-2">
            {number !== undefined && <ProposalNumber number={number} surface={surface} />}
            <span
              className={`${proposalTextClass} grow wrap-break-word`}
              // A click turns it into its own field, where it is: the next
              // press of a double click selects a word of it, the field taking
              // the same key (doubleGestureGuard).
              {...{ [PRESS_KEY_ATTRIBUTE]: `proposal-text:${proposal.id}` }}
              onClick={() => isFacilitator && onStartEdit()}
              title={isFacilitator ? t('phases.proposal.clickToEdit') : ''}
            >
              {proposal.text}
            </span>
            {isFacilitator && (
              <button
                onClick={onDelete}
                className={`${deleteButtonClass} ml-2 shrink-0`}
                title={t('phases.proposal.delete')}
                aria-label={t('phases.proposal.delete')}
              >
                <span className="material-symbols-outlined text-sm" aria-hidden="true">delete</span>
              </button>
            )}
          </div>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center flex-wrap gap-2">
              {hasVoted ? (
                <span
                  data-vote-status="voted"
                  className={`flex items-center text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${votedBadgeClass}`}
                >
                  <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">check_circle</span>
                  {t('phases.proposal.votedBadge')}
                </span>
              ) : (
                <span
                  data-vote-status="pending"
                  // Static: the amber ring around the row and these words carry
                  // the reminder. A pulse at rest took the words through half
                  // their opacity, below the contrast floor.
                  className={`flex items-center text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${pendingBadgeClass}`}
                >
                  <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">how_to_vote</span>
                  {t('phases.proposal.voteNeeded')}
                </span>
              )}
              <div className={voteBoxClass}>
                {/* Each vote is named in words, the count it shows first: its
                    content is an icon and a number, and the icon's ligature
                    read as a name said "thumb_up 2", or "remove" for a
                    neutral vote. */}
                <button
                  onClick={() => onVote('up')}
                  aria-pressed={myVote === 'up'}
                  aria-label={upVotes > 0 ? tp('phases.proposal.votesFor', upVotes) : t('phases.proposal.voteFor')}
                  className={`px-2 py-1 rounded-md flex items-center transition ${upVoteClass}`}
                >
                  <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">thumb_up</span>
                  <span className="text-xs font-semibold tabular-nums">{upVotes > 0 ? upVotes : ''}</span>
                </button>
                <button
                  onClick={() => onVote('neutral')}
                  aria-pressed={myVote === 'neutral'}
                  aria-label={neutralVotes > 0 ? tp('phases.proposal.votesNeutral', neutralVotes) : t('phases.proposal.voteNeutral')}
                  className={`px-2 py-1 rounded-md flex items-center transition ${neutralVoteClass}`}
                >
                  <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">remove</span>
                  <span className="text-xs font-semibold tabular-nums">{neutralVotes > 0 ? neutralVotes : ''}</span>
                </button>
                <button
                  onClick={() => onVote('down')}
                  aria-pressed={myVote === 'down'}
                  aria-label={downVotes > 0 ? tp('phases.proposal.votesAgainst', downVotes) : t('phases.proposal.voteAgainst')}
                  className={`px-2 py-1 rounded-md flex items-center transition ${downVoteClass}`}
                >
                  <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">thumb_down</span>
                  <span className="text-xs font-semibold tabular-nums">{downVotes > 0 ? downVotes : ''}</span>
                </button>
              </div>
              <VoteStatusTooltip
                proposalVotes={proposal.proposalVotes || {}}
                participants={participants}
                showVoteTypes={showVoteTypes}
                surface={surface}
                leftUserIds={leftUserIds}
              />
            </div>
            {isFacilitator && (
              <div className="flex items-center flex-wrap justify-end gap-2 ml-auto">
                {facilitatorTools}
                {onReject && (
                  <button
                    onClick={onReject}
                    className={rejectButtonClass}
                    title={t('phases.proposal.rejectTitle')}
                  >
                    {t('phases.proposal.reject')}
                  </button>
                )}
                <button
                  onClick={onAccept}
                  className={acceptButtonClass}
                >
                  {t('phases.proposal.accept')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {children}
    </div>
  );
};

export default ProposalActionRow;

import React, { useEffect, useRef } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { ActionItem, User } from '../../types';
import ProposalNumber from './ProposalNumber';
import { PRESS_KEY_ATTRIBUTE } from './doubleGestureGuard';
import ProposalCheck from './ProposalCheck';
import ProposalVoteButtons from './ProposalVoteButtons';
import ProposalVoterList from './ProposalVoterList';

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

interface Props {
  proposal: ActionItem;
  participants: User[];
  currentUserId: string;
  isFacilitator: boolean;
  isEditing: boolean;
  editText: string;
  onEditTextChange: (text: string) => void;
  /** Absent where nothing can edit the text (the ROTI follow-ups): the text is then plain for everyone. */
  onStartEdit?: () => void;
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
  /** An anonymous session (`isAnonymousSession`): the vote's progress names no one. */
  anonymous: boolean;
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
  anonymous
}) => {
  const { t } = useTranslation();
  const textButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasEditingRef = useRef(isEditing);
  const editsText = isFacilitator && !!onStartEdit;

  // The field and its Save and Cancel go when the edit closes, and the focus
  // with them, to the page: it comes back to the text it replaced (WCAG
  // 2.4.3). Only from nowhere — a focus that went somewhere stays there.
  useEffect(() => {
    const closed = wasEditingRef.current && !isEditing;
    wasEditingRef.current = isEditing;
    if (!closed) return;
    const active = document.activeElement;
    if (!active || active === document.body) textButtonRef.current?.focus();
  }, [isEditing]);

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
    ? `text-slate-50 text-sm font-medium ${editsText ? 'cursor-pointer hover:text-indigo-300' : ''}`
    : `text-slate-800 text-sm font-medium ${editsText ? 'cursor-pointer hover:text-indigo-700' : ''}`;
  // slate-500 read 2.6:1 on the dark card: the icon is the control, so it
  // takes the dark screens' muted ink.
  const deleteButtonClass = isDark
    ? 'text-slate-300 hover:text-rose-300 rounded-md transition'
    : 'text-slate-500 hover:text-rose-700 rounded-md transition';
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
            {editsText ? (
              <button
                ref={textButtonRef}
                type="button"
                className={`${proposalTextClass} grow wrap-break-word text-left rounded-sm`}
                // A press turns it into its own field, where it is: the next
                // press of a double click selects a word of it, the field
                // taking the same key (doubleGestureGuard).
                {...{ [PRESS_KEY_ATTRIBUTE]: `proposal-text:${proposal.id}` }}
                onClick={onStartEdit}
                // Its words first (WCAG 2.5.3), then what pressing it does.
                aria-label={t('phases.proposal.editAria', { text: proposal.text })}
                title={t('phases.proposal.clickToEdit')}
              >
                {proposal.text}
              </button>
            ) : (
              <span className={`${proposalTextClass} grow wrap-break-word`}>{proposal.text}</span>
            )}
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
          {/* The AI check of this proposal (49.0), between its words and its
              votes, in both session types and the ROTI follow-ups. */}
          <ProposalCheck action={proposal} surface={surface} />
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
              <ProposalVoteButtons
                counts={{ up: upVotes, neutral: neutralVotes, down: downVotes }}
                myVote={myVote}
                onVote={onVote}
                surface={surface}
              />
              <ProposalVoterList
                proposalVotes={proposal.proposalVotes || {}}
                participants={participants}
                showVoteTypes={showVoteTypes}
                surface={surface}
                leftUserIds={leftUserIds}
                anonymous={anonymous}
              />
            </div>
            {isFacilitator && (
              <div className="flex items-center flex-wrap justify-end gap-2 ml-auto">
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
    </div>
  );
};

export default ProposalActionRow;

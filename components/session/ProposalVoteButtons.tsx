import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';

/**
 * The three vote buttons of a proposal: for, neutral, against. An action
 * proposal draws them (ProposalActionRow), on the light card or the dark
 * screens' one, and so does the straw vote on a proposed team agreement
 * (AgreementsPanel), with the same look and wording, written once.
 */

export type ProposalVoteChoice = 'up' | 'neutral' | 'down';

interface Props {
  /** How many chose each. */
  counts: Record<ProposalVoteChoice, number>;
  /** The viewer's own vote, said with `aria-pressed`. */
  myVote: ProposalVoteChoice | undefined;
  onVote: (vote: ProposalVoteChoice) => void;
  surface?: 'light' | 'dark';
  /** Names the box as a group, where a list holds several of them. */
  label?: string;
  disabled?: boolean;
}

const VOTES: readonly ProposalVoteChoice[] = ['up', 'neutral', 'down'];
const ICONS: Record<ProposalVoteChoice, string> = { up: 'thumb_up', neutral: 'remove', down: 'thumb_down' };

// The chosen neutral needs a fill of its own: white, the hover of every
// unchosen button, read 1.16:1 on the box and could not be told apart.
const CHOSEN: Record<'light' | 'dark', Record<ProposalVoteChoice, string>> = {
  light: {
    up: 'bg-emerald-100 text-emerald-800 shadow-xs',
    neutral: 'bg-slate-600 text-white shadow-xs',
    down: 'bg-rose-100 text-rose-800 shadow-xs'
  },
  dark: {
    up: 'bg-emerald-900/70 text-emerald-300 shadow-xs',
    neutral: 'bg-slate-700 text-slate-100 shadow-xs',
    down: 'bg-rose-900/70 text-rose-300 shadow-xs'
  }
};
const UNCHOSEN = { light: 'hover:bg-white text-slate-600', dark: 'hover:bg-slate-800 text-slate-200' };
// `bg-slate-100 rounded-lg` stays on the light box: the e2e flows find the
// vote buttons inside it.
const BOX = {
  light: 'flex bg-slate-100 rounded-lg p-1 space-x-1',
  dark: 'flex bg-slate-900/80 border border-slate-700 rounded-lg p-1 space-x-1'
};

const ProposalVoteButtons: React.FC<Props> = ({ counts, myVote, onVote, surface = 'light', label, disabled = false }) => {
  const { t, tp } = useTranslation();
  // Each vote is named in words, the count it shows first: its content is an
  // icon and a number, and the icon's ligature read as a name said
  // "thumb_up 2", or "remove" for a neutral vote.
  const nameOf = (vote: ProposalVoteChoice): string => {
    const count = counts[vote];
    if (vote === 'up') return count > 0 ? tp('phases.proposal.votesFor', count) : t('phases.proposal.voteFor');
    if (vote === 'neutral') return count > 0 ? tp('phases.proposal.votesNeutral', count) : t('phases.proposal.voteNeutral');
    return count > 0 ? tp('phases.proposal.votesAgainst', count) : t('phases.proposal.voteAgainst');
  };

  return (
    <div className={BOX[surface]} role={label ? 'group' : undefined} aria-label={label}>
      {VOTES.map((vote) => (
        <button
          key={vote}
          type="button"
          onClick={() => onVote(vote)}
          disabled={disabled}
          aria-pressed={myVote === vote}
          aria-label={nameOf(vote)}
          className={`px-2 py-1 rounded-md flex items-center transition disabled:cursor-not-allowed ${myVote === vote ? CHOSEN[surface][vote] : UNCHOSEN[surface]}`}
        >
          <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">{ICONS[vote]}</span>
          <span className="text-xs font-semibold tabular-nums">{counts[vote] > 0 ? counts[vote] : ''}</span>
        </button>
      ))}
    </div>
  );
};

export default ProposalVoteButtons;

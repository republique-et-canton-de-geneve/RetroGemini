import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { AgreementVote } from '../../../types';
import { agreementTally } from '../../../utils/agreements.js';

/**
 * The straw vote on a proposed team agreement: the three buttons an action
 * proposal has (ProposalActionRow), with its wording and look, on the light
 * surface of the session tools dialog. Each button is named in words with its
 * count, and says whether it is the viewer's choice with `aria-pressed`; the
 * same choice again takes the vote back.
 */

interface Props {
  votes: Record<string, AgreementVote> | undefined;
  myVote: AgreementVote | undefined;
  /** Names the group, for a screen reader moving between proposals. */
  label: string;
  disabled?: boolean;
  onVote: (vote: AgreementVote) => void;
}

const UNCHOSEN = 'hover:bg-white text-slate-600';
const CHOSEN: Record<AgreementVote, string> = {
  up: 'bg-emerald-100 text-emerald-800 shadow-xs',
  // The chosen neutral needs a fill of its own (see ProposalActionRow).
  neutral: 'bg-slate-600 text-white shadow-xs',
  down: 'bg-rose-100 text-rose-800 shadow-xs'
};
const ICONS: Record<AgreementVote, string> = { up: 'thumb_up', neutral: 'remove', down: 'thumb_down' };

const AgreementVoteBox: React.FC<Props> = ({ votes, myVote, label, disabled = false, onVote }) => {
  const { t, tp } = useTranslation();
  const tally = agreementTally(votes);
  const nameOf = (vote: AgreementVote): string => {
    const count = tally[vote];
    if (vote === 'up') return count > 0 ? tp('phases.proposal.votesFor', count) : t('phases.proposal.voteFor');
    if (vote === 'neutral') return count > 0 ? tp('phases.proposal.votesNeutral', count) : t('phases.proposal.voteNeutral');
    return count > 0 ? tp('phases.proposal.votesAgainst', count) : t('phases.proposal.voteAgainst');
  };

  return (
    <div role="group" aria-label={label} className="flex bg-slate-100 rounded-lg p-1 space-x-1">
      {(['up', 'neutral', 'down'] as const).map((vote) => (
        <button
          key={vote}
          type="button"
          onClick={() => onVote(vote)}
          disabled={disabled}
          aria-pressed={myVote === vote}
          aria-label={nameOf(vote)}
          className={`px-2 py-1 rounded-md flex items-center transition disabled:cursor-not-allowed ${myVote === vote ? CHOSEN[vote] : UNCHOSEN}`}
        >
          <span className="material-symbols-outlined text-sm! leading-none mr-1" aria-hidden="true">{ICONS[vote]}</span>
          <span className="text-xs font-semibold tabular-nums">{tally[vote] > 0 ? tally[vote] : ''}</span>
        </button>
      ))}
    </div>
  );
};

export default AgreementVoteBox;

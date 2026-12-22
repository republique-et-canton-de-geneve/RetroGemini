import React, { useId, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { AgreementProposal, AgreementVote, TeamAgreement } from '../../../types';
import { AGREEMENT_TEXT_MAX_LENGTH, agreementNumbers, agreementTally } from '../../../utils/agreements.js';
import { CHIP, ERROR_NOTICE, FIELD, FIELD_LABEL, PRIMARY_BUTTON, SECTION_LABEL } from '../../dashboard/dashboardLook';
import ProposalVoteButtons from '../ProposalVoteButtons';
import AgreementNumber from './AgreementNumber';

/**
 * The team agreements tool of a session (docs/agents/agreements.md): the
 * agreements in force, numbered, a field to add one (the facilitator) or propose one
 * (everyone else), and the proposals with their straw votes and the
 * facilitator's decision. Presentational: useAgreementsTool holds the writes.
 */

export type ProposalState = 'accepted' | 'rejected' | 'open';

interface Props {
  agreements: TeamAgreement[];
  proposals: AgreementProposal[];
  stateOf: (proposalId: string) => ProposalState;
  currentUserId: string;
  /** Who proposed it, by name; absent in an anonymous session, where nobody reads it. */
  nameOf?: (userId: string) => string;
  isFacilitator: boolean;
  isLive: boolean;
  busy: boolean;
  error: string | null;
  /** Adds (facilitator) or proposes (anyone else); resolves to whether it went through. */
  onSubmit: (text: string) => Promise<boolean>;
  onVote: (proposalId: string, vote: AgreementVote) => void;
  onAccept: (proposal: AgreementProposal) => void;
  onReject: (proposal: AgreementProposal, rejected: boolean) => void;
  /** The field's first text: a card's words, in card mode. */
  initialDraft?: string;
  /** Told once that text went through, so it is not offered again. */
  onDraftUsed?: () => void;
}

// The facilitator's two buttons, as an action proposal draws them.
const REJECT_BUTTON = 'bg-white border border-rose-200 text-rose-700 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-rose-50 hover:border-rose-300 transition disabled:cursor-not-allowed disabled:opacity-60';
const ACCEPT_BUTTON = 'bg-indigo-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-indigo-700 btn-brand-glow transition disabled:cursor-not-allowed disabled:opacity-60';
const STATE_CHIP: Record<ProposalState, string> = {
  accepted: 'bg-emerald-50 text-emerald-800 border border-emerald-300',
  rejected: 'bg-slate-100 text-slate-700 border border-slate-300',
  open: 'bg-amber-50 text-amber-800 border border-amber-300'
};

const AgreementsPanel: React.FC<Props> = ({
  agreements,
  proposals,
  stateOf,
  currentUserId,
  nameOf,
  isFacilitator,
  isLive,
  busy,
  error,
  onSubmit,
  onVote,
  onAccept,
  onReject,
  initialDraft,
  onDraftUsed
}) => {
  const { t } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const [draft, setDraft] = useState(initialDraft ?? '');
  const active = agreements.filter((entry) => !entry.archivedAt);
  const numbers = agreementNumbers(agreements);
  const fieldId = `${baseId}-field`;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim() || busy) return;
    if (await onSubmit(draft)) {
      setDraft('');
      onDraftUsed?.();
    }
  };

  const stateLabel: Record<ProposalState, string> = {
    accepted: t('agreements.session.accepted'),
    rejected: t('agreements.session.rejected'),
    open: t('agreements.session.awaiting')
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">{t('agreements.session.intro')}</p>

      <section aria-labelledby={`${baseId}-current`}>
        <h3 id={`${baseId}-current`} className={`${SECTION_LABEL} mb-2`}>{t('agreements.inForce')}</h3>
        {active.length === 0 ? (
          <p className="text-sm text-slate-600">{t('agreements.session.none')}</p>
        ) : (
          <ul className="space-y-1.5" data-testid="session-agreements">
            {active.map((entry) => (
              <li key={entry.id} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900">
                <AgreementNumber number={numbers.get(entry.id)} />
                <span className="min-w-0 wrap-break-word">{entry.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form onSubmit={submit} className="space-y-1.5">
        <label htmlFor={fieldId} className={FIELD_LABEL}>
          {isFacilitator ? t('agreements.session.addLabel') : t('agreements.session.proposeLabel')}
        </label>
        <div className="flex gap-2">
          <input
            id={fieldId}
            type="text"
            value={draft}
            maxLength={AGREEMENT_TEXT_MAX_LENGTH}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t('agreements.add.placeholder')}
            // Shrinks below its own default width, so the button beside it
            // keeps its words in the side panel's narrow drawer.
            className={`${FIELD} min-w-0`}
            disabled={!isLive}
          />
          {/* The recipe carries no padding: the kudos' and the poll's submit buttons add theirs too. */}
          <button type="submit" className={`${PRIMARY_BUTTON} shrink-0 px-4 py-2`} disabled={!isLive || busy || !draft.trim()}>
            {isFacilitator ? t('agreements.add.submit') : t('agreements.session.propose')}
          </button>
        </div>
        {!isLive && <p className="text-xs text-slate-600">{t('agreements.session.offline')}</p>}
      </form>

      {error && <p role="alert" className={ERROR_NOTICE}>{error}</p>}

      {proposals.length > 0 && (
        <section aria-labelledby={`${baseId}-proposals`}>
          <h3 id={`${baseId}-proposals`} className={`${SECTION_LABEL} mb-2`}>{t('agreements.session.proposals')}</h3>
          <ul className="space-y-2" data-testid="agreement-proposals">
            {proposals.map((proposal) => {
              const state = stateOf(proposal.id);
              const myVote = proposal.votes?.[currentUserId];
              return (
                <li key={proposal.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5" data-agreement-proposal={proposal.id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className={`text-sm wrap-break-word ${state === 'rejected' ? 'line-through text-slate-600' : 'text-slate-900 font-medium'}`}>
                        {proposal.text}
                      </p>
                      {nameOf && (
                        <p className="text-xs text-slate-600 mt-0.5">{t('agreements.session.proposedBy', { name: nameOf(proposal.authorId) })}</p>
                      )}
                    </div>
                    <span className={`${CHIP} ${STATE_CHIP[state]}`}>{stateLabel[state]}</span>
                  </div>
                  {state === 'open' && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      {/* The action proposal's own three buttons, wording and look. */}
                      <ProposalVoteButtons
                        counts={agreementTally(proposal.votes)}
                        myVote={myVote}
                        label={t('agreements.session.voteGroup', { text: proposal.text })}
                        disabled={!isLive}
                        onVote={(vote) => onVote(proposal.id, vote)}
                      />
                      {isFacilitator && (
                        <div className="flex flex-wrap gap-2 ml-auto">
                          <button
                            type="button"
                            className={REJECT_BUTTON}
                            disabled={!isLive || busy}
                            aria-label={t('agreements.session.rejectNamed', { text: proposal.text })}
                            onClick={() => onReject(proposal, true)}
                          >
                            {t('agreements.session.reject')}
                          </button>
                          <button
                            type="button"
                            className={ACCEPT_BUTTON}
                            disabled={busy}
                            aria-label={t('agreements.session.acceptNamed', { text: proposal.text })}
                            onClick={() => onAccept(proposal)}
                          >
                            {t('agreements.session.accept')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {state === 'rejected' && isFacilitator && (
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        className={REJECT_BUTTON}
                        disabled={!isLive || busy}
                        aria-label={t('agreements.session.reconsiderNamed', { text: proposal.text })}
                        onClick={() => onReject(proposal, false)}
                      >
                        {t('agreements.session.reconsider')}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
};

export default AgreementsPanel;

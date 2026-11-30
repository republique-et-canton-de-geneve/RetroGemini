import React from 'react';
import type { ActionItem } from '../../types';
import type { MessageKey } from '../../i18n/translate';
import { useTranslation } from '../../i18n/I18nContext';
import ProposalNumber from './ProposalNumber';
import type { ActionReviewVerdict, TopicActionReview } from './actionReview';

/**
 * The facilitator's AI review of a Discuss topic's proposals (see
 * `actionReview.ts`): the button that asks for it, and the answer under the
 * topic's proposals. A verdict is said in words, its icon and colour only
 * repeat it.
 */

const VERDICT_LOOK: Record<ActionReviewVerdict, { label: MessageKey; icon: string; ink: string }> = {
  concrete: { label: 'phases.discuss.aiReview.verdict.concrete', icon: 'check_circle', ink: 'text-emerald-700' },
  vague: { label: 'phases.discuss.aiReview.verdict.vague', icon: 'help', ink: 'text-amber-800' },
  not_an_action: { label: 'phases.discuss.aiReview.verdict.not_an_action', icon: 'flag', ink: 'text-rose-700' }
};

export const ActionReviewButton = React.forwardRef<HTMLButtonElement, { loading: boolean; onClick: () => void }>(
  ({ loading, onClick }, ref) => {
    const { t } = useTranslation();
    return (
      <button
        ref={ref}
        type="button"
        onClick={onClick}
        disabled={loading}
        // The spinner is decoration: the state is said.
        aria-busy={loading}
        title={t('phases.discuss.aiReview.runTitle')}
        className="flex items-center gap-1 text-xs font-bold text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 px-3 py-1.5 rounded-full transition disabled:cursor-not-allowed"
      >
        <span className={`material-symbols-outlined text-sm ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true">
          {loading ? 'progress_activity' : 'auto_awesome'}
        </span>
        <span>{loading ? t('phases.discuss.aiReview.running') : t('phases.discuss.aiReview.run')}</span>
      </button>
    );
  }
);
ActionReviewButton.displayName = 'ActionReviewButton';

interface PanelProps {
  topicId: string;
  review: TopicActionReview;
  /**
   * The topic's numbered proposals as they are now, rejected and accepted
   * ones included: a review of one deleted since is not drawn, and rejecting
   * one keeps its suggestions on offer.
   */
  proposals: ActionItem[];
  proposalNumbers: Map<string, number>;
  onPropose: (key: string, text: string) => void;
  onClose: () => void;
}

const ActionReviewPanel: React.FC<PanelProps> = ({ topicId, review, proposals, proposalNumbers, onPropose, onClose }) => {
  const { t, tp } = useTranslation();
  const headingId = `action-review-${topicId}`;
  // A proposal deleted since the review is not drawn; one edited since is
  // counted instead: its verdict was given to another text.
  let changed = 0;
  const rows = review.reviews.flatMap((entry) => {
    const proposal = proposals.find((action) => action.id === entry.id);
    if (!proposal) return [];
    if (proposal.text !== review.reviewedTexts[entry.id]) {
      changed += 1;
      return [];
    }
    return [{ entry, proposal }];
  });
  // One live region from the request to the answer (WCAG 4.1.3): it says the
  // review is under way, then what came back, and what changed since. A list
  // appearing says nothing. Shown whenever it says more than the list does.
  let outcome = '';
  if (review.status === 'loading') {
    outcome = t('phases.discuss.aiReview.loading');
  } else if (review.status === 'done') {
    const parts: string[] = [];
    if (review.reviews.length === 0) parts.push(t('phases.discuss.aiReview.empty'));
    if (rows.length > 0) parts.push(tp('phases.discuss.aiReview.reviewed', rows.length));
    if (changed > 0) parts.push(tp('phases.discuss.aiReview.changed', changed));
    if (parts.length === 0) parts.push(t('phases.discuss.aiReview.gone'));
    outcome = parts.join(' ');
  }
  const outcomeShown = outcome !== '' && !(rows.length > 0 && changed === 0);

  return (
    <section aria-labelledby={headingId} data-testid="action-review" className="mt-3 rounded-xl border border-violet-200 bg-white p-3 sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <h5 id={headingId} className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <span className="material-symbols-outlined text-base text-violet-700" aria-hidden="true">auto_awesome</span>
          {t('phases.discuss.aiReview.title')}
        </h5>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 flex items-center p-1 -m-1 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition"
          aria-label={t('phases.discuss.aiReview.close')}
        >
          <span className="material-symbols-outlined text-base" aria-hidden="true">close</span>
        </button>
      </div>
      <p className="mt-1 text-xs text-slate-600">{t('phases.discuss.aiReview.privateHint')}</p>

      <p role="status" className={outcomeShown ? 'mt-3 text-sm text-slate-700' : 'sr-only'}>{outcome}</p>
      {review.status === 'error' && (
        <p role="alert" className="mt-3 text-sm text-amber-800">{t('phases.discuss.aiReview.failed')}</p>
      )}
      {review.status === 'done' && rows.length > 0 && (
        <ul className="mt-3 space-y-3">
          {rows.map(({ entry, proposal }) => {
            const look = VERDICT_LOOK[entry.verdict];
            const number = proposalNumbers.get(proposal.id);
            return (
              <li key={entry.id} data-review-verdict={entry.verdict} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-start text-sm text-slate-900 wrap-break-word">
                  {number !== undefined && <ProposalNumber number={number} />}
                  <span>{proposal.text}</span>
                </div>
                <p className={`mt-1.5 flex items-center gap-1 text-xs font-semibold ${look.ink}`}>
                  <span className="material-symbols-outlined text-sm" aria-hidden="true">{look.icon}</span>
                  {t(look.label)}
                </p>
                {entry.reason && <p className="mt-1 text-sm text-slate-700">{entry.reason}</p>}
                {entry.suggestions.length > 0 && (
                  <>
                    <p className="mt-2 text-xs font-semibold text-slate-600">{t('phases.discuss.aiReview.suggestions')}</p>
                    <ul className="mt-1 space-y-1.5">
                      {entry.suggestions.map((suggestion, index) => {
                        const key = `${entry.id}:${index}`;
                        const done = review.proposed.includes(key);
                        return (
                          <li key={key} className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2">
                            <span className="text-sm text-slate-800 wrap-break-word">{suggestion}</span>
                            {/* Stays a button once used, so the focus stays
                                where it was: it then says it was proposed. */}
                            <button
                              type="button"
                              aria-disabled={done}
                              onClick={() => { if (!done) onPropose(key, suggestion); }}
                              aria-label={t(done ? 'phases.discuss.aiReview.proposedAria' : 'phases.discuss.aiReview.proposeAria', { text: suggestion })}
                              className={`shrink-0 flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                done
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 cursor-default'
                                  : 'border-slate-200 bg-white text-indigo-700 hover:border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              <span className="material-symbols-outlined text-sm" aria-hidden="true">{done ? 'check' : 'add'}</span>
                              {t(done ? 'phases.discuss.aiReview.proposed' : 'phases.discuss.aiReview.propose')}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default ActionReviewPanel;

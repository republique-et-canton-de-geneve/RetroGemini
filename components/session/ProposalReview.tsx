import React from 'react';
import type { MessageKey } from '../../i18n/translate';
import { useTranslation } from '../../i18n/I18nContext';
import type { ActionReviewVerdict, ProposalActionReview } from './actionReview';

/**
 * The facilitator's AI review of one Discuss proposal (see `actionReview.ts`):
 * the button on the proposal's row that asks for it, and the answer drawn
 * inside that proposal's card, under its controls. A verdict is said in
 * words, its icon and colour only repeat it.
 */

const VERDICT_LOOK: Record<ActionReviewVerdict, { label: MessageKey; icon: string; ink: string }> = {
  concrete: { label: 'phases.discuss.aiReview.verdict.concrete', icon: 'check_circle', ink: 'text-emerald-700' },
  vague: { label: 'phases.discuss.aiReview.verdict.vague', icon: 'help', ink: 'text-amber-800' },
  not_an_action: { label: 'phases.discuss.aiReview.verdict.not_an_action', icon: 'flag', ink: 'text-rose-700' }
};

/**
 * Stays focusable while the review runs (`aria-disabled`, never `disabled`):
 * a disabled button drops the focus to the page (WCAG 2.4.3).
 */
export const ProposalReviewButton = React.forwardRef<HTMLButtonElement, { loading: boolean; onClick: () => void }>(
  ({ loading, onClick }, ref) => {
    const { t } = useTranslation();
    return (
      <button
        ref={ref}
        type="button"
        onClick={() => { if (!loading) onClick(); }}
        aria-disabled={loading}
        // The spinner is decoration: the state is said.
        aria-busy={loading}
        title={t('phases.discuss.aiReview.runTitle')}
        className="flex items-center gap-1 text-xs font-semibold text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 px-3 py-1.5 rounded-lg transition aria-disabled:cursor-wait"
      >
        <span className={`material-symbols-outlined text-sm ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true">
          {loading ? 'progress_activity' : 'auto_awesome'}
        </span>
        <span>{loading ? t('phases.discuss.aiReview.running') : t('phases.discuss.aiReview.run')}</span>
      </button>
    );
  }
);
ProposalReviewButton.displayName = 'ProposalReviewButton';

interface ReviewProps {
  /** The proposal's text as it is now: a verdict given to another text is not drawn. */
  proposalText: string;
  review: ProposalActionReview;
  onPropose: (index: number, text: string) => void;
  onClose: () => void;
}

const ProposalReview: React.FC<ReviewProps> = ({ proposalText, review, onPropose, onClose }) => {
  const { t } = useTranslation();
  // A saved edit keeps the proposal's id: the verdict was given to another text.
  const changed = review.status === 'done' && proposalText !== review.reviewedText;
  const shown = review.status === 'done' && !changed ? review.review : null;
  const look = shown ? VERDICT_LOOK[shown.verdict] : null;

  return (
    <section
      aria-label={t('phases.discuss.aiReview.regionLabel', { text: proposalText })}
      data-testid="proposal-review"
      className="mt-2 rounded-lg border border-violet-200 bg-white px-3 py-2"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1 text-xs font-semibold text-violet-800">
          <span className="material-symbols-outlined text-sm" aria-hidden="true">auto_awesome</span>
          {t('phases.discuss.aiReview.heading')}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 flex items-center p-1 -m-1 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition"
          aria-label={t('phases.discuss.aiReview.close')}
        >
          <span className="material-symbols-outlined text-base" aria-hidden="true">close</span>
        </button>
      </div>

      {/* One live region from the request to the answer (WCAG 4.1.3): it says
          the review is under way, then the verdict and its reason, or why
          there is none. A verdict appearing says nothing. */}
      <div role="status" className="text-sm">
        {review.status === 'loading' && <p className="mt-1 text-slate-700">{t('phases.discuss.aiReview.loading')}</p>}
        {changed && <p className="mt-1 text-slate-700">{t('phases.discuss.aiReview.changed')}</p>}
        {review.status === 'done' && !changed && !shown && <p className="mt-1 text-slate-700">{t('phases.discuss.aiReview.empty')}</p>}
        {shown && look && (
          <>
            <p data-review-verdict={shown.verdict} className={`mt-1 flex items-center gap-1 text-xs font-semibold ${look.ink}`}>
              <span className="material-symbols-outlined text-sm" aria-hidden="true">{look.icon}</span>
              {t(look.label)}
            </p>
            {shown.reason && <p className="mt-0.5 text-slate-700 wrap-break-word">{shown.reason}</p>}
          </>
        )}
      </div>
      {review.status === 'error' && (
        <p role="alert" className="mt-1 text-sm text-amber-800">{t('phases.discuss.aiReview.failed')}</p>
      )}
      {shown && shown.suggestions.length > 0 && (
        <ul className="mt-1.5 space-y-1" aria-label={t('phases.discuss.aiReview.suggestions')}>
          {shown.suggestions.map((suggestion, index) => {
            const done = review.proposed.includes(index);
            return (
              <li key={index} className="flex items-start justify-between gap-2 rounded-md bg-slate-50 px-2 py-1.5">
                <span className="text-sm text-slate-800 wrap-break-word">{suggestion}</span>
                {/* Stays a button once used, so the focus stays where it
                    was: it then says it was proposed. */}
                <button
                  type="button"
                  aria-disabled={done}
                  onClick={() => { if (!done) onPropose(index, suggestion); }}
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
      )}
    </section>
  );
};

export default ProposalReview;

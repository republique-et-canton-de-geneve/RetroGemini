import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';

/**
 * The number a team agreement is shown with, wherever the team reads it: the
 * Dashboard's tab, a session's agreements, the Open Actions reminder and the
 * agreements a session accepted (docs/agents/agreements.md). It is the
 * agreement's place among those in force (`agreementNumbers`,
 * utils/agreements.js), derived and never stored, so every screen says the
 * same "agreement 3".
 *
 * An archived agreement has none: the agreements' icon takes the same room, so
 * the words beside it stay aligned.
 *
 * A pale square, where a Discuss topic's number (`TopicNumber`) is a solid one
 * and a proposal's (`ProposalNumber`) a round black chip. The digit alone would
 * be read out as a bare "3", so a screen reader gets the phrase instead and the
 * digit is hidden from it. `relative` holds that phrase in place: it is
 * absolutely positioned, and would add to the scroll of the page outside the
 * list's own box (docs/agents/look.md).
 */
const BOX = 'inline-flex h-5 min-w-6 shrink-0 items-center justify-center text-indigo-700';

const AgreementNumber: React.FC<{ number: number | undefined; className?: string }> = ({ number, className = '' }) => {
  const { t } = useTranslation();
  if (number === undefined) {
    return <span className={`material-symbols-outlined text-xl! leading-none ${BOX} ${className}`} aria-hidden="true">handshake</span>;
  }
  const label = t('agreements.number', { number });
  return (
    <span
      data-testid="agreement-number"
      data-agreement-number={number}
      title={label}
      className={`relative ${BOX} rounded-md border border-indigo-200 bg-indigo-50 px-0.5 font-mono text-xs font-semibold tabular-nums ${className}`}
    >
      <span aria-hidden="true">{number}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
};

export default AgreementNumber;

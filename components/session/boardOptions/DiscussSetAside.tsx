import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { CHIP } from '../../dashboard/dashboardLook';

/**
 * How the Discuss list says that the facilitator's choice of topics
 * (utils/discussScope.ts) leaves a topic out: in words, never by fading. A
 * heading before the topics set aside, which follow the others, and a badge on
 * each of them; a line when no topic has a vote to be taken up by.
 */

/** Heads the topics set aside: how many the choice sets aside. */
export const SetAsideHeading: React.FC<{ count: number }> = ({ count }) => {
  const { tp } = useTranslation();
  return (
    <div className="flex items-center gap-3 pt-2">
      <h3 className="text-sm font-semibold text-slate-700 whitespace-nowrap">{tp('boardOptions.discuss.setAsideHeading', count)}</h3>
      <span className="h-px grow bg-slate-300" aria-hidden="true" />
    </div>
  );
};

/** On each topic set aside, in its line of facts. */
export const SetAsideBadge: React.FC = () => {
  const { t } = useTranslation();
  return (
    <span data-testid="topic-set-aside" className={`${CHIP} bg-slate-100 text-slate-700 border border-slate-300`}>
      <span className="material-symbols-outlined text-[13px] leading-none" aria-hidden="true">pending</span>
      {t('boardOptions.discuss.setAside')}
    </span>
  );
};

/** No topic has a vote, so a choice by votes takes none up. */
export const NoneVotedNotice: React.FC = () => {
  const { t } = useTranslation();
  return <p className="text-sm font-medium text-slate-700">{t('boardOptions.discuss.noneVoted')}</p>;
};

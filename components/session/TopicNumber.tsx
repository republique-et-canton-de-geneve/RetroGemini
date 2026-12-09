import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';

/**
 * The number each topic of the retrospective's Discuss phase is shown with,
 * so the room can say "topic 3" instead of reading a long card or group title
 * aloud.
 *
 * Derived, never stored: it is the topic's place in the discussion order
 * (`discussTopics`, a stable sort by votes whose ties keep the board's
 * order), which every client computes from the same session, so everyone
 * reads the same number without anything to sync.
 *
 * A rounded square in the brand's colour, where a proposal's number
 * (`ProposalNumber`) is a round black chip: "topic 2" and "proposal 2" are
 * not mistaken for each other. The digit alone would be read out as a bare
 * "2", so a screen reader gets the phrase instead and the digit is hidden
 * from it.
 */
const TopicNumber: React.FC<{ number: number }> = ({ number }) => {
  const { t } = useTranslation();
  const label = t('phases.discuss.topicNumber', { number });

  return (
    <span
      data-testid="topic-number"
      data-topic-number={number}
      title={label}
      className="inline-flex items-center justify-center min-w-7 h-7 px-1.5 rounded-lg bg-indigo-600 text-white font-mono text-sm font-semibold tabular-nums shrink-0"
    >
      <span aria-hidden="true">{number}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
};

export default TopicNumber;

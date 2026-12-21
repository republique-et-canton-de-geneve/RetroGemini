import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';

/**
 * How many kudos one member received across the team's sessions
 * (docs/agents/session-tools.md), under their role on the Dashboard's Members
 * tab; nothing when they received none, so a team that never gave kudos sees
 * its list as before. The counts come from `useKudosReceived`.
 */
const MemberKudosCount: React.FC<{ count: number }> = ({ count }) => {
  const { tp } = useTranslation();
  if (count <= 0) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-600" data-testid="member-kudos-count">
      {/* Important: index.css draws every icon 24px, outside the utilities' layer (docs/agents/offline.md). */}
      <span className="material-symbols-outlined text-sm! leading-none" aria-hidden="true">celebration</span>
      <span>{tp('kudos.memberCount', count)}</span>
    </span>
  );
};

export default MemberKudosCount;

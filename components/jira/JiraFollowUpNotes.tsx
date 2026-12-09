import React from 'react';
import type { JiraAssignment, JiraPlacement } from '../../types';
import { useTranslation } from '../../i18n/I18nContext';
import { noticeText } from '../../i18n/notice';
import { followUpLines } from './jiraFollowUps';

interface Props {
  assignment?: JiraAssignment;
  placement?: JiraPlacement;
  className?: string;
}

/**
 * What followed one creation, beside its key: "Assigned to …", "In the
 * sprint …", or what was not done and what to do, with Jira's words after a
 * refusal (`jiraFollowUps.ts`). Renders nothing when nothing followed. Each
 * line says its state in words; amber only repeats a problem.
 */
const JiraFollowUpNotes: React.FC<Props> = ({ assignment, placement, className }) => {
  const { t } = useTranslation();
  const lines = followUpLines({ assignment, placement });
  if (lines.length === 0) return null;
  return (
    <ul className={['flex flex-col gap-0.5 text-xs', className].filter(Boolean).join(' ')}>
      {lines.map((entry, index) => (
        <li key={index} className={entry.problem ? 'text-amber-800' : 'text-slate-700'}>
          <span>{noticeText(entry.notice, t)}</span>
          {entry.messages.length > 0 && (
            <ul className="list-disc pl-5 text-slate-700">
              {entry.messages.map((message, position) => <li key={position}>{message}</li>)}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
};

export default JiraFollowUpNotes;

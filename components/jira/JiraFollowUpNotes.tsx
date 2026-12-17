import React from 'react';
import type { JiraAssignment, JiraPlacement } from '../../types';
import { useTranslation } from '../../i18n/I18nContext';
import { noticeText } from '../../i18n/notice';
import { followUpLines } from './jiraFollowUps';

interface Props {
  assignment?: JiraAssignment;
  placement?: JiraPlacement;
  className?: string;
  /** The Close step's dark ROTI card takes light inks (JiraActionControl's `surface`). */
  surface?: 'light' | 'dark';
}

const INK = {
  light: { note: 'text-slate-700', problem: 'text-amber-800' },
  dark: { note: 'text-slate-200', problem: 'text-amber-300' }
} as const;

/**
 * What followed one creation, beside its key: "Assigned to …", "In the
 * sprint …", or what was not done and what to do, with Jira's words after a
 * refusal (`jiraFollowUps.ts`). Renders nothing when nothing followed. Each
 * line says its state in words; amber only repeats a problem.
 */
const JiraFollowUpNotes: React.FC<Props> = ({ assignment, placement, className, surface = 'light' }) => {
  const { t } = useTranslation();
  const lines = followUpLines({ assignment, placement });
  if (lines.length === 0) return null;
  const ink = INK[surface];
  return (
    <ul className={['flex flex-col gap-0.5 text-xs', className].filter(Boolean).join(' ')}>
      {lines.map((entry, index) => (
        <li key={index} className={entry.problem ? ink.problem : ink.note}>
          <span>{noticeText(entry.notice, t)}</span>
          {entry.messages.length > 0 && (
            <ul className={`list-disc pl-5 ${ink.note}`}>
              {entry.messages.map((message, position) => <li key={position}>{message}</li>)}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
};

export default JiraFollowUpNotes;

import React, { useId } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { SessionAgreementFields, TeamAgreement } from '../../../types';
import { agreementsAcceptedIn, shownAgreements } from '../../../utils/agreements.js';
import { CARD } from '../../dashboard/dashboardLook';

/**
 * Where a session puts the team's agreements in front of everyone
 * (docs/agents/agreements.md): under the actions of a retrospective's Open
 * Actions step, as a reminder to read them again (`AgreementsReminder`), and
 * beside the outcomes — a retrospective's Review step, a health check's
 * review — the ones this session accepted (`AgreementsAcceptedHere`). Both
 * draw nothing when there is nothing to list.
 */

interface ListProps {
  session: SessionAgreementFields & { id: string };
  teamAgreements: TeamAgreement[] | undefined;
}

const AgreementCard: React.FC<{ title: string; hint?: string; agreements: TeamAgreement[]; testId: string }> = ({ title, hint, agreements, testId }) => {
  const titleId = `${useId().replace(/:/g, '')}-title`;
  return (
    <section aria-labelledby={titleId} className={`${CARD} p-4 mt-6`} data-testid={testId}>
      <h3 id={titleId} className="font-semibold tracking-tight text-slate-900 flex items-center gap-2">
        <span className="material-symbols-outlined text-xl! leading-none text-indigo-700" aria-hidden="true">handshake</span>
        {title}
      </h3>
      {hint && <p className="text-sm text-slate-600 mt-1">{hint}</p>}
      <ul className="mt-3 space-y-1.5 list-disc pl-5 text-sm text-slate-900">
        {agreements.map((entry) => (
          <li key={entry.id} className="wrap-break-word">{entry.text}</li>
        ))}
      </ul>
    </section>
  );
};

export const AgreementsReminder: React.FC<ListProps> = ({ session, teamAgreements }) => {
  const { t } = useTranslation();
  const active = (shownAgreements(session, teamAgreements) as TeamAgreement[]).filter((entry) => !entry.archivedAt);
  if (active.length === 0) return null;
  return <AgreementCard title={t('agreements.reminder.title')} hint={t('agreements.reminder.hint')} agreements={active} testId="agreements-reminder" />;
};

export const AgreementsAcceptedHere: React.FC<ListProps> = ({ session, teamAgreements }) => {
  const { t } = useTranslation();
  const accepted = agreementsAcceptedIn(shownAgreements(session, teamAgreements), session.id) as TeamAgreement[];
  if (accepted.length === 0) return null;
  return <AgreementCard title={t('agreements.acceptedHere.title')} agreements={accepted} testId="agreements-accepted-here" />;
};

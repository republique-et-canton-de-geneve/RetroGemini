import React, { useId, useMemo, useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import type { Team, User } from '../../types';
import { sendSummaryMail } from '../../services/sessionSummaryMail';
import { ERROR_NOTICE, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../dashboard/dashboardLook';
import { mailableMembers } from './mailableMembers';
import type { ExportKind, ExportableSession } from './useSessionExport';

/**
 * Who receives the summary e-mail (docs/agents/export-share.md): the team's
 * members who have an e-mail address, each a checkbox, all ticked to begin
 * with. Nobody can be typed in: the server mails the roster's own addresses
 * to the members ticked, and builds the mail itself.
 */

interface Props {
  kind: ExportKind;
  session: ExportableSession;
  team: Team | null | undefined;
  currentUser: User;
  /** Closes the form: Cancel, or Close once the summary is sent. */
  onDone: () => void;
}

type Outcome =
  | { state: 'idle' }
  | { state: 'sending' }
  | { state: 'sent'; sent: number; failed: number }
  | { state: 'error'; key: string };

const ERROR_KEYS: Record<string, string> = {
  email_not_configured: 'sessionExport.mail.notConfigured',
  facilitator_only: 'sessionExport.mail.forbidden',
  summary_not_ready: 'sessionExport.mail.notReady',
  too_many_summaries: 'sessionExport.mail.tooMany',
  too_many_attempts: 'sessionExport.mail.tooMany',
  no_recipients: 'sessionExport.mail.noRecipients'
};

const SummaryEmailForm: React.FC<Props> = ({ kind, session, team, currentUser, onDone }) => {
  const { t, tp, language } = useTranslation();
  const ids = { intro: useId(), legend: useId() };
  const members = useMemo(() => mailableMembers(team), [team]);
  const [unticked, setUnticked] = useState<Set<string>>(() => new Set());
  const [outcome, setOutcome] = useState<Outcome>({ state: 'idle' });
  const picked = members.filter((member) => !unticked.has(member.id)).map((member) => member.id);
  const sent = outcome.state === 'sent';

  const toggle = (memberId: string) =>
    setUnticked((current) => {
      const next = new Set(current);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });

  const send = async () => {
    if (outcome.state === 'sending' || !team) return;
    if (picked.length === 0) {
      setOutcome({ state: 'error', key: 'sessionExport.mail.noneSelected' });
      return;
    }
    setOutcome({ state: 'sending' });
    const result = await sendSummaryMail({
      teamId: team.id,
      sessionType: kind === 'retrospective' ? 'retrospective' : 'healthcheck',
      sessionId: session.id,
      memberId: currentUser.id,
      recipientIds: picked,
      language
    });
    // `in` narrows the result without strict null checks, which this project leaves off.
    setOutcome('error' in result
      ? { state: 'error', key: ERROR_KEYS[result.error] ?? 'sessionExport.mail.failed' }
      : { state: 'sent', sent: result.sent, failed: result.failed });
  };

  const status = (() => {
    if (outcome.state === 'sending') return t('sessionExport.mail.sending');
    if (outcome.state === 'sent') {
      return outcome.failed > 0
        ? t('sessionExport.mail.partial', { sent: outcome.sent, total: outcome.sent + outcome.failed })
        : tp('sessionExport.mail.sent', outcome.sent);
    }
    return '';
  })();

  return (
    <>
      <p id={ids.intro} className="text-sm leading-relaxed text-slate-600 mb-4">
        {t('sessionExport.mail.intro', { name: session.name })}
      </p>
      {members.length === 0 ? (
        <p className="text-sm text-slate-700">{t('sessionExport.mail.noAddress')}</p>
      ) : (
        <fieldset aria-describedby={ids.intro} className="min-h-0 flex flex-col">
          <legend id={ids.legend} className="text-sm font-semibold text-slate-700 mb-2">{t('sessionExport.mail.recipients')}</legend>
          <div className="flex flex-col gap-1.5 overflow-y-auto max-h-64 -mx-1 px-1 py-0.5" data-testid="summary-recipients">
            {members.map((member) => (
              <label key={member.id} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 hover:bg-slate-50 has-checked:border-indigo-600 has-checked:bg-indigo-50">
                <input
                  type="checkbox"
                  className="accent-indigo-600 shrink-0"
                  checked={!unticked.has(member.id)}
                  disabled={outcome.state === 'sending' || sent}
                  onChange={() => toggle(member.id)}
                />
                <span className="min-w-0 break-words">{t('sessionExport.mail.memberAddress', { name: member.name, email: member.email })}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {/* Said as it changes: sending, sent, or why not. */}
      <p role="status" className="mt-3 text-sm font-semibold text-slate-700 min-h-5">{status}</p>
      {outcome.state === 'error' && (
        <p role="alert" className={`${ERROR_NOTICE} mt-2`}>{t(outcome.key as 'sessionExport.mail.failed')}</p>
      )}
      <div className="mt-4 flex gap-3">
        <button type="button" onClick={onDone} className={`${SECONDARY_BUTTON} flex-1 py-2.5`}>
          {sent || members.length === 0 ? t('sessionExport.close') : t('sessionExport.mail.cancel')}
        </button>
        {members.length > 0 && !sent && (
          <button
            type="button"
            onClick={() => { void send(); }}
            disabled={outcome.state === 'sending'}
            className={`${PRIMARY_BUTTON} flex-1 py-2.5`}
          >
            {outcome.state === 'sending' ? t('sessionExport.mail.sending') : t('sessionExport.mail.send')}
          </button>
        )}
      </div>
    </>
  );
};

export default SummaryEmailForm;

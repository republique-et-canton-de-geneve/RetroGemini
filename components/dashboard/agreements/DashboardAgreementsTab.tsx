import React, { useEffect, useId, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { dataService } from '../../../services/dataService';
import type { AgreementAction, AgreementWriteResult } from '../../../services/agreementsApi';
import type { Team, TeamAgreement } from '../../../types';
import { AGREEMENT_TEXT_MAX_LENGTH, agreementNumbers, cleanAgreementText, readAgreements } from '../../../utils/agreements.js';
import AgreementNumber from '../../session/agreements/AgreementNumber';
import {
  CARD,
  EMPTY_STATE,
  ERROR_NOTICE,
  FIELD,
  FIELD_LABEL,
  ICON_BUTTON,
  DANGER_ICON_BUTTON,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  SECTION_LABEL
} from '../dashboardLook';
import AgreementDeleteDialog from './AgreementDeleteDialog';

/**
 * The Dashboard's Agreements tab (docs/agents/agreements.md): the team's
 * working agreements, in force (each with its number) and archived, each
 * change made through its own route. The list shown is the last one a route
 * answered, else the team as loaded; a refreshed team replaces it, and each
 * write asks for one: the Dashboard holds a copy of the team, and the tab
 * opened again would list, and number, the agreements as they were before.
 */

interface Props {
  team: Team;
  /** The facilitator changes them; anyone else only reads. */
  canEdit: boolean;
  /** Draws the team as it is now stored. */
  onRefresh: () => void;
}

const DashboardAgreementsTab: React.FC<Props> = ({ team, canEdit, onRefresh }) => {
  const { t, locale } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const [agreements, setAgreements] = useState<TeamAgreement[]>(() => readAgreements(team.agreements) as TeamAgreement[]);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [deleting, setDeleting] = useState<TeamAgreement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAgreements(readAgreements(team.agreements) as TeamAgreement[]);
  }, [team.agreements]);

  const active = agreements.filter((entry) => !entry.archivedAt);
  const archived = agreements.filter((entry) => entry.archivedAt);
  const numbers = agreementNumbers(agreements);

  const run = async (action: AgreementAction, body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result: AgreementWriteResult = await dataService.writeAgreements(action, body);
    setBusy(false);
    if (result.ok === false) {
      const reason = 'error' in result ? result.error : 'failed';
      setError(t(reason === 'limit' ? 'agreements.error.limit' : reason === 'forbidden' ? 'agreements.error.forbidden' : 'agreements.error.save'));
      return false;
    }
    setAgreements(result.agreements);
    onRefresh();
    return true;
  };

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = cleanAgreementText(draft);
    if (!cleaned.ok) {
      setError(t('agreements.error.empty'));
      return;
    }
    if (await run('add', { text: cleaned.text })) setDraft('');
  };

  const saveEdit = async () => {
    if (!editing) return;
    const cleaned = cleanAgreementText(editing.text);
    if (!cleaned.ok) {
      setError(t('agreements.error.empty'));
      return;
    }
    if (await run('edit', { agreementId: editing.id, text: cleaned.text })) setEditing(null);
  };

  const dateOf = (value: number) => new Date(value).toLocaleDateString(locale);
  const originOf = (entry: TeamAgreement): string | null => {
    const source = entry.source;
    if (!source || !source.name) return null;
    return t(source.kind === 'healthcheck' ? 'agreements.fromHealthCheck' : 'agreements.fromRetrospective', { name: source.name });
  };

  const row = (entry: TeamAgreement) => {
    const isEditing = editing?.id === entry.id;
    const origin = originOf(entry);
    return (
      <li key={entry.id} className={`${CARD} px-4 py-3 flex items-start gap-3`} data-agreement={entry.id}>
        <AgreementNumber number={numbers.get(entry.id)} className="mt-0.5" />
        {isEditing ? (
          <div className="min-w-0 grow space-y-2">
            <label htmlFor={`${baseId}-edit`} className={FIELD_LABEL}>{t('agreements.editField')}</label>
            <input
              id={`${baseId}-edit`}
              type="text"
              value={editing.text}
              maxLength={AGREEMENT_TEXT_MAX_LENGTH}
              onChange={(event) => setEditing({ id: entry.id, text: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void saveEdit();
                if (event.key === 'Escape') setEditing(null);
              }}
              className={FIELD}
              // eslint-disable-next-line jsx-a11y/no-autofocus -- the edit button it replaces is unmounted by this very click
              autoFocus
            />
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={`${SECONDARY_BUTTON} px-3 py-2 text-sm sm:px-4`} onClick={() => setEditing(null)}>{t('agreements.cancel')}</button>
              <button type="button" className={`${PRIMARY_BUTTON} px-3 py-2 text-sm sm:px-4`} disabled={busy} onClick={() => void saveEdit()}>{t('agreements.save')}</button>
            </div>
          </div>
        ) : (
          <>
            <div className="min-w-0 grow">
              <p className={`wrap-break-word ${entry.archivedAt ? 'text-slate-700' : 'font-medium text-slate-900'}`}>{entry.text}</p>
              <p className="text-xs text-slate-600 mt-0.5">
                {[origin, entry.archivedAt ? t('agreements.archivedOn', { date: dateOf(entry.archivedAt) }) : t('agreements.addedOn', { date: dateOf(entry.createdAt) })]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            {canEdit && (
              <div className="flex shrink-0 items-center gap-1">
                {entry.archivedAt ? (
                  <button type="button" className={ICON_BUTTON} disabled={busy} aria-label={t('agreements.restoreNamed', { text: entry.text })} title={t('agreements.restoreNamed', { text: entry.text })} onClick={() => void run('restore', { agreementId: entry.id })}>
                    <span className="material-symbols-outlined" aria-hidden="true">unarchive</span>
                  </button>
                ) : (
                  <>
                    <button type="button" className={ICON_BUTTON} disabled={busy} aria-label={t('agreements.editNamed', { text: entry.text })} title={t('agreements.editNamed', { text: entry.text })} onClick={() => setEditing({ id: entry.id, text: entry.text })}>
                      <span className="material-symbols-outlined" aria-hidden="true">edit</span>
                    </button>
                    <button type="button" className={ICON_BUTTON} disabled={busy} aria-label={t('agreements.archiveNamed', { text: entry.text })} title={t('agreements.archiveNamed', { text: entry.text })} onClick={() => void run('archive', { agreementId: entry.id })}>
                      <span className="material-symbols-outlined" aria-hidden="true">archive</span>
                    </button>
                  </>
                )}
                <button type="button" className={DANGER_ICON_BUTTON} disabled={busy} aria-label={t('agreements.deleteNamed', { text: entry.text })} title={t('agreements.deleteNamed', { text: entry.text })} onClick={() => setDeleting(entry)}>
                  <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                </button>
              </div>
            )}
          </>
        )}
      </li>
    );
  };

  return (
    <div className="max-w-3xl space-y-6" data-testid="dashboard-agreements">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900">{t('agreements.title')}</h2>
        <p className="text-sm text-slate-600 mt-1">{t('agreements.explain')}</p>
      </div>

      {canEdit && (
        <form onSubmit={add} className={`${CARD} p-4 space-y-1.5`}>
          <label htmlFor={`${baseId}-new`} className={FIELD_LABEL}>{t('agreements.add.label')}</label>
          <div className="flex gap-2">
            <input
              id={`${baseId}-new`}
              type="text"
              value={draft}
              maxLength={AGREEMENT_TEXT_MAX_LENGTH}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t('agreements.add.placeholder')}
              className={FIELD}
            />
            <button type="submit" className={`${PRIMARY_BUTTON} shrink-0 px-4 py-2`} disabled={busy || !draft.trim()}>{t('agreements.add.submit')}</button>
          </div>
        </form>
      )}

      {error && <p role="alert" className={ERROR_NOTICE}>{error}</p>}

      <section aria-labelledby={`${baseId}-active`}>
        <h3 id={`${baseId}-active`} className={`${SECTION_LABEL} mb-2`}>{t('agreements.inForce')}</h3>
        {active.length === 0 ? (
          <div className={EMPTY_STATE}>
            <span className="material-symbols-outlined text-3xl! leading-none text-slate-500" aria-hidden="true">handshake</span>
            <p className="mt-2 font-semibold text-slate-700">{t('agreements.empty')}</p>
          </div>
        ) : (
          <ul className="space-y-2">{active.map(row)}</ul>
        )}
      </section>

      <section aria-labelledby={`${baseId}-archived`}>
        <h3 id={`${baseId}-archived`} className={`${SECTION_LABEL} mb-2`}>{t('agreements.archived')}</h3>
        {archived.length === 0 ? (
          <p className="text-sm text-slate-600">{t('agreements.archivedNone')}</p>
        ) : (
          <ul className="space-y-2">{archived.map(row)}</ul>
        )}
      </section>

      {deleting && (
        <AgreementDeleteDialog
          text={deleting.text}
          busy={busy}
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            if (await run('delete', { agreementId: deleting.id })) setDeleting(null);
          }}
        />
      )}
    </div>
  );
};

export default DashboardAgreementsTab;

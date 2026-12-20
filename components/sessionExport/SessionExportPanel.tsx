import React, { useId, useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { dataService } from '../../services/dataService';
import type { Team, User } from '../../types';
import { isSummaryReady } from '../../utils/sessionSummary.js';
import { EXPORT_PANEL, EXPORT_PANEL_HINT, EXPORT_PANEL_TITLE, type ExportTone } from './exportLook';
import PrintableSummary from './PrintableSummary';
import SessionExportActions from './SessionExportActions';
import SummaryEmailDialog from './SummaryEmailDialog';
import { useSessionExport, type ExportKind, type ExportableSession } from './useSessionExport';
import { useSummaryMailAvailable } from './useSummaryMailAvailable';

/**
 * "Share the results" on the Review and Close steps of a retrospective and a
 * health check (docs/agents/export-share.md): every participant downloads or
 * prints the summary; the facilitator also mails it when the server can.
 * One component for both session types (*Session-shared*).
 */

interface Props {
  kind: ExportKind;
  session: ExportableSession;
  /** The team record; the panel reads the one this tab holds when not given. */
  team?: Team | null;
  currentUser: User;
  /** The viewer facilitates this session: the e-mail is theirs to send. */
  isFacilitator: boolean;
  tone?: ExportTone;
}

const SessionExportPanel: React.FC<Props> = ({ kind, session, team, currentUser, isFacilitator, tone = 'light' }) => {
  const { t } = useTranslation();
  const titleId = useId();
  const record = team ?? dataService.getTeam(session.teamId) ?? null;
  const { downloadMarkdown, downloadCsv, print, printing, endPrint } = useSessionExport(kind, session, record);
  const canEmail = useSummaryMailAvailable(record?.id, isFacilitator && !!record);
  const [emailing, setEmailing] = useState(false);

  if (!isSummaryReady(kind, session)) return null;

  return (
    <section aria-labelledby={titleId} className={EXPORT_PANEL[tone]} data-testid="session-export-panel">
      <h3 id={titleId} className={EXPORT_PANEL_TITLE[tone]}>{t('sessionExport.panel.title')}</h3>
      <p className={`${EXPORT_PANEL_HINT[tone]} mb-4`}>{t('sessionExport.panel.hint')}</p>
      <SessionExportActions
        tone={tone}
        onDownloadMarkdown={downloadMarkdown}
        onDownloadCsv={downloadCsv}
        onPrint={print}
        onEmail={canEmail ? () => setEmailing(true) : undefined}
      />
      {emailing && (
        <SummaryEmailDialog kind={kind} session={session} team={record} currentUser={currentUser} onClose={() => setEmailing(false)} />
      )}
      {printing && <PrintableSummary blocks={printing} onDone={endPrint} />}
    </section>
  );
};

export default SessionExportPanel;

import React, { useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import type { Team, User } from '../../types';
import { isSummaryReady } from '../../utils/sessionSummary.js';
import { isSessionInProgress } from '../../utils/sessionStatus';
import { ICON_BUTTON } from '../dashboard/dashboardLook';
import SessionExportDialog from './SessionExportDialog';
import type { ExportKind, ExportableSession } from './useSessionExport';

/**
 * The dashboard row's "Download or share" control, for a closed
 * retrospective or health check (docs/agents/export-share.md). Nothing for a
 * session still in progress or an open board.
 */
const SessionExportButton: React.FC<{
  kind: ExportKind;
  session: ExportableSession;
  team: Team;
  currentUser: User;
}> = ({ kind, session, team, currentUser }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (isSessionInProgress(session) || !isSummaryReady(kind, session)) return null;
  const label = t('sessionExport.open', { name: session.name });
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={ICON_BUTTON} title={label} aria-label={label}>
        <span className="material-symbols-outlined text-xl" aria-hidden="true">ios_share</span>
      </button>
      {open && <SessionExportDialog kind={kind} session={session} team={team} currentUser={currentUser} onClose={() => setOpen(false)} />}
    </>
  );
};

export default SessionExportButton;

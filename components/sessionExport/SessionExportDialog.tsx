import React, { useEffect, useId, useRef, useState } from 'react';
import ModalDialog from '../common/ModalDialog';
import { useTranslation } from '../../i18n/I18nContext';
import type { Team, User } from '../../types';
import { DIALOG_OVERLAY, DIALOG_PANEL, DIALOG_TITLE, GHOST_BUTTON } from '../dashboard/dashboardLook';
import PrintableSummary from './PrintableSummary';
import SessionExportActions from './SessionExportActions';
import SummaryEmailForm from './SummaryEmailForm';
import { useSessionExport, type ExportKind, type ExportableSession } from './useSessionExport';
import { useSummaryMailAvailable } from './useSummaryMailAvailable';

/**
 * "Download or share" a closed session, from the dashboard's lists
 * (docs/agents/export-share.md): the same controls as the Review and Close
 * steps, and the e-mail form in the same dialog rather than in a second one
 * over it. Opened by the team's facilitator only.
 */

interface Props {
  kind: ExportKind;
  session: ExportableSession;
  team: Team;
  currentUser: User;
  onClose: () => void;
}

const SessionExportDialog: React.FC<Props> = ({ kind, session, team, currentUser, onClose }) => {
  const { t } = useTranslation();
  const titleId = useId();
  const { downloadMarkdown, downloadCsv, print, printing, endPrint } = useSessionExport(kind, session, team);
  const canEmail = useSummaryMailAvailable(team.id, true);
  const [view, setView] = useState<'actions' | 'email'>('actions');
  const titleRef = useRef<HTMLHeadingElement>(null);
  const emailButtonRef = useRef<HTMLButtonElement>(null);
  const switched = useRef(false);

  // The control that switched the view is gone: the focus goes to the new
  // view's title, and back to the e-mail button on the way back.
  useEffect(() => {
    if (!switched.current) return;
    if (view === 'email') titleRef.current?.focus();
    else emailButtonRef.current?.focus();
  }, [view]);

  const show = (next: 'actions' | 'email') => {
    switched.current = true;
    setView(next);
  };

  return (
    <ModalDialog
      labelledBy={titleId}
      onClose={onClose}
      overlayClassName={DIALOG_OVERLAY}
      panelClassName={`${DIALOG_PANEL} max-w-md p-6 sm:p-8 flex flex-col max-h-[90vh]`}
    >
      <h2 id={titleId} ref={titleRef} tabIndex={-1} className={`${DIALOG_TITLE} mb-1 focus:outline-hidden`}>
        {view === 'email' ? t('sessionExport.mail.title') : t('sessionExport.dialogTitle')}
      </h2>
      {view === 'actions' ? (
        <>
          <p className="text-sm text-slate-600 mb-5 break-words">{session.name}</p>
          <SessionExportActions
            ref={emailButtonRef}
            tone="light"
            onDownloadMarkdown={downloadMarkdown}
            onDownloadCsv={downloadCsv}
            onPrint={print}
            onEmail={canEmail ? () => show('email') : undefined}
          />
          <div className="mt-6 flex justify-end">
            <button type="button" onClick={onClose} className={`${GHOST_BUTTON} px-4 py-2`}>
              {t('sessionExport.close')}
            </button>
          </div>
        </>
      ) : (
        <SummaryEmailForm kind={kind} session={session} team={team} currentUser={currentUser} onDone={() => show('actions')} />
      )}
      {printing && <PrintableSummary blocks={printing} onDone={endPrint} />}
    </ModalDialog>
  );
};

export default SessionExportDialog;
